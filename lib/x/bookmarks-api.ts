/**
 * Official X API v2 bookmarks client.
 * GET https://api.x.com/2/users/{id}/bookmarks
 * Rate limit: 180 requests / 15 min / user (documentado).
 */
import { reserveUsage } from '@/lib/usage-budget'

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
  /** Cancels an in-flight request. */
  signal?: AbortSignal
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

/** Parse Retry-After (seconds or HTTP-date); invalid → fallback; always bounded. */
export function parseRetryAfterMs(
  header: string | null,
  fallbackMs = 60_000,
  maxMs = 300_000,
): number {
  if (!header) return Math.min(fallbackMs, maxMs)
  const asNum = Number(header)
  if (Number.isFinite(asNum) && asNum >= 0) {
    return Math.min(Math.max(0, asNum * 1000), maxMs)
  }
  const asDate = Date.parse(header)
  if (Number.isFinite(asDate)) {
    const delta = asDate - Date.now()
    if (delta > 0) return Math.min(delta, maxMs)
  }
  return Math.min(fallbackMs, maxMs)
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

  // Injected/mock transports do not consume an external quota. Every real X
  // page is reserved durably before the paid request leaves the process.
  if (!opts.fetchImpl && !opts.baseUrl) {
    await reserveUsage('x_api_requests', 1, 'x-bookmarks')
  }

  const url = `${base}/2/users/${encodeURIComponent(opts.userId)}/bookmarks?${params}`
  const res = await fetchFn(url, {
    headers: {
      Authorization: `Bearer ${opts.accessToken}`,
      'User-Agent': 'MidorStudio/0.1.8',
    },
    signal: opts.signal,
  })

  if (res.status === 429) {
    const ra = res.headers.get('retry-after')
    throw new XRateLimitError(parseRetryAfterMs(ra))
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
/** Max 429/5xx retries per page; total wall-clock budget for retries. */
export const X_IMPORT_MAX_RETRIES = 5
export const X_IMPORT_MAX_RETRY_BUDGET_MS = 120_000

function isAbortError(error: unknown): boolean {
  return (
    (error instanceof DOMException && error.name === 'AbortError') ||
    (error instanceof Error && error.name === 'AbortError')
  )
}

async function abortableSleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError')
  if (!signal) {
    await new Promise((resolve) => setTimeout(resolve, ms))
    return
  }
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    const onAbort = () => {
      clearTimeout(timer)
      reject(new DOMException('Aborted', 'AbortError'))
    }
    signal.addEventListener('abort', onAbort, { once: true })
  })
}

export async function iterateBookmarks(opts: {
  accessToken: string
  userId: string
  cutoffAt: Date
  startCursor?: string | null
  maxPages?: number
  maxRetries?: number
  maxRetryBudgetMs?: number
  onPage?: (page: BookmarksPage, normalized: NormalizedBookmark[]) => Promise<void> | void
  shouldCancel?: () => boolean | Promise<boolean>
  fetchImpl?: typeof fetch
  baseUrl?: string
  sleep?: (ms: number) => Promise<void>
  signal?: AbortSignal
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
  const maxRetries = opts.maxRetries ?? X_IMPORT_MAX_RETRIES
  const maxRetryBudgetMs = opts.maxRetryBudgetMs ?? X_IMPORT_MAX_RETRY_BUDGET_MS
  const sleep = opts.sleep ?? ((ms: number) => abortableSleep(ms, opts.signal))
  let retryBudgetUsed = 0
  let retries = 0

  for (let page = 0; page < maxPages; page++) {
    if (opts.signal?.aborted) {
      return { counters, lastCursor, stoppedReason: 'cancelled' }
    }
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
        signal: opts.signal,
      })
      retries = 0
    } catch (e) {
      if (opts.signal?.aborted || isAbortError(e)) {
        return { counters, lastCursor, stoppedReason: 'cancelled' }
      }
      if (e instanceof XRateLimitError) {
        retries++
        if (retries > maxRetries || retryBudgetUsed + e.retryAfterMs > maxRetryBudgetMs) {
          counters.errors++
          return { counters, lastCursor, stoppedReason: 'rate_limit_exhausted' }
        }
        retryBudgetUsed += e.retryAfterMs
        try {
          await sleep(e.retryAfterMs)
        } catch (sleepError) {
          if (opts.signal?.aborted || isAbortError(sleepError)) {
            return { counters, lastCursor, stoppedReason: 'cancelled' }
          }
          throw sleepError
        }
        page-- // retry same page
        continue
      }
      const msg = e instanceof Error ? e.message : String(e)
      if (/\b5\d\d\b/.test(msg) || /Bookmarks API 5/.test(msg)) {
        retries++
        const backoff = Math.min(30_000, 1000 * 2 ** Math.min(retries, 4))
        if (retries > maxRetries || retryBudgetUsed + backoff > maxRetryBudgetMs) {
          counters.errors++
          throw e
        }
        retryBudgetUsed += backoff
        try {
          await sleep(backoff)
        } catch (sleepError) {
          if (opts.signal?.aborted || isAbortError(sleepError)) {
            return { counters, lastCursor, stoppedReason: 'cancelled' }
          }
          throw sleepError
        }
        page--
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

/** Owned Read pricing is per resource returned, not per HTTP request. */
export function estimateBookmarkCost(estimatedResources: number): {
  reads: number
  usdEstimate: number
  disclaimer: string
  docsUrl: string
} {
  return {
    reads: estimatedResources,
    usdEstimate: estimatedResources * 0.001,
    disclaimer:
      'Estimación no vinculante. Las tarifas de la API de X pueden cambiar; consulta la documentación oficial.',
    docsUrl: 'https://docs.x.com/x-api/getting-started/pricing',
  }
}

/**
 * Deduplicate normalized bookmarks by sourceId (tweet id).
 * Reordering / repeating pages must not create duplicate logical rows.
 */
export function dedupeBySourceId(items: NormalizedBookmark[]): NormalizedBookmark[] {
  const seen = new Map<string, NormalizedBookmark>()
  for (const item of items) {
    if (!seen.has(item.sourceId)) seen.set(item.sourceId, item)
  }
  return [...seen.values()]
}

/**
 * Merge multi-page import batches: same sourceId → same final state (last write wins for mutable fields).
 * Importing the same batch N times yields identical key set.
 */
export function mergeImportBatches(batches: NormalizedBookmark[][]): Map<string, NormalizedBookmark> {
  const state = new Map<string, NormalizedBookmark>()
  for (const batch of batches) {
    for (const item of batch) {
      state.set(item.sourceId, item)
    }
  }
  return state
}
