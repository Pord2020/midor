/**
 * OAuth I/O surface (lib/x/oauth.ts) — secrets + Prisma sintéticos, fetch mock.
 */
import { describe, it, before, after, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'midor-oauth-io-'))
const dbPath = path.join(tmpRoot, 'test.db')
const appData = path.join(tmpRoot, 'appdata')
fs.mkdirSync(appData, { recursive: true })

process.env.DATABASE_URL = `file:${dbPath}`
process.env.MIDOR_APP_DATA = appData
process.env.MIDOR_VAULT_PATH = path.join(tmpRoot, 'vault')
fs.mkdirSync(process.env.MIDOR_VAULT_PATH, { recursive: true })
delete process.env.X_ACCESS_TOKEN
delete process.env.X_REFRESH_TOKEN
delete process.env.X_TOKEN_EXPIRES_AT
delete process.env.X_OAUTH_CLIENT_ID
delete process.env.X_OAUTH_CLIENT_SECRET

const repoRoot = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..')
{
  const Database = require('better-sqlite3') as typeof import('better-sqlite3')
  const sql = fs.readFileSync(path.join(repoRoot, 'prisma/schema.full.sql'), 'utf8')
  const raw = new Database(dbPath)
  raw.exec(sql)
  raw.close()
}

type PrismaLike = import('@/app/generated/prisma/client').PrismaClient
let prisma: PrismaLike
let oauth: typeof import('./oauth')

describe('oauth.ts integration', () => {
  before(async () => {
    const dbMod = await import('@/lib/db')
    prisma = dbMod.default as PrismaLike
    oauth = await import('./oauth')
  })

  after(() => {
    try {
      fs.rmSync(tmpRoot, { recursive: true, force: true })
    } catch {
      /* */
    }
  })

  beforeEach(async () => {
    await prisma.setting.deleteMany()
    oauth.clearTokens()
    delete process.env.X_OAUTH_CLIENT_ID
    delete process.env.X_OAUTH_CLIENT_SECRET
    delete process.env.X_ACCESS_TOKEN
    delete process.env.X_REFRESH_TOKEN
    delete process.env.X_TOKEN_EXPIRES_AT
    delete process.env.X_USER_ID
    delete process.env.X_USERNAME
    delete process.env.X_DISPLAY_NAME
    delete process.env.MIDOR_X_DAILY_REQUEST_LIMIT
    delete process.env.MIDOR_X_DAILY_SECURITY_REQUEST_LIMIT
    // wipe secrets file so username/userId do not leak across tests
    try {
      const secrets = path.join(appData, 'secrets.env')
      if (fs.existsSync(secrets)) fs.unlinkSync(secrets)
    } catch {
      /* */
    }
  })

  it('getScopes returns bookmark scopes', () => {
    const s = oauth.getScopes()
    assert.ok(s.includes('bookmark.read'))
    assert.ok(s.includes('offline.access'))
  })

  it('generatePkce and generateState are non-empty', () => {
    const p = oauth.generatePkce()
    assert.ok(p.verifier.length > 10)
    assert.ok(p.challenge.length > 10)
    assert.ok(oauth.generateState().length >= 16)
  })

  it('buildAuthorizeUrl includes PKCE params', () => {
    const url = oauth.buildAuthorizeUrl({
      clientId: 'cid',
      redirectUri: 'http://127.0.0.1:3456/cb',
      state: 'st',
      challenge: 'ch',
    })
    assert.match(url, /code_challenge=ch/)
    assert.match(url, /code_challenge_method=S256/)
    assert.match(url, /client_id=cid/)
  })

  it('save and consume oauth session (correct and wrong state)', async () => {
    await oauth.saveOauthSession({
      state: 'good',
      verifier: 'v1',
      redirectUri: 'http://127.0.0.1/cb',
    })
    await oauth.saveOauthSession({
      state: 'other',
      verifier: 'v2',
      redirectUri: 'http://127.0.0.1/cb2',
    })
    const miss = await oauth.consumeOauthSession('wrong')
    assert.equal(miss, null)
    const hit = await oauth.consumeOauthSession('good')
    assert.ok(hit)
    assert.equal(hit!.verifier, 'v1')
    // other still available
    const other = await oauth.consumeOauthSession('other')
    assert.equal(other!.verifier, 'v2')
  })

  it('preserves concurrent OAuth starts without clobbering states', async () => {
    await Promise.all(
      Array.from({ length: 8 }, (_, index) =>
        oauth.saveOauthSession({
          state: `state-${index}`,
          verifier: `verifier-${index}`,
          redirectUri: 'http://127.0.0.1:3456/api/import/x-oauth/callback',
        }),
      ),
    )
    const consumed = await Promise.all(
      Array.from({ length: 8 }, (_, index) => oauth.consumeOauthSession(`state-${index}`)),
    )
    assert.deepEqual(
      consumed.map((session) => session?.verifier),
      Array.from({ length: 8 }, (_, index) => `verifier-${index}`),
    )
  })

  it('storeTokens / readStoredTokens / clearTokens round-trip', () => {
    oauth.storeTokens({
      access_token: 'at-1',
      refresh_token: 'rt-1',
      expires_in: 3600,
      userId: 'u1',
      username: 'alice',
      name: 'Alice',
    })
    const t = oauth.readStoredTokens()
    assert.equal(t.accessToken, 'at-1')
    assert.equal(t.refreshToken, 'rt-1')
    assert.equal(t.userId, 'u1')
    assert.equal(t.username, 'alice')
    assert.ok(t.expiresAt && t.expiresAt > Date.now())
    oauth.clearTokens()
    const cleared = oauth.readStoredTokens()
    assert.equal(cleared.accessToken, null)
    assert.equal(cleared.refreshToken, null)
  })

  it('getValidAccessToken returns null without tokens', async () => {
    assert.equal(await oauth.getValidAccessToken(), null)
  })

  it('getValidAccessToken returns fresh token without refresh', async () => {
    oauth.storeTokens({
      access_token: 'fresh',
      refresh_token: 'rt',
      expires_in: 7200,
      userId: 'u',
    })
    assert.equal(await oauth.getValidAccessToken(), 'fresh')
  })

  it('getClientCredentials from env and settings', async () => {
    process.env.X_OAUTH_CLIENT_ID = 'env-id'
    process.env.X_OAUTH_CLIENT_SECRET = 'env-secret'
    const c = await oauth.getClientCredentials()
    assert.equal(c.clientId, 'env-id')
    assert.equal(c.clientSecret, 'env-secret')
  })

  it('uses Prisma credentials only after copy-verify-delete migration', async () => {
    delete process.env.X_OAUTH_CLIENT_ID
    delete process.env.X_OAUTH_CLIENT_SECRET
    await prisma.setting.create({ data: { key: 'x_oauth_client_id', value: 'db-id' } })
    await prisma.setting.create({ data: { key: 'x_oauth_client_secret', value: 'db-sec' } })
    const before = await oauth.getClientCredentials()
    assert.equal(before.clientId, null)
    assert.equal(before.clientSecret, null)

    const { migrateLegacySettingsSecrets } = await import('@/lib/desktop-secrets')
    assert.equal(await migrateLegacySettingsSecrets(), 2)
    const c = await oauth.getClientCredentials()
    assert.equal(c.clientId, 'db-id')
    assert.equal(c.clientSecret, 'db-sec')
    assert.equal(await prisma.setting.findUnique({ where: { key: 'x_oauth_client_id' } }), null)
    assert.equal(await prisma.setting.findUnique({ where: { key: 'x_oauth_client_secret' } }), null)
  })

  it('exchangeCode and refreshAccessToken with mock fetch', async () => {
    process.env.X_OAUTH_CLIENT_ID = 'cid'
    process.env.X_OAUTH_CLIENT_SECRET = 'sec'
    const original = globalThis.fetch
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      const body = String(init?.body ?? '')
      if (url.includes('oauth2/token') && body.includes('authorization_code')) {
        return new Response(
          JSON.stringify({
            access_token: 'exchanged',
            refresh_token: 'rt-new',
            expires_in: 3600,
          }),
          { status: 200 },
        )
      }
      if (url.includes('oauth2/token') && body.includes('refresh_token')) {
        return new Response(
          JSON.stringify({ access_token: 'refreshed', expires_in: 3600 }),
          { status: 200 },
        )
      }
      return new Response('nope', { status: 400 })
    }) as typeof fetch

    try {
      const ex = await oauth.exchangeCode({
        code: 'c',
        redirectUri: 'http://127.0.0.1/cb',
        verifier: 'v',
      })
      assert.equal(ex.access_token, 'exchanged')

      const ref = await oauth.refreshAccessToken('rt-old')
      assert.equal(ref.access_token, 'refreshed')
      const usage = await prisma.setting.findFirst({ where: { key: { contains: ':x_api_requests' } } })
      assert.equal(Number(usage?.value), 2)
    } finally {
      globalThis.fetch = original
    }
  })

  it('exchangeCode fails without client id', async () => {
    await assert.rejects(
      () =>
        oauth.exchangeCode({
          code: 'c',
          redirectUri: 'http://x',
          verifier: 'v',
        }),
      /Client ID/i,
    )
  })

  it('fetchMe parses users/me', async () => {
    const original = globalThis.fetch
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ data: { id: '1', name: 'N', username: 'u' } }), {
        status: 200,
      })) as typeof fetch
    try {
      const me = await oauth.fetchMe('tok')
      assert.equal(me.username, 'u')
      const usage = await prisma.setting.findFirst({ where: { key: { contains: ':x_api_requests' } } })
      assert.equal(Number(usage?.value), 1)
    } finally {
      globalThis.fetch = original
    }
  })

  it('reserves the full callback budget before X can issue a token', async () => {
    process.env.X_OAUTH_CLIENT_ID = 'cid'
    process.env.MIDOR_X_DAILY_REQUEST_LIMIT = '1'
    let calls = 0
    const original = globalThis.fetch
    globalThis.fetch = (async () => {
      calls += 1
      return new Response('{}', { status: 200 })
    }) as typeof fetch
    try {
      await assert.rejects(
        () => oauth.completeOauthConnection({
          code: 'c',
          redirectUri: 'http://127.0.0.1:3456/api/import/x-oauth/callback',
          verifier: 'v',
        }),
        { name: 'UsageBudgetExceededError' },
      )
      assert.equal(calls, 0)
      assert.equal(oauth.readStoredTokens().accessToken, null)
    } finally {
      delete process.env.MIDOR_X_DAILY_REQUEST_LIMIT
      globalThis.fetch = original
    }
  })

  it('retains an issued token if identity lookup fails after atomic reservation', async () => {
    process.env.X_OAUTH_CLIENT_ID = 'cid'
    process.env.MIDOR_X_DAILY_REQUEST_LIMIT = '2'
    let calls = 0
    const original = globalThis.fetch
    globalThis.fetch = (async () => {
      calls += 1
      if (calls === 1) {
        return Response.json({ access_token: 'issued', refresh_token: 'refresh', expires_in: 3600 })
      }
      throw new Error('identity unavailable')
    }) as typeof fetch
    try {
      await assert.rejects(
        () => oauth.completeOauthConnection({
          code: 'c',
          redirectUri: 'http://127.0.0.1:3456/api/import/x-oauth/callback',
          verifier: 'v',
        }),
        /identity unavailable/,
      )
      assert.equal(calls, 2)
      assert.equal(oauth.readStoredTokens().accessToken, 'issued')
      const usage = await prisma.setting.findFirst({ where: { key: { contains: ':x_api_requests' } } })
      assert.equal(Number(usage?.value), 2)
    } finally {
      delete process.env.MIDOR_X_DAILY_REQUEST_LIMIT
      globalThis.fetch = original
    }
  })

  it('disconnectX clears tokens and sets status', async () => {
    process.env.X_OAUTH_CLIENT_ID = 'cid'
    oauth.storeTokens({
      access_token: 'at',
      refresh_token: 'rt',
      expires_in: 1000,
      userId: 'u',
      username: 'u',
    })
    const original = globalThis.fetch
    globalThis.fetch = (async () => new Response('ok', { status: 200 })) as typeof fetch
    try {
      await oauth.disconnectX()
    } finally {
      globalThis.fetch = original
    }
    const t = oauth.readStoredTokens()
    assert.equal(t.accessToken, null)
    const usage = await prisma.setting.findFirst({ where: { key: { contains: ':x_security_requests' } } })
    assert.equal(Number(usage?.value), 1)
    const st = await oauth.getConnectionStatus()
    assert.equal(st.status, 'disconnected')
  })

  it('getConnectionStatus connected vs disconnected', async () => {
    const disc = await oauth.getConnectionStatus()
    assert.equal(disc.status, 'disconnected')
    oauth.storeTokens({
      access_token: 'at',
      refresh_token: 'rt',
      expires_in: 9999,
      userId: 'u1',
      username: 'bob',
      name: 'Bob',
    })
    const conn = await oauth.getConnectionStatus()
    assert.equal(conn.status, 'connected')
    assert.equal(conn.username, 'bob')
  })

  it('getValidAccessToken refreshes expired token', async () => {
    process.env.X_OAUTH_CLIENT_ID = 'cid'
    // skew=60s ⇒ expires_in=1 is always within refresh window
    oauth.storeTokens({
      access_token: 'old',
      refresh_token: 'rt',
      expires_in: 1,
      userId: 'u',
    })

    const original = globalThis.fetch
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({ access_token: 'new-at', refresh_token: 'new-rt', expires_in: 3600 }),
        { status: 200 },
      )) as typeof fetch
    try {
      const tok = await oauth.getValidAccessToken()
      assert.equal(tok, 'new-at')
    } finally {
      globalThis.fetch = original
    }
  })

  it('getValidAccessToken returns null when refresh fails', async () => {
    process.env.X_OAUTH_CLIENT_ID = 'cid'
    oauth.storeTokens({
      access_token: 'old',
      refresh_token: 'rt',
      expires_in: 1,
      userId: 'u',
    })
    const original = globalThis.fetch
    globalThis.fetch = (async () => new Response('fail', { status: 400 })) as typeof fetch
    try {
      const tok = await oauth.getValidAccessToken()
      assert.equal(tok, null)
    } finally {
      globalThis.fetch = original
    }
  })

  it('does not return an expired access token when no refresh token exists', async () => {
    oauth.storeTokens({
      access_token: 'expired-no-refresh',
      expires_in: -60,
      userId: 'u',
    })
    assert.equal(await oauth.getValidAccessToken(), null)
    const status = await oauth.getConnectionStatus()
    assert.equal(status.status, 'error')
    assert.match(status.error ?? '', /reconecta/i)
  })

  it('rotates account identity metadata across disconnect and reconnect', () => {
    oauth.storeTokens({
      access_token: 'alice-at',
      refresh_token: 'alice-rt',
      expires_in: 3600,
      userId: 'alice-id',
      username: 'alice',
      name: 'Alice',
    })
    assert.equal(oauth.readStoredTokens().userId, 'alice-id')

    oauth.clearTokens()
    oauth.storeTokens({
      access_token: 'bob-at',
      refresh_token: 'bob-rt',
      expires_in: 3600,
      userId: 'bob-id',
      username: 'bob',
      name: 'Bob',
    })
    const current = oauth.readStoredTokens()
    assert.equal(current.userId, 'bob-id')
    assert.equal(current.username, 'bob')
  })

  it('exchangeCode and refresh fail on non-ok responses', async () => {
    process.env.X_OAUTH_CLIENT_ID = 'cid'
    process.env.X_OAUTH_CLIENT_SECRET = 'sec'
    const original = globalThis.fetch
    globalThis.fetch = (async () => new Response('nope', { status: 401 })) as typeof fetch
    try {
      await assert.rejects(
        () =>
          oauth.exchangeCode({
            code: 'c',
            redirectUri: 'http://127.0.0.1/cb',
            verifier: 'v',
          }),
        /Token exchange|falló/i,
      )
      await assert.rejects(() => oauth.refreshAccessToken('rt'), /Refresh|falló/i)
    } finally {
      globalThis.fetch = original
    }
  })

  it('fetchMe fails on non-ok', async () => {
    const original = globalThis.fetch
    globalThis.fetch = (async () => new Response('x', { status: 500 })) as typeof fetch
    try {
      await assert.rejects(() => oauth.fetchMe('t'), /users\/me|falló/i)
    } finally {
      globalThis.fetch = original
    }
  })

  it('getConnectionStatus error flag from setting', async () => {
    await prisma.setting.create({
      data: { key: 'x_connection_status', value: 'error' },
    })
    const st = await oauth.getConnectionStatus()
    assert.equal(st.status, 'error')
    assert.ok(st.error)
  })

  it('buildAuthorizeUrl without secret still works; basic auth optional', async () => {
    process.env.X_OAUTH_CLIENT_ID = 'only-id'
    delete process.env.X_OAUTH_CLIENT_SECRET
    const url = oauth.buildAuthorizeUrl({
      clientId: 'only-id',
      redirectUri: 'http://127.0.0.1/cb',
      state: 's',
      challenge: 'c',
    })
    assert.match(url, /only-id/)
  })

  it('consumeOauthSession handles absent, fully expired, and partially pruned stores', async () => {
    assert.equal(await oauth.consumeOauthSession('missing'), null)

    await prisma.setting.create({
      data: {
        key: 'x_oauth_session',
        value: JSON.stringify({
          sessions: [
            {
              state: 'expired',
              verifier: 'v',
              redirectUri: 'http://127.0.0.1/callback',
              expires: new Date(Date.now() - 1_000).toISOString(),
            },
          ],
        }),
      },
    })
    assert.equal(await oauth.consumeOauthSession('wrong'), null)
    assert.equal(await prisma.setting.findUnique({ where: { key: 'x_oauth_session' } }), null)

    await prisma.setting.create({
      data: {
        key: 'x_oauth_session',
        value: JSON.stringify({
          sessions: [
            {
              state: 'expired',
              verifier: 'old',
              redirectUri: 'http://127.0.0.1/old',
              expires: new Date(Date.now() - 1_000).toISOString(),
            },
            {
              state: 'valid',
              verifier: 'new',
              redirectUri: 'http://127.0.0.1/new',
              expires: new Date(Date.now() + 60_000).toISOString(),
            },
          ],
        }),
      },
    })
    assert.equal(await oauth.consumeOauthSession('wrong-again'), null)
    const remaining = await prisma.setting.findUnique({ where: { key: 'x_oauth_session' } })
    assert.match(remaining?.value ?? '', /valid/)
    assert.doesNotMatch(remaining?.value ?? '', /expired/)
  })

  it('stores an access-only token without stale optional metadata', () => {
    oauth.storeTokens({
      access_token: 'access-only',
      userId: 'first-user',
      username: 'first',
      name: 'First',
    })
    let stored = oauth.readStoredTokens()
    assert.equal(stored.expiresAt, null)
    assert.equal(stored.refreshToken, null)
    assert.equal(stored.username, 'first')

    oauth.storeTokens({ access_token: 'rotated' })
    stored = oauth.readStoredTokens()
    assert.equal(stored.accessToken, 'rotated')
    assert.equal(stored.userId, null)
    assert.equal(stored.username, null)
    assert.equal(stored.name, null)
  })

  it('refreshAccessToken rejects when Client ID is absent', async () => {
    await assert.rejects(() => oauth.refreshAccessToken('refresh'), /Client ID/i)
  })

  it('refreshes an expired token even when no user identity was stored', async () => {
    process.env.X_OAUTH_CLIENT_ID = 'client'
    oauth.storeTokens({
      access_token: 'old',
      refresh_token: 'refresh',
      expires_in: 1,
    })
    const original = globalThis.fetch
    globalThis.fetch = (async () =>
      Response.json({ access_token: 'new', expires_in: 3600 })) as typeof fetch
    try {
      assert.equal(await oauth.getValidAccessToken(), 'new')
      assert.equal(oauth.readStoredTokens().userId, null)
    } finally {
      globalThis.fetch = original
    }
  })

  it('preserves the token and reports an error when remote revocation fails', async () => {
    process.env.X_OAUTH_CLIENT_ID = 'client'
    oauth.storeTokens({ access_token: 'access', refresh_token: 'refresh', expires_in: 3600 })
    const original = globalThis.fetch
    globalThis.fetch = (async () => {
      throw new Error('network unavailable')
    }) as typeof fetch
    try {
      await assert.rejects(() => oauth.disconnectX(), /network unavailable/)
      assert.equal(oauth.readStoredTokens().accessToken, 'access')
      assert.equal((await oauth.getConnectionStatus()).status, 'error')
    } finally {
      globalThis.fetch = original
    }
  })

  it('reports lastSync consistently across disconnected, expired, and connected states', async () => {
    const timestamp = '2026-08-11T12:00:00.000Z'
    await prisma.setting.create({ data: { key: 'x_last_sync', value: timestamp } })
    assert.equal((await oauth.getConnectionStatus()).lastSync, timestamp)

    oauth.storeTokens({ access_token: 'expired', expires_in: -1, userId: 'u' })
    const expired = await oauth.getConnectionStatus()
    assert.equal(expired.status, 'error')
    assert.equal(expired.lastSync, timestamp)

    oauth.storeTokens({
      access_token: 'fresh',
      refresh_token: 'refresh',
      expires_in: 3600,
      userId: 'u',
    })
    const connected = await oauth.getConnectionStatus()
    assert.equal(connected.status, 'connected')
    assert.equal(connected.lastSync, timestamp)
  })

  it('exchanges a public-client code without an Authorization header', async () => {
    process.env.X_OAUTH_CLIENT_ID = 'public-client'
    const original = globalThis.fetch
    globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      assert.equal(new Headers(init?.headers).has('authorization'), false)
      return Response.json({ access_token: 'public-token' })
    }) as typeof fetch
    try {
      const result = await oauth.exchangeCode({
        code: 'code',
        redirectUri: 'http://127.0.0.1/callback',
        verifier: 'verifier',
      })
      assert.equal(result.access_token, 'public-token')
    } finally {
      globalThis.fetch = original
    }
  })
})
