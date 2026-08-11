/**
 * X (Twitter) OAuth 2.0 Authorization Code + PKCE.
 * Tokens stored via desktop secrets abstraction — never plain Setting for access/refresh.
 */
import crypto from 'crypto'
import fs from 'fs'
import prisma from '@/lib/db'
import { secretsEnvPath, parseEnvFile, writeSecretsFile, loadSecretsFileIntoEnv } from '@/lib/desktop-secrets'

const AUTH_URL = 'https://twitter.com/i/oauth2/authorize'
const TOKEN_URL = 'https://api.x.com/2/oauth2/token'
const REVOKE_URL = 'https://api.x.com/2/oauth2/revoke'
const SCOPES = ['bookmark.read', 'tweet.read', 'users.read', 'offline.access']

const TOKEN_KEYS = {
  access: 'X_ACCESS_TOKEN',
  refresh: 'X_REFRESH_TOKEN',
  expires: 'X_TOKEN_EXPIRES_AT',
  userId: 'X_USER_ID',
  username: 'X_USERNAME',
  name: 'X_DISPLAY_NAME',
} as const

export function getScopes(): string[] {
  return [...SCOPES]
}

export async function getClientCredentials(): Promise<{
  clientId: string | null
  clientSecret: string | null
}> {
  loadSecretsFileIntoEnv()
  const [idRow, secretRow] = await Promise.all([
    prisma.setting.findUnique({ where: { key: 'x_oauth_client_id' } }),
    prisma.setting.findUnique({ where: { key: 'x_oauth_client_secret' } }),
  ])
  return {
    clientId: process.env.X_OAUTH_CLIENT_ID || idRow?.value || null,
    clientSecret: process.env.X_OAUTH_CLIENT_SECRET || secretRow?.value || null,
  }
}

function b64url(buf: Buffer): string {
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

export async function saveOauthSession(data: {
  state: string
  verifier: string
  redirectUri: string
}): Promise<void> {
  const expires = new Date(Date.now() + 10 * 60 * 1000).toISOString()
  await prisma.setting.upsert({
    where: { key: 'x_oauth_session' },
    create: {
      key: 'x_oauth_session',
      value: JSON.stringify({ ...data, expires }),
    },
    update: {
      value: JSON.stringify({ ...data, expires }),
    },
  })
}

export async function consumeOauthSession(state: string): Promise<{
  verifier: string
  redirectUri: string
} | null> {
  const row = await prisma.setting.findUnique({ where: { key: 'x_oauth_session' } })
  if (!row) return null
  try {
    const data = JSON.parse(row.value) as {
      state: string
      verifier: string
      redirectUri: string
      expires: string
    }
    await prisma.setting.delete({ where: { key: 'x_oauth_session' } }).catch(() => {})
    if (data.state !== state) return null
    if (new Date(data.expires).getTime() < Date.now()) return null
    return { verifier: data.verifier, redirectUri: data.redirectUri }
  } catch {
    return null
  }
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

export async function exchangeCode(params: {
  code: string
  redirectUri: string
  verifier: string
}): Promise<{
  access_token: string
  refresh_token?: string
  expires_in?: number
  scope?: string
}> {
  const { clientId, clientSecret } = await getClientCredentials()
  if (!clientId) throw new Error('X OAuth Client ID no configurado')

  const body = new URLSearchParams({
    grant_type: 'authorization_code',
    code: params.code,
    redirect_uri: params.redirectUri,
    code_verifier: params.verifier,
    client_id: clientId,
  })

  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      ...basicAuthHeader(clientId, clientSecret),
    },
    body,
  })
  if (!res.ok) {
    const t = await res.text().catch(() => '')
    throw new Error(`Token exchange falló (${res.status}): ${t.slice(0, 200)}`)
  }
  return res.json() as Promise<{
    access_token: string
    refresh_token?: string
    expires_in?: number
    scope?: string
  }>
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

  const res = await fetch(TOKEN_URL, {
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

/** Persist tokens in secrets.env — never log values. */
export function storeTokens(tokens: {
  access_token: string
  refresh_token?: string
  expires_in?: number
  userId?: string
  username?: string
  name?: string
}): void {
  const expiresAt = tokens.expires_in
    ? String(Date.now() + tokens.expires_in * 1000)
    : undefined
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
  return {
    accessToken: get(TOKEN_KEYS.access),
    refreshToken: get(TOKEN_KEYS.refresh),
    expiresAt: exp ? Number(exp) : null,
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
      storeTokens({
        access_token: refreshed.access_token,
        refresh_token: refreshed.refresh_token ?? t.refreshToken,
        expires_in: refreshed.expires_in,
        userId: t.userId ?? undefined,
        username: t.username ?? undefined,
        name: t.name ?? undefined,
      })
      return refreshed.access_token
    } catch {
      return null
    }
  }
  return t.accessToken
}

export async function fetchMe(accessToken: string): Promise<{
  id: string
  name: string
  username: string
}> {
  const res = await fetch('https://api.x.com/2/users/me?user.fields=name,username', {
    headers: { Authorization: `Bearer ${accessToken}` },
  })
  if (!res.ok) throw new Error(`users/me falló (${res.status})`)
  const data = (await res.json()) as { data: { id: string; name: string; username: string } }
  return data.data
}

export async function disconnectX(): Promise<void> {
  const t = readStoredTokens()
  const { clientId, clientSecret } = await getClientCredentials()
  if (t.accessToken && clientId) {
    try {
      const body = new URLSearchParams({
        token: t.accessToken,
        token_type_hint: 'access_token',
        client_id: clientId,
      })
      await fetch(REVOKE_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          ...basicAuthHeader(clientId, clientSecret),
        },
        body,
      })
    } catch {
      /* best effort */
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

/** For unit tests: pure refresh logic without network. */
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
