/**
 * X (Twitter) OAuth 2.0 Authorization Code + PKCE.
 * Tokens stored via desktop secrets abstraction — never plain Setting for access/refresh.
 */
import fs from 'fs'
import prisma from '@/lib/db'
import { secretsEnvPath, parseEnvFile, readSecret, writeSecretsFile, loadSecretsFileIntoEnv } from '@/lib/desktop-secrets'
import { reserveUsage } from '@/lib/usage-budget'
import {
  addOauthSession,
  generatePkce as pureGeneratePkce,
  generateState as pureGenerateState,
  mergeRefreshedTokens as pureMergeRefreshedTokens,
  parseOauthSessions,
  serializeOauthSessions,
  takeOauthSession,
} from '@/lib/x/oauth-pure'

export {
  verifyPkce,
  isAllowedRedirectUri,
  mergeRefreshedTokens,
} from '@/lib/x/oauth-pure'

const AUTH_URL = 'https://twitter.com/i/oauth2/authorize'
const TOKEN_URL = 'https://api.x.com/2/oauth2/token'
const REVOKE_URL = 'https://api.x.com/2/oauth2/revoke'
const SCOPES = ['bookmark.read', 'tweet.read', 'users.read', 'offline.access']
const OAUTH_SESSION_KEY = 'x_oauth_session'
const MAX_OAUTH_SESSIONS = 8
const X_HTTP_TIMEOUT_MS = 15_000

const TOKEN_KEYS = {
  access: 'X_ACCESS_TOKEN',
  refresh: 'X_REFRESH_TOKEN',
  expires: 'X_TOKEN_EXPIRES_AT',
  userId: 'X_USER_ID',
  username: 'X_USERNAME',
  name: 'X_DISPLAY_NAME',
} as const

/** In-memory mirror of access token after refresh/disconnect for immediate consistency. */
let memoryTokenSnapshot: {
  accessToken: string | null
  refreshToken: string | null
  expiresAt: number | null
} | null = null

let oauthSessionTail: Promise<void> = Promise.resolve()

async function withOauthSessionLock<T>(work: () => Promise<T>): Promise<T> {
  const previous = oauthSessionTail
  let release!: () => void
  oauthSessionTail = new Promise<void>((resolve) => {
    release = resolve
  })
  await previous
  try {
    return await work()
  } finally {
    release()
  }
}

async function fetchWithTimeout(
  input: string,
  init: RequestInit,
  timeoutMs = X_HTTP_TIMEOUT_MS,
): Promise<Response> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    return await fetch(input, { ...init, signal: controller.signal })
  } finally {
    clearTimeout(timer)
  }
}

export function getScopes(): string[] {
  return [...SCOPES]
}

export async function getClientCredentials(): Promise<{
  clientId: string | null
  clientSecret: string | null
}> {
  loadSecretsFileIntoEnv()
  return {
    clientId: readSecret('X_OAUTH_CLIENT_ID') || null,
    clientSecret: readSecret('X_OAUTH_CLIENT_SECRET') || null,
  }
}

export function generatePkce(): { verifier: string; challenge: string } {
  return pureGeneratePkce()
}

export function generateState(): string {
  return pureGenerateState()
}

export async function saveOauthSession(data: {
  state: string
  verifier: string
  redirectUri: string
}): Promise<void> {
  await withOauthSessionLock(async () => {
    const expires = new Date(Date.now() + 10 * 60 * 1000).toISOString()
    const row = await prisma.setting.findUnique({ where: { key: OAUTH_SESSION_KEY } })
    const map = parseOauthSessions(row?.value)
    const next = addOauthSession(
      map,
      { ...data, expires },
      MAX_OAUTH_SESSIONS,
    )
    const value = serializeOauthSessions(next)
    await prisma.setting.upsert({
      where: { key: OAUTH_SESSION_KEY },
      create: { key: OAUTH_SESSION_KEY, value },
      update: { value },
    })
  })
}

/**
 * Consume only the matching OAuth state.
 * Incorrect state never clears a different legitimate parallel session.
 */
export async function consumeOauthSession(state: string): Promise<{
  verifier: string
  redirectUri: string
} | null> {
  return withOauthSessionLock(async () => {
    const row = await prisma.setting.findUnique({ where: { key: OAUTH_SESSION_KEY } })
    if (!row) return null
    const map = parseOauthSessions(row.value)
    const taken = takeOauthSession(map, state, Date.now())
    if (!taken) {
      // Persist pruned expired sessions only; keep valid others.
      const keep = parseOauthSessions(row.value)
      const now = Date.now()
      for (const [k, v] of [...keep.entries()]) {
        if (new Date(v.expires).getTime() < now) keep.delete(k)
      }
      if (keep.size === 0) {
        await prisma.setting.delete({ where: { key: OAUTH_SESSION_KEY } }).catch(() => {})
      } else if (keep.size !== map.size) {
        await prisma.setting.update({
          where: { key: OAUTH_SESSION_KEY },
          data: { value: serializeOauthSessions(keep) },
        })
      }
      return null
    }
    if (taken.next.size === 0) {
      await prisma.setting.delete({ where: { key: OAUTH_SESSION_KEY } }).catch(() => {})
    } else {
      await prisma.setting.update({
        where: { key: OAUTH_SESSION_KEY },
        data: { value: serializeOauthSessions(taken.next) },
      })
    }
    return { verifier: taken.session.verifier, redirectUri: taken.session.redirectUri }
  })
}

export function buildAuthorizeUrl(params: {
  clientId: string
  redirectUri: string
  state: string
  challenge: string
}): string {
  const q = new URLSearchParams({
    response_type: 'code',
    client_id: params.clientId,
    redirect_uri: params.redirectUri,
    scope: SCOPES.join(' '),
    state: params.state,
    code_challenge: params.challenge,
    code_challenge_method: 'S256',
  })
  return `${AUTH_URL}?${q.toString()}`
}

function basicAuthHeader(clientId: string, clientSecret: string | null): Record<string, string> {
  if (!clientSecret) return {}
  const token = Buffer.from(`${clientId}:${clientSecret}`).toString('base64')
  return { Authorization: `Basic ${token}` }
}

type ExchangeParams = {
  code: string
  redirectUri: string
  verifier: string
}

type ExchangedTokens = {
  access_token: string
  refresh_token?: string
  expires_in?: number
  scope?: string
}

const OAUTH_BUDGET_RESERVED = Symbol('oauth-budget-reserved')

async function exchangeCodeRequest(
  params: ExchangeParams,
  reservation?: typeof OAUTH_BUDGET_RESERVED,
): Promise<ExchangedTokens> {
  const { clientId, clientSecret } = await getClientCredentials()
  if (!clientId) throw new Error('X OAuth Client ID no configurado')

  const body = new URLSearchParams({
    grant_type: 'authorization_code',
    code: params.code,
    redirect_uri: params.redirectUri,
    code_verifier: params.verifier,
    client_id: clientId,
  })

  if (reservation !== OAUTH_BUDGET_RESERVED) {
    await reserveUsage('x_api_requests', 1, 'x-oauth-exchange')
  }
  const res = await fetchWithTimeout(TOKEN_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      ...basicAuthHeader(clientId, clientSecret),
    },
    body,
  })
  if (!res.ok) {
    throw new Error(`Token exchange falló (${res.status})`)
  }
  return res.json() as Promise<ExchangedTokens>
}

export async function exchangeCode(params: ExchangeParams): Promise<ExchangedTokens> {
  return exchangeCodeRequest(params)
}

export async function refreshAccessToken(refreshToken: string): Promise<{
  access_token: string
  refresh_token?: string
  expires_in?: number
}> {
  const { clientId, clientSecret } = await getClientCredentials()
  if (!clientId) throw new Error('X OAuth Client ID no configurado')

  const body = new URLSearchParams({
    grant_type: 'refresh_token',
    refresh_token: refreshToken,
    client_id: clientId,
  })

  await reserveUsage('x_api_requests', 1, 'x-oauth-refresh')
  const res = await fetchWithTimeout(TOKEN_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      ...basicAuthHeader(clientId, clientSecret),
    },
    body,
  })
  if (!res.ok) {
    throw new Error(`Refresh token falló (${res.status})`)
  }
  return res.json() as Promise<{
    access_token: string
    refresh_token?: string
    expires_in?: number
  }>
}

/** Persist tokens in secrets.env — never log values. Rotates memory immediately. */
export function storeTokens(tokens: {
  access_token: string
  refresh_token?: string
  expires_in?: number
  userId?: string
  username?: string
  name?: string
}): void {
  const expiresAtMs = tokens.expires_in != null
    ? Date.now() + tokens.expires_in * 1000
    : null
  const expiresAt = expiresAtMs != null ? String(expiresAtMs) : undefined
  memoryTokenSnapshot = {
    accessToken: tokens.access_token,
    refreshToken: tokens.refresh_token ?? null,
    expiresAt: expiresAtMs,
  }
  process.env[TOKEN_KEYS.access] = tokens.access_token
  if (tokens.refresh_token) process.env[TOKEN_KEYS.refresh] = tokens.refresh_token
  else delete process.env[TOKEN_KEYS.refresh]
  if (expiresAt) process.env[TOKEN_KEYS.expires] = expiresAt
  else delete process.env[TOKEN_KEYS.expires]
  for (const [key, value] of [
    [TOKEN_KEYS.userId, tokens.userId],
    [TOKEN_KEYS.username, tokens.username],
    [TOKEN_KEYS.name, tokens.name],
  ] as const) {
    if (value) process.env[key] = value
    else delete process.env[key]
  }
  writeSecretsFile({
    [TOKEN_KEYS.access]: tokens.access_token,
    [TOKEN_KEYS.refresh]: tokens.refresh_token,
    [TOKEN_KEYS.expires]: expiresAt,
    [TOKEN_KEYS.userId]: tokens.userId,
    [TOKEN_KEYS.username]: tokens.username,
    [TOKEN_KEYS.name]: tokens.name,
  })
}

export function clearTokens(): void {
  memoryTokenSnapshot = {
    accessToken: null,
    refreshToken: null,
    expiresAt: null,
  }
  delete process.env[TOKEN_KEYS.access]
  delete process.env[TOKEN_KEYS.refresh]
  delete process.env[TOKEN_KEYS.expires]
  delete process.env[TOKEN_KEYS.userId]
  delete process.env[TOKEN_KEYS.username]
  delete process.env[TOKEN_KEYS.name]
  writeSecretsFile({
    [TOKEN_KEYS.access]: undefined,
    [TOKEN_KEYS.refresh]: undefined,
    [TOKEN_KEYS.expires]: undefined,
    [TOKEN_KEYS.userId]: undefined,
    [TOKEN_KEYS.username]: undefined,
    [TOKEN_KEYS.name]: undefined,
  })
}

export function readStoredTokens(): {
  accessToken: string | null
  refreshToken: string | null
  expiresAt: number | null
  userId: string | null
  username: string | null
  name: string | null
} {
  loadSecretsFileIntoEnv()
  let file: Record<string, string> = {}
  try {
    const p = secretsEnvPath()
    if (fs.existsSync(p)) file = parseEnvFile(fs.readFileSync(p, 'utf8'))
  } catch { /* */ }

  const get = (k: string) => process.env[k] || file[k] || null
  const exp = get(TOKEN_KEYS.expires)
  // Memory wins after refresh/disconnect (immediate rotation)
  const accessToken = memoryTokenSnapshot
    ? memoryTokenSnapshot.accessToken
    : get(TOKEN_KEYS.access)
  const refreshToken = memoryTokenSnapshot
    ? memoryTokenSnapshot.refreshToken
    : get(TOKEN_KEYS.refresh)
  const expiresAt = memoryTokenSnapshot
    ? memoryTokenSnapshot.expiresAt
    : exp
      ? Number(exp)
      : null
  return {
    accessToken,
    refreshToken,
    expiresAt,
    userId: get(TOKEN_KEYS.userId),
    username: get(TOKEN_KEYS.username),
    name: get(TOKEN_KEYS.name),
  }
}

export async function getValidAccessToken(): Promise<string | null> {
  const t = readStoredTokens()
  if (!t.accessToken) return null
  const skew = 60_000
  if (t.expiresAt && t.expiresAt - skew < Date.now() && t.refreshToken) {
    try {
      const refreshed = await refreshAccessToken(t.refreshToken)
      const merged = pureMergeRefreshedTokens(
        {
          accessToken: t.accessToken,
          refreshToken: t.refreshToken,
          userId: t.userId ?? undefined,
        },
        refreshed,
      )
      storeTokens({
        access_token: merged.access_token,
        refresh_token: merged.refresh_token,
        expires_in: merged.expires_in,
        userId: t.userId ?? undefined,
        username: t.username ?? undefined,
        name: t.name ?? undefined,
      })
      return merged.access_token
    } catch {
      return null
    }
  }
  if (t.expiresAt && t.expiresAt - skew < Date.now()) return null
  return t.accessToken
}

type XIdentity = {
  id: string
  name: string
  username: string
}

async function fetchMeRequest(
  accessToken: string,
  reservation?: typeof OAUTH_BUDGET_RESERVED,
): Promise<XIdentity> {
  if (reservation !== OAUTH_BUDGET_RESERVED) {
    await reserveUsage('x_api_requests', 1, 'x-users-me')
  }
  const res = await fetchWithTimeout('https://api.x.com/2/users/me?user.fields=name,username', {
    headers: { Authorization: `Bearer ${accessToken}` },
  })
  if (!res.ok) throw new Error(`users/me falló (${res.status})`)
  const data = (await res.json()) as { data: { id: string; name: string; username: string } }
  return data.data
}

export async function fetchMe(accessToken: string): Promise<XIdentity> {
  return fetchMeRequest(accessToken)
}

/**
 * Complete the callback under one durable two-request reservation. Persist the
 * issued token immediately, before users/me, so a transport failure never
 * leaves a live remote token that Midor has forgotten and cannot revoke.
 */
export async function completeOauthConnection(params: ExchangeParams): Promise<{
  tokens: ExchangedTokens
  identity: XIdentity
}> {
  await reserveUsage('x_api_requests', 2, 'x-oauth-connect')
  const tokens = await exchangeCodeRequest(params, OAUTH_BUDGET_RESERVED)
  storeTokens(tokens)
  const identity = await fetchMeRequest(tokens.access_token, OAUTH_BUDGET_RESERVED)
  storeTokens({
    ...tokens,
    userId: identity.id,
    username: identity.username,
    name: identity.name,
  })
  return { tokens, identity }
}

export async function disconnectX(): Promise<void> {
  const t = readStoredTokens()
  const { clientId, clientSecret } = await getClientCredentials()
  if (t.accessToken) {
    try {
      if (!clientId) throw new Error('Falta Client ID para revocar el token de X')
      const body = new URLSearchParams({
        token: t.accessToken,
        token_type_hint: 'access_token',
        client_id: clientId,
      })
      await reserveUsage('x_security_requests', 1, 'x-oauth-revoke')
      const response = await fetchWithTimeout(REVOKE_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          ...basicAuthHeader(clientId, clientSecret),
        },
        body,
      })
      if (!response.ok) throw new Error(`Revocación X falló (${response.status})`)
    } catch (error) {
      await prisma.setting.upsert({
        where: { key: 'x_connection_status' },
        create: { key: 'x_connection_status', value: 'error' },
        update: { value: 'error' },
      })
      // Preserve the credential so the user can retry revocation instead of
      // receiving a false “disconnected” while the remote token remains live.
      throw error
    }
  }
  clearTokens()
  await prisma.setting.upsert({
    where: { key: 'x_connection_status' },
    create: { key: 'x_connection_status', value: 'disconnected' },
    update: { value: 'disconnected' },
  })
}

export type XConnectionStatus = {
  status: 'disconnected' | 'connecting' | 'connected' | 'error'
  username: string | null
  name: string | null
  userId: string | null
  lastSync: string | null
  hasClientId: boolean
  scopes: string[]
  error?: string
}

export async function getConnectionStatus(): Promise<XConnectionStatus> {
  const { clientId } = await getClientCredentials()
  const t = readStoredTokens()
  const lastSync = await prisma.setting.findUnique({ where: { key: 'x_last_sync' } })
  const statusRow = await prisma.setting.findUnique({ where: { key: 'x_connection_status' } })

  if (!t.accessToken) {
    return {
      status: statusRow?.value === 'error' ? 'error' : 'disconnected',
      username: null,
      name: null,
      userId: null,
      lastSync: lastSync?.value ?? null,
      hasClientId: Boolean(clientId),
      scopes: SCOPES,
      error: statusRow?.value === 'error' ? 'Requiere reconexión OAuth' : undefined,
    }
  }

  if (t.expiresAt && t.expiresAt - 60_000 < Date.now() && !t.refreshToken) {
    return {
      status: 'error',
      username: t.username,
      name: t.name,
      userId: t.userId,
      lastSync: lastSync?.value ?? null,
      hasClientId: Boolean(clientId),
      scopes: SCOPES,
      error: 'Token expirado sin refresh token; reconecta X.',
    }
  }

  if (statusRow?.value === 'error') {
    return {
      status: 'error',
      username: t.username,
      name: t.name,
      userId: t.userId,
      lastSync: lastSync?.value ?? null,
      hasClientId: Boolean(clientId),
      scopes: SCOPES,
      error: 'Conexión incompleta o revocación pendiente; reintenta la operación.',
    }
  }

  return {
    status: 'connected',
    username: t.username,
    name: t.name,
    userId: t.userId,
    lastSync: lastSync?.value ?? null,
    hasClientId: Boolean(clientId),
    scopes: SCOPES,
  }
}
