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
import { fetchPublicBuffer } from '@/lib/safe-fetch'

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

  try {
    const response = await fetchPublicBuffer(trimmed, {
      method: 'HEAD',
      maxBytes: 1,
      timeoutMs: opts.timeoutMs ?? 6_000,
      maxRedirects: 5,
      headers: { 'User-Agent': 'MidorStudio/1.0 (resource-expand)' },
    })
    const finalUrl = response.finalUrl || trimmed
    cache.set(trimmed, finalUrl)
    return finalUrl
  } catch {
    cache.set(trimmed, trimmed)
    return trimmed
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
