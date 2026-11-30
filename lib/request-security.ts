import { timingSafeEqual } from 'node:crypto'

export const DESKTOP_SESSION_COOKIE = 'midor_desktop_session'

const UNSAFE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])

export function isUnsafeMethod(method: string): boolean {
  return UNSAFE_METHODS.has(method.toUpperCase())
}

export function secretMatches(actual: string | null | undefined, expected: string | null | undefined): boolean {
  if (!actual || !expected) return false
  const a = Buffer.from(actual)
  const b = Buffer.from(expected)
  return a.length === b.length && timingSafeEqual(a, b)
}

function configuredOrigins(raw: string | undefined): Set<string> {
  const origins = new Set<string>()
  for (const candidate of raw?.split(',') ?? []) {
    try {
      origins.add(new URL(candidate.trim()).origin)
    } catch {
      // Invalid entries never broaden the allowlist.
    }
  }
  return origins
}

export type BrowserIntent = {
  allowed: boolean
  reason?: 'cross_site' | 'origin_mismatch'
}

/**
 * Browser intent boundary for state-changing requests.
 * Authentication proves who is calling; this check proves that a browser did
 * not attach those credentials to a request initiated by another site.
 */
export function validateBrowserIntent(input: {
  method: string
  requestOrigin: string | null
  effectiveOrigin: string
  secFetchSite: string | null
  allowedOrigins?: string
}): BrowserIntent {
  if (!isUnsafeMethod(input.method)) return { allowed: true }

  const fetchSite = input.secFetchSite?.toLowerCase()
  if (fetchSite === 'cross-site') return { allowed: false, reason: 'cross_site' }

  if (!input.requestOrigin) return { allowed: true }

  let origin: string
  try {
    origin = new URL(input.requestOrigin).origin
  } catch {
    return { allowed: false, reason: 'origin_mismatch' }
  }

  const allowed = configuredOrigins(input.allowedOrigins)
  allowed.add(input.effectiveOrigin)
  return allowed.has(origin)
    ? { allowed: true }
    : { allowed: false, reason: 'origin_mismatch' }
}
