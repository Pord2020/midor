import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  dedupeBySourceId,
  estimateBookmarkCost,
  fetchBookmarksPage,
  iterateBookmarks,
  mergeImportBatches,
  normalizeTweet,
  XRateLimitError,
  type XBookmarkTweet,
} from './bookmarks-api'
import { mergeRefreshedTokens } from './oauth-pure'

function page(tweets: XBookmarkTweet[], next?: string) {
  return {
    data: tweets,
    includes: {
      users: [{ id: 'u1', username: 'alice', name: 'Alice' }],
      media: [],
    },
    meta: { next_token: next, result_count: tweets.length },
  }
}

describe('X bookmarks API', () => {
  it('normalizes tweet with canonical URL', () => {
    const n = normalizeTweet(
      {
        id: '123',
        text: 'hola',
        author_id: 'u1',
        created_at: '2026-08-01T12:00:00.000Z',
      },
      new Map([['u1', { id: 'u1', username: 'alice', name: 'Alice' }]]),
      new Map(),
    )
    assert.equal(n.sourceId, '123')
    assert.equal(n.url, 'https://x.com/alice/status/123')
    assert.equal(n.authorHandle, 'alice')
  })

  it('estimates cost with disclaimer', () => {
    const e = estimateBookmarkCost(10)
    assert.equal(e.usdEstimate, 0.01)
    assert.ok(e.disclaimer.includes('Estimación'))
  })

  it('merges refresh without dropping refresh token', () => {
    const m = mergeRefreshedTokens(
      { accessToken: 'old', refreshToken: 'r1', userId: 'u' },
      { access_token: 'new', expires_in: 7200 },
    )
    assert.equal(m.access_token, 'new')
    assert.equal(m.refresh_token, 'r1')
  })

  it('paginates 7d window, respects cutoff, resumes after 429', async () => {
    const now = Date.now()
    const recent = new Date(now - 2 * 86400000).toISOString()
    const old = new Date(now - 40 * 86400000).toISOString()
    let calls = 0
    let hit429 = false

    const fetchImpl: typeof fetch = async (input) => {
      calls++
      const url = String(input)
      if (!hit429 && calls === 1) {
        hit429 = true
        return new Response('rate', {
          status: 429,
          headers: { 'retry-after': '0' },
        })
      }
      if (url.includes('pagination_token=p2')) {
        return Response.json(
          page(
            [
              { id: 't3', text: 'old', author_id: 'u1', created_at: old },
              { id: 't4', text: 'older', author_id: 'u1', created_at: old },
            ],
            undefined,
          ),
        )
      }
      return Response.json(
        page(
          [
            { id: 't1', text: 'new1', author_id: 'u1', created_at: recent },
            { id: 't2', text: 'new2', author_id: 'u1', created_at: recent },
          ],
          'p2',
        ),
      )
    }

    const seen: string[] = []
    const result = await iterateBookmarks({
      accessToken: 'tok',
      userId: 'u1',
      cutoffAt: new Date(now - 7 * 86400000),
      fetchImpl,
      sleep: async () => {},
      onPage: async (_p, normalized) => {
        for (const n of normalized) seen.push(n.sourceId)
      },
    })

    assert.ok(hit429)
    assert.deepEqual(seen, ['t1', 't2'])
    assert.ok(['cutoff', 'end'].includes(result.stoppedReason))
  })

  it('throws XRateLimitError with retry', async () => {
    const fetchImpl: typeof fetch = async () =>
      new Response('nope', { status: 429, headers: { 'retry-after': '2' } })

    // force single-page failure without infinite retry by maxPages 0... use direct page fetch
    const { fetchBookmarksPage } = await import('./bookmarks-api')
    await assert.rejects(
      () =>
        fetchBookmarksPage({
          accessToken: 't',
          userId: 'u',
          fetchImpl,
        }),
      (e: unknown) => e instanceof XRateLimitError && e.retryAfterMs === 2000,
    )
  })

  it('maps 401/403 to XAuthError', async () => {
    const { fetchBookmarksPage, XAuthError } = await import('./bookmarks-api')
    for (const status of [401, 403]) {
      await assert.rejects(
        () =>
          fetchBookmarksPage({
            accessToken: 't',
            userId: 'u',
            fetchImpl: async () => new Response('no', { status }),
          }),
        (e: unknown) => e instanceof XAuthError,
      )
    }
  })

  it('surfaces 5xx as Error', async () => {
    const { fetchBookmarksPage } = await import('./bookmarks-api')
    await assert.rejects(
      () =>
        fetchBookmarksPage({
          accessToken: 't',
          userId: 'u',
          fetchImpl: async () => new Response('boom', { status: 503 }),
        }),
      /503/,
    )
  })

  it('stops on rate_limit_exhausted after budget', async () => {
    let calls = 0
    const fetchImpl: typeof fetch = async () => {
      calls++
      return new Response('rate', {
        status: 429,
        headers: { 'retry-after': '1' },
      })
    }
    const r = await iterateBookmarks({
      accessToken: 'tok',
      userId: 'u1',
      cutoffAt: new Date(Date.now() - 7 * 86400000),
      fetchImpl,
      sleep: async () => {},
      maxRetries: 1,
      maxRetryBudgetMs: 500,
    })
    assert.equal(r.stoppedReason, 'rate_limit_exhausted')
    assert.ok(calls >= 1)
  })

  it('stops at cutoff when all tweets older', async () => {
    const old = new Date(Date.now() - 30 * 86400000).toISOString()
    // Provide next_token so loop reaches olderCount === length branch (not end)
    const fetchImpl: typeof fetch = async () =>
      Response.json(
        page([{ id: 'old1', text: 'viejo', author_id: 'u1', created_at: old }], 'more'),
      )
    const r = await iterateBookmarks({
      accessToken: 'tok',
      userId: 'u1',
      cutoffAt: new Date(Date.now() - 7 * 86400000),
      fetchImpl,
      sleep: async () => {},
    })
    assert.equal(r.stoppedReason, 'cutoff')
  })

  it('respects abort signal cancel', async () => {
    const ac = new AbortController()
    ac.abort()
    const r = await iterateBookmarks({
      accessToken: 'tok',
      userId: 'u1',
      cutoffAt: new Date(Date.now() - 7 * 86400000),
      signal: ac.signal,
      fetchImpl: async () => Response.json(page([])),
      sleep: async () => {},
    })
    assert.equal(r.stoppedReason, 'cancelled')
  })

  it('aborts an in-flight bookmarks request', async () => {
    const ac = new AbortController()
    let started!: () => void
    const didStart = new Promise<void>((resolve) => {
      started = resolve
    })
    const fetchImpl: typeof fetch = async (_input, init) => {
      started()
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener(
          'abort',
          () => reject(new DOMException('Aborted', 'AbortError')),
          { once: true },
        )
      })
    }
    const pending = iterateBookmarks({
      accessToken: 'tok',
      userId: 'u1',
      cutoffAt: new Date(Date.now() - 7 * 86400000),
      signal: ac.signal,
      fetchImpl,
    })
    await didStart
    ac.abort()
    assert.equal((await pending).stoppedReason, 'cancelled')
  })

  it('resumes from cursor after simulated crash', async () => {
    const now = Date.now()
    const recent = new Date(now - 1 * 86400000).toISOString()
    const fetchImpl: typeof fetch = async (input) => {
      const url = String(input)
      if (url.includes('pagination_token=resume_tok')) {
        return Response.json(
          page([{ id: 't9', text: 'after-resume', author_id: 'u1', created_at: recent }]),
        )
      }
      return Response.json(
        page(
          [{ id: 't8', text: 'before', author_id: 'u1', created_at: recent }],
          'resume_tok',
        ),
      )
    }
    const seen: string[] = []
    // First run — stop after page 1 by maxPages
    await iterateBookmarks({
      accessToken: 'tok',
      userId: 'u1',
      cutoffAt: new Date(now - 7 * 86400000),
      maxPages: 1,
      fetchImpl,
      sleep: async () => {},
      onPage: async (_p, n) => {
        for (const x of n) seen.push(x.sourceId)
      },
    })
    assert.deepEqual(seen, ['t8'])
    // Resume with cursor
    const r2 = await iterateBookmarks({
      accessToken: 'tok',
      userId: 'u1',
      cutoffAt: new Date(now - 7 * 86400000),
      startCursor: 'resume_tok',
      fetchImpl,
      sleep: async () => {},
      onPage: async (_p, n) => {
        for (const x of n) seen.push(x.sourceId)
      },
    })
    assert.ok(seen.includes('t9'))
    assert.ok(r2.stoppedReason === 'end' || r2.stoppedReason === 'cutoff')
  })

  it('uses response fallbacks and the global fetch boundary without leaking auth', async () => {
    const original = globalThis.fetch
    let requested = ''
    globalThis.fetch = (async (input, init) => {
      requested = String(input)
      assert.equal(new Headers(init?.headers).get('authorization'), 'Bearer token')
      return Response.json({})
    }) as typeof fetch
    try {
      const result = await fetchBookmarksPage({
        accessToken: 'token',
        userId: 'user/with slash',
        maxResults: 999,
        fetchImpl: globalThis.fetch,
      })
      assert.deepEqual(result.tweets, [])
      assert.equal(result.resultCount, 0)
      assert.equal(result.nextToken, null)
      assert.equal(result.users.size, 0)
      assert.equal(result.media.size, 0)
      assert.match(requested, /users\/user%2Fwith%20slash\/bookmarks/)
      assert.match(requested, /max_results=100/)
    } finally {
      globalThis.fetch = original
    }
  })

  it('normalizes note tweets and both media URL variants without an author', () => {
    const normalized = normalizeTweet(
      {
        id: 'media-1',
        text: 'short',
        note_tweet: { text: 'long-form text' },
        attachments: { media_keys: ['direct', 'preview', 'missing'] },
      },
      new Map(),
      new Map([
        ['direct', { media_key: 'direct', url: 'https://cdn.example/direct.jpg' }],
        ['preview', { media_key: 'preview', preview_image_url: 'https://cdn.example/preview.jpg' }],
      ]),
    )
    assert.equal(normalized.text, 'long-form text')
    assert.equal(normalized.authorHandle, null)
    assert.equal(normalized.url, 'https://x.com/i/web/status/media-1')
    assert.deepEqual(normalized.mediaUrls, [
      'https://cdn.example/direct.jpg',
      'https://cdn.example/preview.jpg',
    ])
  })

  it('honors shouldCancel before issuing a request', async () => {
    let calls = 0
    const result = await iterateBookmarks({
      accessToken: 'token',
      userId: 'u1',
      cutoffAt: new Date(0),
      shouldCancel: async () => true,
      fetchImpl: async () => {
        calls++
        return Response.json(page([]))
      },
    })
    assert.equal(result.stoppedReason, 'cancelled')
    assert.equal(calls, 0)
  })

  it('cancels rate-limit backoff instead of waiting out Retry-After', async () => {
    const controller = new AbortController()
    const startedAt = Date.now()
    const result = await iterateBookmarks({
      accessToken: 'token',
      userId: 'u1',
      cutoffAt: new Date(0),
      signal: controller.signal,
      fetchImpl: async () => {
        setTimeout(() => controller.abort(), 5)
        return new Response('rate', { status: 429, headers: { 'retry-after': '10' } })
      },
    })
    assert.equal(result.stoppedReason, 'cancelled')
    assert.ok(Date.now() - startedAt < 1_000)
  })

  it('retries a transient 5xx and cancels an aborting retry sleep', async () => {
    let calls = 0
    const recovered = await iterateBookmarks({
      accessToken: 'token',
      userId: 'u1',
      cutoffAt: new Date(0),
      fetchImpl: async () => {
        calls++
        return calls === 1
          ? new Response('temporary', { status: 502 })
          : Response.json(page([]))
      },
      sleep: async () => {},
    })
    assert.equal(recovered.stoppedReason, 'end')
    assert.equal(calls, 2)

    const cancelled = await iterateBookmarks({
      accessToken: 'token',
      userId: 'u1',
      cutoffAt: new Date(0),
      fetchImpl: async () => new Response('temporary', { status: 503 }),
      sleep: async () => {
        throw new DOMException('Aborted', 'AbortError')
      },
    })
    assert.equal(cancelled.stoppedReason, 'cancelled')
  })

  it('surfaces non-Error transport failures unchanged', async () => {
    await assert.rejects(
      () =>
        iterateBookmarks({
          accessToken: 'token',
          userId: 'u1',
          cutoffAt: new Date(0),
          fetchImpl: async () => {
            throw 'socket closed'
          },
        }),
      (error: unknown) => error === 'socket closed',
    )
  })

  it('deduplicates first occurrence and merges batches with last-write-wins', () => {
    const first = normalizeTweet({ id: 'same', text: 'first' }, new Map(), new Map())
    const second = normalizeTweet({ id: 'same', text: 'second' }, new Map(), new Map())
    const other = normalizeTweet({ id: 'other', text: 'other' }, new Map(), new Map())
    assert.deepEqual(dedupeBySourceId([first, second, other]).map((item) => item.text), [
      'first',
      'other',
    ])
    const merged = mergeImportBatches([[first, other], [second]])
    assert.equal(merged.size, 2)
    assert.equal(merged.get('same')?.text, 'second')
  })
})
