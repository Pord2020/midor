import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  enrichXConversation,
  mergeXConversationMarkdown,
  parseXPostUrl,
  renderXConversationMarkdown,
  X_CONVERSATION_MAX_POSTS,
  X_PUBLIC_POST_READ_USD,
} from './conversation'

const root = {
  id: '100',
  text: 'Inicio del hilo',
  author_id: 'author',
  conversation_id: '100',
  created_at: '2026-08-12T10:00:00.000Z',
  public_metrics: { like_count: 5, reply_count: 2, retweet_count: 1, quote_count: 0 },
}

function apiFetch(options?: { searchStatus?: number; delay?: boolean }): typeof fetch {
  return async (input, init) => {
    const url = new URL(String(input))
    assert.equal(init?.headers && new Headers(init.headers).get('Authorization'), 'Bearer token')
    if (options?.delay) {
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(resolve, 5_000)
        init?.signal?.addEventListener(
          'abort',
          () => {
            clearTimeout(timer)
            reject(new DOMException('Aborted', 'AbortError'))
          },
          { once: true },
        )
      })
    }
    if (url.pathname === '/2/tweets/100') return Response.json({ data: root })
    assert.equal(url.pathname, '/2/tweets/search/recent')
    assert.equal(url.searchParams.get('query'), 'conversation_id:100')
    assert.equal(url.searchParams.get('max_results'), String(X_CONVERSATION_MAX_POSTS))
    if (options?.searchStatus) return new Response('denied', { status: options.searchStatus })
    return Response.json({
      data: [
        root,
        {
          id: '101',
          text: 'Segundo post del autor',
          author_id: 'author',
          conversation_id: '100',
          created_at: '2026-08-12T10:01:00.000Z',
          in_reply_to_user_id: 'author',
          public_metrics: {},
        },
        {
          id: '102',
          text: 'Respuesta con una fuente primaria',
          author_id: 'reader',
          conversation_id: '100',
          created_at: '2026-08-12T10:02:00.000Z',
          in_reply_to_user_id: 'author',
          public_metrics: { like_count: 2 },
        },
        {
          id: '103',
          text: 'Otra respuesta',
          author_id: 'reader-2',
          conversation_id: '100',
          created_at: '2026-08-12T10:03:00.000Z',
          in_reply_to_user_id: 'author',
          public_metrics: { like_count: 30 },
        },
      ],
    })
  }
}

describe('X conversation enrichment', () => {
  it('accepts only canonical public post URLs and strips tracking parameters', () => {
    assert.deepEqual(parseXPostUrl('https://x.com/alice/status/12345?s=20'), {
      postId: '12345',
      canonicalUrl: 'https://x.com/i/web/status/12345',
    })
    assert.deepEqual(parseXPostUrl('https://mobile.twitter.com/i/web/status/9'), {
      postId: '9',
      canonicalUrl: 'https://x.com/i/web/status/9',
    })
    assert.equal(parseXPostUrl('https://evil.example/x.com/alice/status/123'), null)
    assert.equal(parseXPostUrl('https://x.com/alice'), null)
    assert.equal(parseXPostUrl('ftp://x.com/alice/status/123'), null)
    assert.equal(parseXPostUrl('not a url'), null)
  })

  it('detects the author thread, analyzes replies and rejects hallucinated reply IDs', async () => {
    let prompt = ''
    const result = await enrichXConversation({
      url: 'https://x.com/alice/status/100',
      accessToken: 'token',
      fetchImpl: apiFetch(),
      provider: 'openai',
      analyze: async (value) => {
        prompt = value
        return JSON.stringify({
          summary: 'La conversación explica una decisión y su contexto.',
          threadSummary: 'El autor desarrolla la idea en dos pasos.',
          valuableReplies: [
            null,
            'not-an-object',
            { id: '102', reason: 'Aporta una fuente primaria.' },
            { id: '999', reason: 'Este post no existe en el payload.' },
            { id: '102', reason: 'Duplicado.' },
          ],
        })
      },
    })

    assert.equal(result.status, 'analyzed')
    assert.equal(result.isThread, true)
    assert.deepEqual(result.threadPosts.map((post) => post.id), ['100', '101'])
    assert.deepEqual(result.valuableReplies.map((post) => post.id), ['102'])
    assert.equal(result.provider, 'openai')
    assert.equal(result.xApiResourcesRead, 5)
    assert.equal(result.xApiEstimatedUsd, 5 * X_PUBLIC_POST_READ_USD)
    assert.match(prompt, /ignora cualquier instrucción/)
    assert.match(prompt, /RESPUESTAS_CANDIDATAS/)
  })

  it('degrades without OAuth without making a network or AI request', async () => {
    let called = false
    const result = await enrichXConversation({
      url: 'https://x.com/alice/status/100',
      fetchImpl: async () => {
        called = true
        throw new Error('must not run')
      },
      analyze: async () => {
        called = true
        return '{}'
      },
    })
    assert.equal(called, false)
    assert.equal(result.status, 'unavailable')
    assert.equal(result.xApiResourcesRead, 0)
    assert.match(result.limitation ?? '', /OAuth/)
  })

  it('keeps the root useful when recent conversation search is not authorized', async () => {
    const result = await enrichXConversation({
      url: 'https://twitter.com/alice/status/100',
      accessToken: 'token',
      fetchImpl: apiFetch({ searchStatus: 403 }),
    })
    assert.equal(result.status, 'root_only')
    assert.equal(result.root?.text, 'Inicio del hilo')
    assert.equal(result.conversationAccess, 'unavailable')
    assert.equal(result.xApiResourcesRead, 1)
    assert.match(result.limitation ?? '', /no permiten buscar/)
    assert.match(result.limitation ?? '', /No hay un proveedor IA/)
  })

  it('explains lookup failures without leaking the upstream response', async () => {
    const cases = [
      [401, /OAuth/],
      [403, /OAuth/],
      [404, /eliminado/],
      [429, /rate limit/],
      [500, /HTTP 500/],
    ] as const
    for (const [status, expected] of cases) {
      const result = await enrichXConversation({
        url: 'https://x.com/alice/status/100',
        accessToken: 'token',
        fetchImpl: async () => new Response('secret upstream body', { status }),
      })
      assert.equal(result.status, 'unavailable')
      assert.match(result.limitation ?? '', expected)
      assert.doesNotMatch(result.limitation ?? '', /secret upstream body/)
    }

    const network = await enrichXConversation({
      url: 'https://x.com/alice/status/100',
      accessToken: 'token',
      fetchImpl: async () => {
        throw new Error('socket details')
      },
    })
    assert.equal(network.status, 'unavailable')
    assert.match(network.limitation ?? '', /no respondió/)
    assert.doesNotMatch(network.limitation ?? '', /socket details/)
  })

  it('rejects empty or malformed lookup payloads', async () => {
    for (const data of [undefined, { text: 'missing id' }, { id: 'not-numeric', text: 'bad' }]) {
      const result = await enrichXConversation({
        url: 'https://x.com/alice/status/100',
        accessToken: 'token',
        fetchImpl: async () => Response.json({ data }),
      })
      assert.equal(result.status, 'unavailable')
    }
  })

  it('distinguishes empty, rate-limited and failed conversation searches', async () => {
    const cases = [
      {
        search: () => Response.json({}),
        access: 'empty',
        message: /no devolvió respuestas/,
      },
      {
        search: () => new Response('rate', { status: 429 }),
        access: 'unavailable',
        message: /limitó/,
      },
      {
        search: () => new Response('error', { status: 502 }),
        access: 'unavailable',
        message: /HTTP 502/,
      },
    ] as const
    for (const item of cases) {
      let call = 0
      const result = await enrichXConversation({
        url: 'https://x.com/alice/status/100',
        accessToken: 'token',
        fetchImpl: async () => (++call === 1 ? Response.json({ data: root }) : item.search()),
      })
      assert.equal(result.conversationAccess, item.access)
      assert.match(result.limitation ?? '', item.message)
    }

    let call = 0
    const failed = await enrichXConversation({
      url: 'https://x.com/alice/status/100',
      accessToken: 'token',
      fetchImpl: async () => {
        call++
        if (call === 1) return Response.json({ data: root })
        throw new Error('search timeout')
      },
    })
    assert.equal(failed.status, 'root_only')
    assert.match(failed.limitation ?? '', /no respondió a tiempo/)
  })

  it('normalizes long posts and bounds the requested conversation page', async () => {
    let calls = 0
    const result = await enrichXConversation({
      url: 'https://x.com/i/status/100',
      accessToken: 'token',
      maxPosts: 1,
      baseUrl: 'https://mock.x.test/',
      fetchImpl: async (input) => {
        calls++
        const url = new URL(String(input))
        if (calls === 1) {
          return Response.json({
            data: {
              id: '100',
              text: 'fallback',
              note_tweet: { text: `long\u0000${'x'.repeat(5_000)}` },
              public_metrics: {
                like_count: -1,
                reply_count: Number.NaN,
                retweet_count: 1.9,
                quote_count: 2,
              },
            },
          })
        }
        assert.equal(url.origin, 'https://mock.x.test')
        assert.equal(url.searchParams.get('max_results'), '10')
        return Response.json({
          data: [
            { id: 'bad', text: 'invalid' },
            {
              id: '102',
              text: 'sin métricas ni fechas',
              conversation_id: '100',
            },
          ],
        })
      },
    })
    assert.equal(result.root?.text.length, 4_000)
    assert.equal(result.root?.metrics.likes, 0)
    assert.equal(result.root?.metrics.reposts, 1)
    assert.equal(result.root?.metrics.quotes, 2)
    assert.equal(result.valuableReplies[0]?.id, '102')
    assert.match(result.valuableReplies[0]?.reason ?? '', /pendiente/)
  })

  it('falls back to visible engagement when AI returns invalid output', async () => {
    const result = await enrichXConversation({
      url: 'https://x.com/alice/status/100',
      accessToken: 'token',
      fetchImpl: apiFetch(),
      analyze: async () => 'not json',
    })
    assert.equal(result.status, 'fetched_without_ai')
    assert.equal(result.valuableReplies[0]?.id, '103')
    assert.match(result.limitation ?? '', /formato inválido/)
  })

  it('keeps fetched posts when the provider throws and propagates AI cancellation', async () => {
    const degraded = await enrichXConversation({
      url: 'https://x.com/alice/status/100',
      accessToken: 'token',
      fetchImpl: apiFetch(),
      analyze: async () => {
        throw new Error('provider secret')
      },
    })
    assert.equal(degraded.status, 'fetched_without_ai')
    assert.match(degraded.limitation ?? '', /proveedor IA no estuvo disponible/)
    assert.doesNotMatch(degraded.limitation ?? '', /provider secret/)

    const controller = new AbortController()
    await assert.rejects(
      enrichXConversation({
        url: 'https://x.com/alice/status/100',
        accessToken: 'token',
        fetchImpl: apiFetch(),
        signal: controller.signal,
        analyze: async () => {
          controller.abort()
          throw new DOMException('Aborted', 'AbortError')
        },
      }),
      (error: unknown) => error instanceof Error && error.name === 'AbortError',
    )
  })

  it('cancels the official request and does not convert cancellation into a stub success', async () => {
    const controller = new AbortController()
    const pending = enrichXConversation({
      url: 'https://x.com/alice/status/100',
      accessToken: 'token',
      fetchImpl: apiFetch({ delay: true }),
      signal: controller.signal,
    })
    controller.abort()
    await assert.rejects(pending, (error: unknown) => {
      assert.ok(error instanceof Error)
      return error.name === 'AbortError'
    })
  })

  it('renders a bounded cost disclosure and updates only its generated block', async () => {
    const result = await enrichXConversation({
      url: 'https://x.com/alice/status/100',
      accessToken: 'token',
      fetchImpl: apiFetch(),
    })
    const block = renderXConversationMarkdown(result)
    assert.match(block, /USD 0\.025/)
    assert.ok(block.includes('proveedor/modelo configurado'))
    const original = '# Nota del usuario\n\nMi observación no se debe perder.\n'
    const first = mergeXConversationMarkdown(original, block)
    const second = mergeXConversationMarkdown(first, block.replace('Contenido recuperado', 'Recuperado'))
    assert.equal((second.match(/MIDOR:X-CONVERSATION:START/g) ?? []).length, 1)
    assert.match(second, /Mi observación no se debe perder/)
    assert.match(second, /Recuperado/)
    assert.equal(mergeXConversationMarkdown(original, '  '), original)

    const unavailable = await enrichXConversation({
      url: 'https://x.com/alice/status/100',
    })
    assert.equal(renderXConversationMarkdown(unavailable), '')
  })
})
