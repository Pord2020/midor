/**
 * Expand shortlinks (t.co, bit.ly, …) by following redirects.
 * Used so Recursos show the real destination, not the opaque short URL.
 */

const SHORT_HOSTS = new Set([
  't.co',
  'bit.ly',
  'bitly.com',
  'tinyurl.com',
  'ow.ly',
  'buff.ly',
  'rebrand.ly',
  'cutt.ly',
  'is.gd',
  'goo.gl',
  'rb.gy',
  'lnkd.in',
])

const cache = new Map<string, string>()

export function isShortUrl(url: string): boolean {
  try {
    const host = new URL(url).hostname.replace(/^www\./, '').toLowerCase()
    return SHORT_HOSTS.has(host)
  } catch {
    return false
  }
}

/**
 * Resolve a URL to its final location (HEAD/GET, no body).
 * Falls back to the original URL on any failure.
 */
export async function resolveFinalUrl(
  url: string,
  opts: { timeoutMs?: number } = {},
): Promise<string> {
  const trimmed = url.trim()
  if (!/^https?:\/\//i.test(trimmed)) return trimmed
  if (cache.has(trimmed)) return cache.get(trimmed)!

  // Only hit the network for known shorteners (cheap + safe)
  if (!isShortUrl(trimmed)) {
    cache.set(trimmed, trimmed)
    return trimmed
  }

  const timeoutMs = opts.timeoutMs ?? 6000
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)

  try {
    // Prefer HEAD; some hosts block it → fall back to GET
    let res = await fetch(trimmed, {
      method: 'HEAD',
      redirect: 'follow',
      signal: controller.signal,
      headers: { 'User-Agent': 'MidorStudio/1.0 (resource-expand)' },
    })
    if (!res.ok || !res.url) {
      res = await fetch(trimmed, {
        method: 'GET',
        redirect: 'follow',
        signal: controller.signal,
        headers: { 'User-Agent': 'MidorStudio/1.0 (resource-expand)' },
      })
    }
    const finalUrl = res.url || trimmed
    cache.set(trimmed, finalUrl)
    return finalUrl
  } catch {
    cache.set(trimmed, trimmed)
    return trimmed
  } finally {
    clearTimeout(timer)
  }
}

/** Resolve many URLs with a small concurrency limit. */
export async function resolveFinalUrls(
  urls: string[],
  concurrency = 4,
): Promise<Map<string, string>> {
  const out = new Map<string, string>()
  const queue = [...urls]
  const workers = Array.from({ length: Math.min(concurrency, queue.length || 1) }, async () => {
    while (queue.length) {
      const u = queue.shift()!
      out.set(u, await resolveFinalUrl(u))
    }
  })
  await Promise.all(workers)
  return out
}
