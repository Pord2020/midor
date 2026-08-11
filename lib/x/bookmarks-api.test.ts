import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  estimateBookmarkCost,
  iterateBookmarks,
  normalizeTweet,
  XRateLimitError,
  type XBookmarkTweet,
} from './bookmarks-api'

/** Pure helper mirrored from oauth.mergeRefreshedTokens (avoid loading prisma in unit test). */
function mergeRefreshedTokens(
  prev: { accessToken: string; refreshToken: string; userId?: string },
  next: { access_token: string; refresh_token?: string; expires_in?: number },
) {
  return {
    access_token: next.access_token,
    refresh_token: next.refresh_token ?? prev.refreshToken,
    expires_in: next.expires_in,
    userId: prev.userId,
  }
}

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
})
