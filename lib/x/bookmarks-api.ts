/**
 * Official X API v2 bookmarks client.
 * GET https://api.x.com/2/users/{id}/bookmarks
 * Rate limit: 180 requests / 15 min / user (documentado).
 */

export type XBookmarkTweet = {
  id: string
  text: string
  created_at?: string
  author_id?: string
  conversation_id?: string
  entities?: unknown
  attachments?: { media_keys?: string[] }
  note_tweet?: { text?: string }
}

export type XUser = {
  id: string
  name?: string
  username?: string
}

export type XMedia = {
  media_key: string
  type?: string
  url?: string
  preview_image_url?: string
}

export type BookmarksPage = {
  tweets: XBookmarkTweet[]
  users: Map<string, XUser>
  media: Map<string, XMedia>
  nextToken: string | null
  resultCount: number
}

export type FetchBookmarksOptions = {
  accessToken: string
  userId: string
  paginationToken?: string
  maxResults?: number
  /** Injected fetch for tests */
  fetchImpl?: typeof fetch
  /** Injected base URL for mock server */
  baseUrl?: string
}

export class XRateLimitError extends Error {
  retryAfterMs: number
  constructor(retryAfterMs: number, message = 'Rate limited (429)') {
    super(message)
    this.name = 'XRateLimitError'
    this.retryAfterMs = retryAfterMs
  }
}

export class XAuthError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'XAuthError'
  }
}

export async function fetchBookmarksPage(opts: FetchBookmarksOptions): Promise<BookmarksPage> {
  const base = opts.baseUrl ?? 'https://api.x.com'
  const fetchFn = opts.fetchImpl ?? fetch
  const params = new URLSearchParams({
    max_results: String(Math.min(100, Math.max(1, opts.maxResults ?? 100))),
    'tweet.fields': 'created_at,author_id,conversation_id,entities,attachments,note_tweet',
    expansions: 'author_id,attachments.media_keys',
    'user.fields': 'name,username',
    'media.fields': 'type,url,preview_image_url',
  })
  if (opts.paginationToken) params.set('pagination_token', opts.paginationToken)

  const url = `${base}/2/users/${encodeURIComponent(opts.userId)}/bookmarks?${params}`
  const res = await fetchFn(url, {
    headers: {
      Authorization: `Bearer ${opts.accessToken}`,
      'User-Agent': 'MidorStudio/0.1.7',
    },
  })

  if (res.status === 429) {
    const ra = res.headers.get('retry-after')
    const ms = ra ? Number(ra) * 1000 : 60_000
    throw new XRateLimitError(Number.isFinite(ms) ? ms : 60_000)
  }
  if (res.status === 401 || res.status === 403) {
    throw new XAuthError(`X API auth error ${res.status}`)
  }
  if (!res.ok) {
    const body = await res.text().catch(() => '')
    throw new Error(`Bookmarks API ${res.status}: ${body.slice(0, 200)}`)
  }

  const json = (await res.json()) as {
    data?: XBookmarkTweet[]
    includes?: { users?: XUser[]; media?: XMedia[] }
    meta?: { next_token?: string; result_count?: number }
  }

  const users = new Map<string, XUser>()
  for (const u of json.includes?.users ?? []) users.set(u.id, u)
  const media = new Map<string, XMedia>()
  for (const m of json.includes?.media ?? []) media.set(m.media_key, m)

  return {
    tweets: json.data ?? [],
    users,
    media,
    nextToken: json.meta?.next_token ?? null,
    resultCount: json.meta?.result_count ?? (json.data?.length ?? 0),
  }
}

export type ImportCounters = {
  found: number
  created: number
  duplicated: number
  updated: number
  inaccessible: number
  errors: number
}

export type NormalizedBookmark = {
  sourceId: string
  text: string
  authorHandle: string | null
  authorName: string | null
  tweetCreatedAt: Date | null
  url: string
  rawJson: string
  mediaUrls: string[]
}

export function normalizeTweet(
  tweet: XBookmarkTweet,
  users: Map<string, XUser>,
  media: Map<string, XMedia>,
): NormalizedBookmark {
  const user = tweet.author_id ? users.get(tweet.author_id) : undefined
  const text = tweet.note_tweet?.text || tweet.text || ''
  const mediaUrls: string[] = []
  for (const key of tweet.attachments?.media_keys ?? []) {
    const m = media.get(key)
    if (m?.url) mediaUrls.push(m.url)
    else if (m?.preview_image_url) mediaUrls.push(m.preview_image_url)
  }
  const handle = user?.username ?? null
  return {
    sourceId: tweet.id,
    text,
    authorHandle: handle,
    authorName: user?.name ?? null,
    tweetCreatedAt: tweet.created_at ? new Date(tweet.created_at) : null,
    url: handle
      ? `https://x.com/${handle}/status/${tweet.id}`
      : `https://x.com/i/web/status/${tweet.id}`,
    rawJson: JSON.stringify({
      id: tweet.id,
      text,
      created_at: tweet.created_at,
      author_id: tweet.author_id,
      conversation_id: tweet.conversation_id,
      provenance: 'x_api_v2_bookmarks',
      capturedAt: new Date().toISOString(),
    }),
    mediaUrls,
  }
}

/**
 * Paginate bookmarks until cutoff date or cancel.
 * Does NOT assume first page covers the full window.
 */
export async function iterateBookmarks(opts: {
  accessToken: string
  userId: string
  cutoffAt: Date
  startCursor?: string | null
  maxPages?: number
  onPage?: (page: BookmarksPage, normalized: NormalizedBookmark[]) => Promise<void> | void
  shouldCancel?: () => boolean | Promise<boolean>
  fetchImpl?: typeof fetch
  baseUrl?: string
  sleep?: (ms: number) => Promise<void>
}): Promise<{ counters: ImportCounters; lastCursor: string | null; stoppedReason: string }> {
  const counters: ImportCounters = {
    found: 0,
    created: 0,
    duplicated: 0,
    updated: 0,
    inaccessible: 0,
    errors: 0,
  }
  let cursor: string | undefined = opts.startCursor ?? undefined
  let lastCursor: string | null = cursor ?? null
  const maxPages = opts.maxPages ?? 50
  const sleep = opts.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)))

  for (let page = 0; page < maxPages; page++) {
    if (opts.shouldCancel && (await opts.shouldCancel())) {
      return { counters, lastCursor, stoppedReason: 'cancelled' }
    }

    let result: BookmarksPage
    try {
      result = await fetchBookmarksPage({
        accessToken: opts.accessToken,
        userId: opts.userId,
        paginationToken: cursor,
        fetchImpl: opts.fetchImpl,
        baseUrl: opts.baseUrl,
      })
    } catch (e) {
      if (e instanceof XRateLimitError) {
        await sleep(e.retryAfterMs)
        page-- // retry same page
        continue
      }
      throw e
    }

    const normalized = result.tweets.map((t) => normalizeTweet(t, result.users, result.media))
    counters.found += normalized.length

    // Stop when entire page is older than cutoff (API returns newest first typically)
    let olderCount = 0
    const inWindow: NormalizedBookmark[] = []
    for (const n of normalized) {
      if (n.tweetCreatedAt && n.tweetCreatedAt < opts.cutoffAt) {
        olderCount++
      } else {
        inWindow.push(n)
      }
    }

    if (opts.onPage) await opts.onPage(result, inWindow)

    lastCursor = result.nextToken
    if (!result.nextToken || result.tweets.length === 0) {
      return { counters, lastCursor, stoppedReason: 'end' }
    }
    // If all tweets on page are older than cutoff, stop
    if (normalized.length > 0 && olderCount === normalized.length) {
      return { counters, lastCursor, stoppedReason: 'cutoff' }
    }
    cursor = result.nextToken
  }

  return { counters, lastCursor, stoppedReason: 'max_pages' }
}

/** Rough cost estimate: $0.001 per Owned Read (document as estimate only). */
export function estimateBookmarkCost(estimatedReads: number): {
  reads: number
  usdEstimate: number
  disclaimer: string
  docsUrl: string
} {
  return {
    reads: estimatedReads,
    usdEstimate: estimatedReads * 0.001,
    disclaimer:
      'Estimación no vinculante. Las tarifas de la API de X pueden cambiar; consulta la documentación oficial.',
    docsUrl: 'https://developer.x.com/en/docs/x-api',
  }
}
