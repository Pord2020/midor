import { NextRequest, NextResponse } from 'next/server'
import dns from 'node:dns/promises'
import net from 'node:net'

export const runtime = 'nodejs'

const CACHE_HEADERS = {
  'Cache-Control': 'public, max-age=86400', // cache 24h
}

const BROWSER_UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'

function isPrivateIp(raw: string): boolean {
  const ip = raw.toLowerCase().replace(/^\[|\]$/g, '')
  if (ip.startsWith('::ffff:')) return isPrivateIp(ip.slice('::ffff:'.length))
  if (net.isIPv4(ip)) {
    const octets = ip.split('.').map(Number)
    const [a, b] = octets
    return a === 0 || a === 10 || a === 127 || a === 169 && b === 254 ||
      a === 172 && b >= 16 && b <= 31 || a === 192 && b === 168
  }
  if (net.isIPv6(ip)) {
    return ip === '::1' || ip === '::' || ip.startsWith('fc') || ip.startsWith('fd') || ip.startsWith('fe8') || ip.startsWith('fe9') || ip.startsWith('fea') || ip.startsWith('feb')
  }
  return true
}

/** Resolve and block private/loopback addresses to prevent SSRF. */
async function isPrivateUrl(raw: string): Promise<boolean> {
  try {
    const { protocol, hostname } = new URL(raw)
    if (protocol !== 'http:' && protocol !== 'https:') return true
    const normalizedHostname = hostname.toLowerCase().replace(/^\[|\]$/g, '')
    if (normalizedHostname === 'localhost' || normalizedHostname.endsWith('.localhost')) return true
    if (net.isIP(normalizedHostname)) return isPrivateIp(normalizedHostname)
    const addresses = await dns.lookup(normalizedHostname, { all: true, verbatim: true })
    return addresses.length === 0 || addresses.some(({ address }) => isPrivateIp(address))
  } catch {
    return true // malformed URL
  }
}

/** For JS-rendered platforms that can't be scraped, derive a human-readable title */
function syntheticTitle(finalUrl: string, siteName: string): string {
  try {
    const { hostname, pathname } = new URL(finalUrl)
    const host = hostname.replace(/^www\./, '')

    // X / Twitter articles (x.com/i/article/...)
    if ((host === 'x.com' || host === 'twitter.com') && pathname.startsWith('/i/article')) {
      return 'Article on X'
    }
    // X/Twitter profile or status pages
    if (host === 'x.com' || host === 'twitter.com') {
      return 'View on X'
    }
    // Other platforms with a known site name but no scrape-able title
    if (siteName) return `Article on ${siteName}`
  } catch { /* ignore */ }
  return ''
}

function extractMeta(html: string, ...patterns: RegExp[]): string {
  for (const pattern of patterns) {
    const match = html.match(pattern)
    if (match?.[1]) return decodeHtmlEntities(match[1].trim())
  }
  return ''
}

function decodeHtmlEntities(str: string): string {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
}

/** Try to fetch rich data from Twitter's syndication API (articles, cards, etc.) */
async function fetchXArticlePreview(tweetId: string): Promise<{
  title: string; description: string; image: string; siteName: string; domain: string; url: string
} | null> {
  try {
    const res = await fetch(
      `https://cdn.syndication.twimg.com/tweet-result?id=${tweetId}&token=x`,
      { headers: { 'User-Agent': BROWSER_UA }, signal: AbortSignal.timeout(8000) },
    )
    if (!res.ok) return null
    const data = await res.json() as {
      article?: {
        rest_id?: string
        title?: string
        preview_text?: string
        cover_media?: { media_info?: { original_img_url?: string } }
      }
      card?: {
        name?: string
        binding_values?: Record<string, { string_value?: string; image_value?: { url?: string } }>
      }
      user?: { name?: string; screen_name?: string; profile_image_url_https?: string }
    }

    // X Article (native long-form posts)
    if (data.article?.title) {
      const articleId = data.article.rest_id || tweetId
      return {
        title: data.article.title,
        description: data.article.preview_text || '',
        image: data.article.cover_media?.media_info?.original_img_url || '',
        siteName: data.user?.name || 'X',
        domain: 'x.com',
        url: `https://x.com/i/article/${articleId}`,
      }
    }

    // Twitter Card (link previews embedded in tweets)
    if (data.card?.binding_values) {
      const bv = data.card.binding_values
      const cardTitle = bv.title?.string_value
      if (cardTitle) {
        return {
          title: cardTitle,
          description: bv.description?.string_value || '',
          image: bv.thumbnail_image_original?.image_value?.url
            || bv.thumbnail_image?.image_value?.url
            || bv.summary_photo_image_original?.image_value?.url
            || bv.summary_photo_image?.image_value?.url
            || '',
          siteName: bv.vanity_url?.string_value || data.user?.name || 'X',
          domain: bv.domain?.string_value || 'x.com',
          url: bv.card_url?.string_value || bv.url?.string_value || `https://x.com/i/status/${tweetId}`,
        }
      }
    }

    return null
  } catch {
    return null
  }
}

export async function GET(request: NextRequest): Promise<NextResponse> {
  const url = request.nextUrl.searchParams.get('url')
  if (!url) {
    return NextResponse.json({ error: 'url required' }, { status: 400 })
  }

  if (await isPrivateUrl(url)) {
    return NextResponse.json({ error: 'Invalid URL' }, { status: 400 })
  }

  // Also accept an optional tweetId param for X article enrichment
  const rawTweetId = request.nextUrl.searchParams.get('tweetId')
  const tweetId = rawTweetId && /^\d+$/.test(rawTweetId) ? rawTweetId : null

  try {
    const fetchOptions = {
      headers: {
        'User-Agent': BROWSER_UA,
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9',
        'Cache-Control': 'no-cache',
      },
      redirect: 'manual' as const,
      signal: AbortSignal.timeout(10000),
    }

    let currentUrl = url
    let res!: Response
    for (let redirects = 0; redirects <= 5; redirects += 1) {
      if (await isPrivateUrl(currentUrl)) {
        return NextResponse.json({ error: 'Invalid URL' }, { status: 400 })
      }
      res = await fetch(currentUrl, fetchOptions)
      if (![301, 302, 303, 307, 308].includes(res.status)) break
      const location = res.headers.get('location')
      if (!location || redirects === 5) {
        return NextResponse.json({ error: 'Too many redirects' }, { status: 502 })
      }
      currentUrl = new URL(location, currentUrl).toString()
    }

    if (!res.ok) {
      return NextResponse.json({ error: `HTTP ${res.status}` }, { status: 502 })
    }

    // Keep the final destination check even though redirects are manual.
    if (await isPrivateUrl(currentUrl)) {
      return NextResponse.json({ error: 'Invalid URL' }, { status: 400 })
    }

    // Only read first 50KB — enough for head tags
    const reader = res.body?.getReader()
    if (!reader) return NextResponse.json({ error: 'no body' }, { status: 502 })

    let html = ''
    let bytes = 0
    while (bytes < 50_000) {
      const { done, value } = await reader.read()
      if (done) break
      html += new TextDecoder().decode(value)
      bytes += value.length
      // Stop once we've passed </head>
      if (html.includes('</head>')) break
    }
    reader.cancel().catch(() => {})

    let finalUrl = currentUrl

    // t.co with a browser UA returns a 200 JS-redirect page; the destination URL
    // appears in the <title> tag.  Detect this and use the real destination URL.
    const titleTagMatch = html.match(/<title[^>]*>([^<]+)<\/title>/i)
    const titleTagText = titleTagMatch?.[1]?.trim() ?? ''
    if (
      titleTagText.match(/^https?:\/\//) &&
      (() => { try { return new URL(finalUrl).hostname.includes('t.co') } catch { return false } })()
    ) {
      if (await isPrivateUrl(titleTagText)) {
        return NextResponse.json({ error: 'Invalid URL' }, { status: 400 })
      }
      finalUrl = titleTagText
    }

    const domain = (() => {
      try { return new URL(finalUrl).hostname.replace(/^www\./, '') } catch { return '' }
    })()

    const isXDomain = domain === 'x.com' || domain === 'twitter.com'

    // X article pages (and many X URLs) are JS-rendered — OG scraping returns
    // nothing useful. Try the syndication API first for any X URL when we have a tweetId.
    if (isXDomain && tweetId) {
      const articleData = await fetchXArticlePreview(tweetId)
      if (articleData) {
        return NextResponse.json(articleData, { headers: CACHE_HEADERS })
      }
    }

    const title = extractMeta(
      html,
      /<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i,
      /<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:title["']/i,
      /<meta[^>]+name=["']twitter:title["'][^>]+content=["']([^"']+)["']/i,
    )

    const description = extractMeta(
      html,
      /<meta[^>]+property=["']og:description["'][^>]+content=["']([^"']+)["']/i,
      /<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:description["']/i,
      /<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)["']/i,
      /<meta[^>]+content=["']([^"']+)["'][^>]+name=["']description["']/i,
    )

    const image = extractMeta(
      html,
      /<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i,
      /<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/i,
      /<meta[^>]+name=["']twitter:image["'][^>]+content=["']([^"']+)["']/i,
      /<meta[^>]+content=["']([^"']+)["'][^>]+name=["']twitter:image["']/i,
    )

    const siteName = extractMeta(
      html,
      /<meta[^>]+property=["']og:site_name["'][^>]+content=["']([^"']+)["']/i,
      /<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:site_name["']/i,
    )

    // If OG scrape returned poor results for an X URL, try syndication as fallback
    if (isXDomain && tweetId && !image && (!title || /^(Article on X|View on X|post \/ X|X)$/i.test(title))) {
      const articleData = await fetchXArticlePreview(tweetId)
      if (articleData) {
        return NextResponse.json(articleData, { headers: CACHE_HEADERS })
      }
    }

    const resolvedTitle = title || syntheticTitle(finalUrl, siteName)

    return NextResponse.json(
      { title: resolvedTitle, description, image, siteName, domain, url: finalUrl },
      { headers: CACHE_HEADERS },
    )
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'preview failed'
    return NextResponse.json({ error: msg }, { status: 502, headers: CACHE_HEADERS })
  }
}
