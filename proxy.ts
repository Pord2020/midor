import { NextRequest, NextResponse } from 'next/server'
import { rateLimit, getClientId } from './lib/rate-limit'

/**
 * Next 16 request proxy:
 * 1. Rate limiting for AI + write routes.
 * 2. Basic Auth for configured deployments.
 */
export function proxy(request: NextRequest): NextResponse {
  const { pathname } = request.nextUrl
  const method = request.method
  const clientId = getClientId(request)
  const hostname = request.nextUrl.hostname.toLowerCase()
  const isLoopback = hostname === 'localhost' || hostname.endsWith('.localhost') ||
    hostname === '127.0.0.1' || hostname === '::1' || hostname === '[::1]'

  let rateLimitResult: ReturnType<typeof rateLimit> | null = null

  if (pathname === '/api/ask') {
    rateLimitResult = rateLimit(clientId, { max: 20, windowMs: 60_000, prefix: 'ask' })
  } else if (pathname === '/api/search/ai') {
    rateLimitResult = rateLimit(clientId, { max: 30, windowMs: 60_000, prefix: 'search-ai' })
  } else if (pathname === '/api/digest' && method === 'POST') {
    rateLimitResult = rateLimit(clientId, { max: 3, windowMs: 10 * 60_000, prefix: 'digest' })
  } else if (/^\/api\/categories\/[^/]+\/summary$/.test(pathname)) {
    rateLimitResult = rateLimit(clientId, { max: 5, windowMs: 60_000, prefix: 'cat-summary' })
  } else if (pathname === '/api/sync/vault' && method === 'POST') {
    rateLimitResult = rateLimit(clientId, { max: 6, windowMs: 60_000, prefix: 'sync' })
  } else if (pathname.startsWith('/api/learn') && method === 'POST') {
    rateLimitResult = rateLimit(clientId, { max: 10, windowMs: 60_000, prefix: 'learn' })
  } else if (pathname === '/api/ingest/url' && method === 'POST') {
    rateLimitResult = rateLimit(clientId, { max: 600, windowMs: 60_000, prefix: 'ingest' })
  } else if (pathname === '/api/categorize' && method === 'POST') {
    rateLimitResult = rateLimit(clientId, { max: 5, windowMs: 60_000, prefix: 'categorize' })
  }

  if (rateLimitResult && !rateLimitResult.allowed) {
    return NextResponse.json(
      { error: 'Demasiadas peticiones. Espera un momento.' },
      {
        status: 429,
        headers: { 'Retry-After': String(Math.ceil((rateLimitResult.resetAt - Date.now()) / 1000)) },
      },
    )
  }

  const username = process.env.MIDOR_USERNAME?.trim() || process.env.SIFTLY_USERNAME?.trim()
  const password = process.env.MIDOR_PASSWORD?.trim() || process.env.SIFTLY_PASSWORD?.trim()

  if (!username || !password) {
    if (isLoopback || process.env.MIDOR_ALLOW_UNAUTHENTICATED === '1') return NextResponse.next()
    return new NextResponse('Midor requiere MIDOR_USERNAME y MIDOR_PASSWORD para conexiones no locales.', {
      status: 503,
      headers: { 'Cache-Control': 'no-store' },
    })
  }

  // Bookmarklet cross-origin cannot send Basic Auth; keep this exception local.
  if (pathname === '/api/import/bookmarklet' && isLoopback) return NextResponse.next()

  const authHeader = request.headers.get('Authorization')
  if (authHeader?.startsWith('Basic ')) {
    try {
      const decoded = atob(authHeader.slice(6))
      const colonIdx = decoded.indexOf(':')
      if (colonIdx !== -1 && decoded.slice(0, colonIdx) === username && decoded.slice(colonIdx + 1) === password) {
        return NextResponse.next()
      }
    } catch {
      /* fall through */
    }
  }

  return new NextResponse('Unauthorized', {
    status: 401,
    headers: { 'WWW-Authenticate': 'Basic realm="Midor Studio"' },
  })
}

export const config = {
  matcher: [
    '/api/ask',
    '/api/categories/:path*/summary',
    '/api/digest',
    '/api/search/ai',
    '/api/sync/vault',
    '/api/learn/:path*',
    '/api/ingest/:path*',
    '/api/categorize',
    '/((?!_next/|favicon.ico|icon.svg).*)',
  ],
}
