import { NextRequest, NextResponse } from 'next/server'
import { createHash } from 'node:crypto'
import { rateLimit, getClientId } from './lib/rate-limit'
import {
  DESKTOP_SESSION_COOKIE,
  secretMatches,
  validateBrowserIntent,
} from './lib/request-security'

/**
 * Next 16 request proxy:
 * 1. Rate limiting for AI + write routes.
 * 2. Basic Auth for configured deployments.
 */
export function proxy(request: NextRequest): NextResponse {
  const { pathname } = request.nextUrl
  const method = request.method
  const clientId = getClientId(request)

  const desktopToken = process.env.MIDOR_DESKTOP_SESSION_TOKEN?.trim()
  // Health returns only a one-way proof of the process secret. The verifier
  // must never disclose that secret to an untrusted listener.
  if (pathname === '/api/desktop/health' && method === 'GET') return NextResponse.next()

  // The hidden Tauri window visits this one-time URL after the sidecar proves
  // possession of the launch nonce. Exchange it for a strict HttpOnly cookie
  // and remove the token from browser history immediately.
  const bootstrapToken = request.nextUrl.searchParams.get('midor_session')
  if (pathname === '/' && desktopToken && secretMatches(bootstrapToken, desktopToken)) {
    const clean = request.nextUrl.clone()
    clean.searchParams.delete('midor_session')
    const response = NextResponse.redirect(clean)
    response.cookies.set(DESKTOP_SESSION_COOKIE, desktopToken, {
      httpOnly: true,
      sameSite: 'strict',
      secure: false, // Tauri serves the app only on loopback HTTP.
      path: '/',
    })
    response.headers.set('Cache-Control', 'no-store')
    return response
  }

  const desktopAuthorized = desktopToken
    ? secretMatches(request.cookies.get(DESKTOP_SESSION_COOKIE)?.value, desktopToken)
    : false

  const browserIntent = validateBrowserIntent({
    method,
    requestOrigin: request.headers.get('origin'),
    effectiveOrigin: request.nextUrl.origin,
    secFetchSite: request.headers.get('sec-fetch-site'),
    allowedOrigins: process.env.MIDOR_ALLOWED_ORIGINS,
  })
  if (!browserIntent.allowed) {
    return NextResponse.json({ error: 'Origen de solicitud no permitido.' }, { status: 403 })
  }

  // OAuth state is the one-time capability for this cross-site GET. Desktop's
  // Strict cookie is intentionally absent on the first hop back from X.
  if (pathname === '/api/import/x-oauth/callback' && method === 'GET') {
    const state = request.nextUrl.searchParams.get('state') ?? ''
    // generateState() currently emits 16 random bytes as 22 base64url chars.
    // Accept that 128-bit capability (and longer future encodings), never a
    // made-up length that can diverge from the OAuth generator.
    if (/^[A-Za-z0-9_-]{22,128}$/.test(state)) {
      const stateHash = createHash('sha256').update(state).digest('hex')
      const callbackLimit = rateLimit(stateHash, {
        max: 5,
        windowMs: 60_000,
        prefix: 'x-oauth-callback-state',
      })
      const callbackFloodLimit = rateLimit(clientId, {
        max: 120,
        windowMs: 60_000,
        prefix: 'x-oauth-callback-global',
      })
      if (!callbackLimit.allowed || !callbackFloodLimit.allowed) {
        const resetAt = Math.max(callbackLimit.resetAt, callbackFloodLimit.resetAt)
        return NextResponse.json(
          { error: 'Demasiadas respuestas OAuth. Espera un momento.' },
          {
            status: 429,
            headers: { 'Retry-After': String(Math.ceil((resetAt - Date.now()) / 1000)) },
          },
        )
      }
      return NextResponse.next()
    }
  }

  const username = process.env.MIDOR_USERNAME?.trim() || process.env.SIFTLY_USERNAME?.trim()
  const password = process.env.MIDOR_PASSWORD?.trim() || process.env.SIFTLY_PASSWORD?.trim()
  let authorized = desktopAuthorized

  if (!authorized && username && password) {
    const authHeader = request.headers.get('Authorization')
    if (authHeader?.startsWith('Basic ')) {
      try {
        const decoded = atob(authHeader.slice(6))
        const colonIdx = decoded.indexOf(':')
        authorized = colonIdx !== -1 && secretMatches(decoded.slice(0, colonIdx), username) && secretMatches(decoded.slice(colonIdx + 1), password)
      } catch {
        authorized = false
      }
    }
  }

  if (!authorized) {
    if (!username || !password) {
      if (process.env.NODE_ENV !== 'production' && process.env.MIDOR_INSECURE_DEV !== '0') {
        authorized = true
      } else {
        return new NextResponse('Midor requiere una sesión de escritorio o credenciales del servidor.', {
          status: 503,
          headers: { 'Cache-Control': 'no-store' },
        })
      }
    } else {
      return new NextResponse('Unauthorized', {
        status: 401,
        headers: { 'WWW-Authenticate': 'Basic realm="Midor Studio"' },
      })
    }
  }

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
  } else if (pathname === '/api/ingest' && method === 'POST') {
    rateLimitResult = rateLimit(clientId, { max: 10, windowMs: 60_000, prefix: 'ingest-ai' })
  } else if (pathname === '/api/analyze/images' && method === 'POST') {
    rateLimitResult = rateLimit(clientId, { max: 2, windowMs: 10 * 60_000, prefix: 'vision-batch' })
  } else if (pathname === '/api/settings/test' && method === 'POST') {
    rateLimitResult = rateLimit(clientId, { max: 5, windowMs: 60 * 60_000, prefix: 'provider-test' })
  } else if (pathname === '/api/onboarding' && method === 'POST') {
    rateLimitResult = rateLimit(clientId, { max: 20, windowMs: 10 * 60_000, prefix: 'onboarding' })
  } else if (pathname === '/api/import/x-oauth/sync' && method === 'POST') {
    rateLimitResult = rateLimit(clientId, { max: 3, windowMs: 60 * 60_000, prefix: 'x-sync' })
  } else if (pathname === '/api/export' && method === 'GET') {
    rateLimitResult = rateLimit(clientId, { max: 3, windowMs: 10 * 60_000, prefix: 'export' })
  } else if (pathname === '/api/link-preview' && method === 'GET') {
    rateLimitResult = rateLimit(clientId, { max: 20, windowMs: 60_000, prefix: 'link-preview' })
  } else if (pathname === '/api/media' && method === 'GET') {
    rateLimitResult = rateLimit(clientId, { max: 60, windowMs: 60_000, prefix: 'media' })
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

  return NextResponse.next()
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
