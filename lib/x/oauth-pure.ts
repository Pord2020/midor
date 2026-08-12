/**
 * Pure OAuth helpers (no Prisma / filesystem) — safe for unit tests.
 */
import crypto from 'crypto'

export function b64url(buf: Buffer): string {
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export function generatePkce(): { verifier: string; challenge: string } {
  const verifier = b64url(crypto.randomBytes(32))
  const challenge = b64url(crypto.createHash('sha256').update(verifier).digest())
  return { verifier, challenge }
}

export function generateState(): string {
  return b64url(crypto.randomBytes(16))
}

/** Verify PKCE S256: challenge must equal base64url(sha256(verifier)). */
export function verifyPkce(verifier: string, challenge: string): boolean {
  if (!verifier || !challenge) return false
  const expected = b64url(crypto.createHash('sha256').update(verifier).digest())
  return expected === challenge
}

export type OauthSessionRecord = {
  state: string
  verifier: string
  redirectUri: string
  expires: string
}

/**
 * Multi-session store: map state → session.
 * Wrong state must NOT consume a different legitimate session.
 */
export function parseOauthSessions(raw: string | null | undefined): Map<string, OauthSessionRecord> {
  const map = new Map<string, OauthSessionRecord>()
  if (!raw) return map
  try {
    const data = JSON.parse(raw) as
      | OauthSessionRecord
      | { sessions?: OauthSessionRecord[] }
      | OauthSessionRecord[]
    const list: OauthSessionRecord[] = Array.isArray(data)
      ? data
      : 'sessions' in data && Array.isArray(data.sessions)
        ? data.sessions
        : 'state' in data && data.state
          ? [data as OauthSessionRecord]
          : []
    for (const s of list) {
      if (s?.state && s.verifier && s.redirectUri && s.expires) {
        map.set(s.state, s)
      }
    }
  } catch {
    /* corrupt → empty */
  }
  return map
}

export function serializeOauthSessions(map: Map<string, OauthSessionRecord>): string {
  return JSON.stringify({ sessions: [...map.values()] })
}

/**
 * Consume only the matching state. Leaves other sessions intact.
 * Expired or missing state → null without removing others.
 */
export function takeOauthSession(
  map: Map<string, OauthSessionRecord>,
  state: string,
  nowMs = Date.now(),
): { session: OauthSessionRecord; next: Map<string, OauthSessionRecord> } | null {
  // Prune expired first (does not require matching state)
  const next = new Map<string, OauthSessionRecord>()
  for (const [k, v] of map) {
    if (new Date(v.expires).getTime() >= nowMs) next.set(k, v)
  }
  const found = next.get(state)
  if (!found) {
    // Wrong state: do not clear remaining valid sessions
    return null
  }
  next.delete(state)
  return { session: found, next }
}

export function addOauthSession(
  map: Map<string, OauthSessionRecord>,
  session: OauthSessionRecord,
  maxSessions = 8,
): Map<string, OauthSessionRecord> {
  const next = new Map(map)
  next.set(session.state, session)
  // Bound parallel sessions (drop oldest by expires)
  if (next.size > maxSessions) {
    const ordered = [...next.entries()].sort(
      (a, b) => new Date(a[1].expires).getTime() - new Date(b[1].expires).getTime(),
    )
    while (ordered.length > maxSessions) {
      const drop = ordered.shift()
      if (drop) next.delete(drop[0])
    }
  }
  return next
}

/** Exact allowlist match for redirect URI (no prefix tricks). */
export function isAllowedRedirectUri(uri: string, allowlist: string[]): boolean {
  if (!uri || !allowlist.length) return false
  try {
    const u = new URL(uri)
    if (u.hash) return false
    return allowlist.some((a) => a === uri)
  } catch {
    return false
  }
}

export function mergeRefreshedTokens(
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

/** Parse Retry-After: seconds or HTTP-date; invalid → fallbackMs (bounded). */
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
