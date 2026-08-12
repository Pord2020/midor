import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  addOauthSession,
  generatePkce,
  generateState,
  isAllowedRedirectUri,
  mergeRefreshedTokens,
  parseOauthSessions,
  parseRetryAfterMs,
  serializeOauthSessions,
  takeOauthSession,
  verifyPkce,
} from './oauth-pure'

describe('X OAuth pure contracts', () => {
  it('PKCE S256 challenge matches verifier', () => {
    const { verifier, challenge } = generatePkce()
    assert.equal(verifyPkce(verifier, challenge), true)
    assert.equal(verifyPkce(verifier + 'x', challenge), false)
    const wrongChallenge =
      challenge.slice(0, -1) + (challenge.endsWith('A') ? 'B' : 'A')
    assert.equal(verifyPkce(verifier, wrongChallenge), false)
  })

  it('state is high entropy url-safe', () => {
    const a = generateState()
    const b = generateState()
    assert.notEqual(a, b)
    assert.match(a, /^[A-Za-z0-9_-]+$/)
    assert.ok(a.length >= 16)
  })

  it('wrong state does not consume legitimate session', () => {
    const now = Date.now()
    let map = new Map()
    map = addOauthSession(map, {
      state: 'good',
      verifier: 'v1',
      redirectUri: 'http://127.0.0.1:3456/cb',
      expires: new Date(now + 600_000).toISOString(),
    })
    const miss = takeOauthSession(map, 'evil', now)
    assert.equal(miss, null)
    // original still present
    const hit = takeOauthSession(map, 'good', now)
    assert.ok(hit)
    assert.equal(hit!.session.verifier, 'v1')
    assert.equal(hit!.next.has('good'), false)
  })

  it('supports parallel sessions keyed by state', () => {
    const now = Date.now()
    let map = new Map()
    map = addOauthSession(map, {
      state: 's1',
      verifier: 'v1',
      redirectUri: 'http://127.0.0.1/a',
      expires: new Date(now + 600_000).toISOString(),
    })
    map = addOauthSession(map, {
      state: 's2',
      verifier: 'v2',
      redirectUri: 'http://127.0.0.1/b',
      expires: new Date(now + 600_000).toISOString(),
    })
    const r1 = takeOauthSession(map, 's1', now)
    assert.equal(r1!.session.verifier, 'v1')
    assert.equal(r1!.next.has('s2'), true)
    const r2 = takeOauthSession(r1!.next, 's2', now)
    assert.equal(r2!.session.verifier, 'v2')
  })

  it('expired session is not returned and is pruned', () => {
    const now = Date.now()
    const map = addOauthSession(new Map(), {
      state: 'old',
      verifier: 'v',
      redirectUri: 'http://127.0.0.1/x',
      expires: new Date(now - 1000).toISOString(),
    })
    const r = takeOauthSession(map, 'old', now)
    assert.equal(r, null)
  })

  it('round-trips multi-session JSON including legacy single-session shape', () => {
    const legacy = JSON.stringify({
      state: 'L',
      verifier: 'lv',
      redirectUri: 'http://127.0.0.1/c',
      expires: new Date(Date.now() + 60_000).toISOString(),
    })
    const map = parseOauthSessions(legacy)
    assert.equal(map.get('L')?.verifier, 'lv')
    const again = parseOauthSessions(serializeOauthSessions(map))
    assert.equal(again.size, 1)
  })

  it('redirect URI allowlist is exact', () => {
    const allow = ['http://127.0.0.1:3456/api/import/x-oauth/callback']
    assert.equal(isAllowedRedirectUri(allow[0]!, allow), true)
    assert.equal(isAllowedRedirectUri(allow[0]! + '/extra', allow), false)
    assert.equal(isAllowedRedirectUri('http://evil.example/cb', allow), false)
    assert.equal(isAllowedRedirectUri('http://127.0.0.1:3456/api/import/x-oauth/callback#x', allow), false)
  })

  it('mergeRefreshedTokens never drops refresh when omitted', () => {
    const m = mergeRefreshedTokens(
      { accessToken: 'old', refreshToken: 'r1', userId: 'u' },
      { access_token: 'new', expires_in: 7200 },
    )
    assert.equal(m.access_token, 'new')
    assert.equal(m.refresh_token, 'r1')
    assert.equal(m.userId, 'u')
  })

  it('parseRetryAfterMs bounds invalid values', () => {
    assert.equal(parseRetryAfterMs('2'), 2000)
    assert.equal(parseRetryAfterMs('not-a-number'), 60_000)
    assert.equal(parseRetryAfterMs('999999'), 300_000)
    assert.equal(parseRetryAfterMs(null, 10_000), 10_000)
  })

  it('parses malformed and mixed session stores without accepting incomplete records', () => {
    assert.equal(parseOauthSessions('{broken').size, 0)
    assert.equal(parseOauthSessions(null).size, 0)
    const parsed = parseOauthSessions(
      JSON.stringify({
        sessions: [
          {
            state: 'valid',
            verifier: 'v',
            redirectUri: 'http://127.0.0.1/callback',
            expires: new Date(Date.now() + 60_000).toISOString(),
          },
          { state: 'missing-fields' },
        ],
      }),
    )
    assert.deepEqual([...parsed.keys()], ['valid'])
  })

  it('bounds parallel sessions by dropping the earliest expiry', () => {
    const base = Date.now()
    let sessions = new Map()
    for (let index = 0; index < 4; index++) {
      sessions = addOauthSession(
        sessions,
        {
          state: `s${index}`,
          verifier: `v${index}`,
          redirectUri: 'http://127.0.0.1/callback',
          expires: new Date(base + index * 1_000).toISOString(),
        },
        2,
      )
    }
    assert.deepEqual([...sessions.keys()], ['s2', 's3'])
  })

  it('rejects empty and syntactically invalid redirect URIs', () => {
    const allow = ['http://127.0.0.1:3456/api/import/x-oauth/callback']
    assert.equal(isAllowedRedirectUri('', allow), false)
    assert.equal(isAllowedRedirectUri(allow[0]!, []), false)
    assert.equal(isAllowedRedirectUri('not a URL', allow), false)
  })

  it('handles empty PKCE inputs and HTTP-date Retry-After values', () => {
    assert.equal(verifyPkce('', ''), false)
    const future = new Date(Date.now() + 120_000).toUTCString()
    const parsed = parseRetryAfterMs(future, 1_000, 300_000)
    assert.ok(parsed > 100_000 && parsed <= 120_000)
    assert.equal(parseRetryAfterMs(new Date(0).toUTCString(), 1_234), 1_234)
    assert.equal(parseRetryAfterMs('-1', 987), 987)
  })
})
