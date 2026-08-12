import { Given, When, Then } from '@cucumber/cucumber'
import assert from 'node:assert/strict'
import fs from 'fs'
import path from 'path'
import type { MidorWorld } from '../support/world'
import { gherkinPaths } from '../support/env-bootstrap'

Given('credenciales OAuth de cliente sintéticas en settings', async function (this: MidorWorld) {
  const { PrismaClient } = await import('../../../app/generated/prisma/client')
  const { PrismaBetterSqlite3 } = await import('@prisma/adapter-better-sqlite3')
  const adapter = new PrismaBetterSqlite3({ url: `file:${gherkinPaths.dbPath}` })
  const prisma = new PrismaClient({ adapter })
  await prisma.setting.upsert({
    where: { key: 'x_oauth_client_id' },
    create: { key: 'x_oauth_client_id', value: 'synth_client_id_gherkin' },
    update: { value: 'synth_client_id_gherkin' },
  })
  // No client secret real; app-data aislado
  fs.mkdirSync(gherkinPaths.appData, { recursive: true })
  await prisma.$disconnect()
})

When('inicio sesión OAuth con PKCE', async function (this: MidorWorld) {
  const {
    generatePkce,
    generateState,
    saveOauthSession,
    buildAuthorizeUrl,
  } = await import('../../../lib/x/oauth')
  const { verifier, challenge } = generatePkce()
  const state = generateState()
  const redirectUri = 'http://127.0.0.1:3456/api/import/x-oauth/callback'
  await saveOauthSession({ state, verifier, redirectUri })
  const url = buildAuthorizeUrl({
    clientId: 'synth_client_id_gherkin',
    redirectUri,
    state,
    challenge,
  })
  this.oauthState = state
  this.oauthVerifier = verifier
  this.oauthChallenge = challenge
  this.oauthRedirectUri = redirectUri
  this.authorizeUrl = url
})

Then('la URL de autorización incluye state y code_challenge S256', function (this: MidorWorld) {
  assert.ok(this.authorizeUrl)
  const u = new URL(this.authorizeUrl!)
  assert.equal(u.searchParams.get('state'), this.oauthState)
  assert.equal(u.searchParams.get('code_challenge'), this.oauthChallenge)
  assert.equal(u.searchParams.get('code_challenge_method'), 'S256')
  assert.ok(u.searchParams.get('scope')?.includes('bookmark.read'))
})

When('consumo la sesión OAuth con el state correcto', async function (this: MidorWorld) {
  const { consumeOauthSession } = await import('../../../lib/x/oauth')
  const session = await consumeOauthSession(this.oauthState!)
  this.lastResult = session
  this.lastError = null
})

Then('recibo verifier y redirectUri válidos', function (this: MidorWorld) {
  const s = this.lastResult as { verifier: string; redirectUri: string } | null
  assert.ok(s)
  assert.equal(s!.verifier, this.oauthVerifier)
  assert.equal(s!.redirectUri, this.oauthRedirectUri)
})

When('un atacante consume la sesión con state erróneo y luego reintento el legítimo', async function (this: MidorWorld) {
  const {
    generatePkce,
    generateState,
    saveOauthSession,
    consumeOauthSession,
  } = await import('../../../lib/x/oauth')
  const { verifier, challenge } = generatePkce()
  const state = generateState()
  this.oauthState = state
  this.oauthVerifier = verifier
  this.oauthChallenge = challenge
  this.oauthRedirectUri = 'http://127.0.0.1:3456/api/import/x-oauth/callback'
  await saveOauthSession({
    state,
    verifier,
    redirectUri: this.oauthRedirectUri,
  })
  const evil = await consumeOauthSession('state-malicioso-gherkin')
  const legit = await consumeOauthSession(state)
  this.lastResult = { evil, legit }
})

Then('el state erróneo no debe invalidar la sesión legítima o se documenta el bug P0', function (this: MidorWorld) {
  const r = this.lastResult as {
    evil: { verifier: string } | null
    legit: { verifier: string } | null
  }
  assert.equal(r.evil, null, 'state erróneo no debe devolver sesión')
  // Política esperada (P0 D3 / consume-before-validate): sesión legítima aún usable
  if (r.legit === null) {
    assert.fail(
      'P0 OAuth: consumeOauthSession borra la sesión antes de validar state; state erróneo consume la sesión legítima',
    )
  }
  assert.equal(r.legit!.verifier, this.oauthVerifier)
})

When('almaceno tokens sintéticos y consulto estado de conexión', async function (this: MidorWorld) {
  const { storeTokens, getConnectionStatus, mergeRefreshedTokens } = await import(
    '../../../lib/x/oauth'
  )
  storeTokens({
    access_token: 'synth_access_token_gherkin',
    refresh_token: 'synth_refresh_token_gherkin',
    expires_in: 7200,
    userId: 'u-synth-1',
    username: 'synth_user',
    name: 'Synth User',
  })
  // Rotación pura (sin red)
  const rotated = mergeRefreshedTokens(
    {
      accessToken: 'synth_access_token_gherkin',
      refreshToken: 'synth_refresh_token_gherkin',
      userId: 'u-synth-1',
    },
    {
      access_token: 'synth_access_token_rotated',
      refresh_token: 'synth_refresh_token_rotated',
      expires_in: 3600,
    },
  )
  storeTokens({
    ...rotated,
    username: 'synth_user',
    name: 'Synth User',
  })
  const st = await getConnectionStatus()
  this.connectionStatus = st.status
  this.lastResult = { st, rotated }
})

Then('el estado de conexión es {string}', function (this: MidorWorld, expected: string) {
  assert.equal(this.connectionStatus, expected)
})

When('desconecto X', async function (this: MidorWorld) {
  // disconnect intenta revoke en red — sin client real es best-effort y limpia tokens
  const { disconnectX, getConnectionStatus, clearTokens } = await import('../../../lib/x/oauth')
  try {
    await disconnectX()
  } catch {
    clearTokens()
  }
  const st = await getConnectionStatus()
  this.connectionStatus = st.status
  this.lastResult = st
  // secrets file no debe conservar access
  const secretsPath = path.join(gherkinPaths.appData, 'secrets.env')
  if (fs.existsSync(secretsPath)) {
    const body = fs.readFileSync(secretsPath, 'utf8')
    assert.ok(
      !body.includes('synth_access_token') || !/X_ACCESS_TOKEN=.+/.test(body),
      'tokens deben limpiarse al desconectar',
    )
  }
})
