/**
 * Mutación sobre lib/x/oauth-pure.ts (sin Prisma/FS).
 * Casos precisos: base64url real, verifier vacío, parse inválido,
 * sesiones incompletas, expiración frontera, orden/pruning, allowlist exacta,
 * Retry-After con reloj determinista.
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import {
  addOauthSession,
  b64url,
  generatePkce,
  generateState,
  isAllowedRedirectUri,
  mergeRefreshedTokens,
  parseOauthSessions,
  parseRetryAfterMs,
  serializeOauthSessions,
  takeOauthSession,
  verifyPkce,
  type OauthSessionRecord,
} from '../../lib/x/oauth-pure'

function session(
  partial: Partial<OauthSessionRecord> & Pick<OauthSessionRecord, 'state'>,
): OauthSessionRecord {
  return {
    state: partial.state,
    verifier: partial.verifier ?? 'v',
    redirectUri: partial.redirectUri ?? 'http://127.0.0.1/cb',
    expires: partial.expires ?? new Date(Date.now() + 60_000).toISOString(),
  }
}

describe('mutation: oauth-pure', () => {
  it('b64url is url-safe without padding (+/ = stripped)', () => {
    // classic base64 of these bytes contains + / and padding
    const buf = Buffer.from([0xfb, 0xff, 0xef, 0x00, 0x00])
    const classic = buf.toString('base64')
    assert.ok(classic.includes('+') || classic.includes('/') || classic.includes('='))
    const s = b64url(buf)
    assert.equal(s.includes('+'), false)
    assert.equal(s.includes('/'), false)
    assert.equal(s.includes('='), false)
    assert.equal(s.includes('-') || s.includes('_') || /^[A-Za-z0-9]+$/.test(s), true)
    // empty buffer
    assert.equal(b64url(Buffer.alloc(0)), '')
    // known vector: sha256 of "hello" base64url
    const dig = crypto.createHash('sha256').update('hello').digest()
    const expected = dig
      .toString('base64')
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '')
    assert.equal(b64url(dig), expected)
  })

  it('PKCE challenge verifies and rejects empty/wrong', () => {
    const { verifier, challenge } = generatePkce()
    assert.equal(verifyPkce(verifier, challenge), true)
    assert.equal(verifyPkce(verifier, 'nope'), false)
    assert.equal(verifyPkce('', challenge), false)
    assert.equal(verifyPkce(verifier, ''), false)
    assert.equal(verifyPkce('', ''), false)
    // Empty verifier must reject even if challenge matches sha256('')
    const emptyChallenge = b64url(crypto.createHash('sha256').update('').digest())
    assert.equal(verifyPkce('', emptyChallenge), false)
    assert.equal(verifyPkce('v', ''), false)
    // falsy-ish whitespace still truthy string — must fail match
    assert.equal(verifyPkce(' ', challenge), false)
    assert.notEqual(generateState(), generateState())
    assert.match(generateState(), /^[A-Za-z0-9_-]+$/)
  })

  it('verifyPkce recomputes S256 exactly', () => {
    const verifier = b64url(Buffer.from('fixed-verifier-material-0123456789'))
    const challenge = b64url(crypto.createHash('sha256').update(verifier).digest())
    assert.equal(verifyPkce(verifier, challenge), true)
    // single char flip
    const flipped =
      challenge.slice(0, -1) + (challenge.endsWith('A') ? 'B' : 'A')
    assert.equal(verifyPkce(verifier, flipped), false)
  })

  it('parseOauthSessions supports legacy single, array and sessions map', () => {
    assert.equal(parseOauthSessions(null).size, 0)
    assert.equal(parseOauthSessions(undefined).size, 0)
    assert.equal(parseOauthSessions('').size, 0)
    assert.equal(parseOauthSessions('not-json').size, 0)
    assert.equal(parseOauthSessions('[]').size, 0)
    assert.equal(parseOauthSessions('{}').size, 0)
    assert.equal(parseOauthSessions(JSON.stringify({ sessions: null })).size, 0)
    assert.equal(parseOauthSessions(JSON.stringify({ sessions: 'x' })).size, 0)
    assert.equal(parseOauthSessions(JSON.stringify({ foo: 1 })).size, 0)

    const one = session({ state: 'a' })
    assert.equal(parseOauthSessions(JSON.stringify(one)).get('a')?.verifier, 'v')
    const arr = parseOauthSessions(
      JSON.stringify([session({ state: 'b' }), session({ state: 'c' })]),
    )
    assert.equal(arr.size, 2)
    const wrapped = parseOauthSessions(
      JSON.stringify({ sessions: [session({ state: 'd' })] }),
    )
    assert.equal(wrapped.has('d'), true)
  })

  it('parseOauthSessions drops incomplete sessions', () => {
    const raw = JSON.stringify({
      sessions: [
        { state: 'ok', verifier: 'v', redirectUri: 'http://x', expires: '2099-01-01T00:00:00.000Z' },
        { state: 'no-v', redirectUri: 'http://x', expires: '2099-01-01T00:00:00.000Z' },
        { state: 'no-uri', verifier: 'v', expires: '2099-01-01T00:00:00.000Z' },
        { state: 'no-exp', verifier: 'v', redirectUri: 'http://x' },
        { verifier: 'v', redirectUri: 'http://x', expires: '2099-01-01T00:00:00.000Z' },
        null,
        'bad',
      ],
    })
    const map = parseOauthSessions(raw)
    assert.equal(map.size, 1)
    assert.equal(map.has('ok'), true)
  })

  it('takeOauthSession wrong state does not consume legitimate session', () => {
    let map = new Map<string, OauthSessionRecord>()
    map = addOauthSession(map, session({ state: 'legit', verifier: 'keep-me' }))
    const miss = takeOauthSession(map, 'wrong-state')
    assert.equal(miss, null)
    // original map untouched; re-take with correct state works
    const hit = takeOauthSession(map, 'legit')
    assert.ok(hit)
    assert.equal(hit!.session.verifier, 'keep-me')
    assert.equal(hit!.next.has('legit'), false)
  })

  it('takeOauthSession prunes expired and returns null for expired match', () => {
    const now = 1_700_000_000_000
    const expired = session({
      state: 'old',
      expires: new Date(now - 1000).toISOString(),
    })
    const fresh = session({
      state: 'new',
      expires: new Date(now + 60_000).toISOString(),
    })
    const map = new Map([
      ['old', expired],
      ['new', fresh],
    ])
    const miss = takeOauthSession(map, 'old', now)
    assert.equal(miss, null)
    const hit = takeOauthSession(map, 'new', now)
    assert.ok(hit)
    assert.equal(hit!.next.has('old'), false)
    assert.equal(hit!.next.has('new'), false)
  })

  it('takeOauthSession boundary: expires == nowMs is still valid (>=)', () => {
    const now = 1_700_000_100_000
    const edge = session({
      state: 'edge',
      expires: new Date(now).toISOString(),
    })
    const map = new Map([['edge', edge]])
    const hit = takeOauthSession(map, 'edge', now)
    assert.ok(hit)
    assert.equal(hit!.session.state, 'edge')
    // one ms later → expired
    const miss = takeOauthSession(new Map([['edge', edge]]), 'edge', now + 1)
    assert.equal(miss, null)
  })

  it('serialize round-trip preserves sessions', () => {
    const map = addOauthSession(new Map(), session({ state: 's1' }))
    const raw = serializeOauthSessions(map)
    assert.match(raw, /"sessions"/)
    const back = parseOauthSessions(raw)
    assert.equal(back.has('s1'), true)
  })

  it('addOauthSession bounds maxSessions by earliest expiry (order/pruning)', () => {
    let map = new Map<string, OauthSessionRecord>()
    const base = 1_700_000_000_000
    for (let i = 0; i < 10; i++) {
      map = addOauthSession(
        map,
        session({
          state: `s${i}`,
          expires: new Date(base + i * 1000).toISOString(),
        }),
        3,
      )
    }
    assert.equal(map.size, 3)
    // oldest (s0..s6) dropped; keep highest expires: s7,s8,s9
    assert.equal(map.has('s0'), false)
    assert.equal(map.has('s9'), true)
    assert.equal(map.has('s8'), true)
    assert.equal(map.has('s7'), true)
  })

  it('addOauthSession maxSessions=1 keeps only newest by expires', () => {
    let map = new Map<string, OauthSessionRecord>()
    map = addOauthSession(
      map,
      session({ state: 'a', expires: new Date(1000).toISOString() }),
      1,
    )
    map = addOauthSession(
      map,
      session({ state: 'b', expires: new Date(2000).toISOString() }),
      1,
    )
    assert.equal(map.size, 1)
    assert.equal(map.has('b'), true)
  })

  it('addOauthSession overwrites same state without growing', () => {
    let map = new Map<string, OauthSessionRecord>()
    map = addOauthSession(map, session({ state: 'x', verifier: 'v1' }), 8)
    map = addOauthSession(map, session({ state: 'x', verifier: 'v2' }), 8)
    assert.equal(map.size, 1)
    assert.equal(map.get('x')?.verifier, 'v2')
  })

  it('isAllowedRedirectUri exact match only, rejects hash and prefix', () => {
    const allow = ['http://127.0.0.1:3456/cb']
    assert.equal(isAllowedRedirectUri('http://127.0.0.1:3456/cb', allow), true)
    assert.equal(isAllowedRedirectUri('http://127.0.0.1:3456/cb/extra', allow), false)
    assert.equal(isAllowedRedirectUri('http://127.0.0.1:3456/cb#x', allow), false)
    assert.equal(isAllowedRedirectUri('http://127.0.0.1:3456/cb?x=1', allow), false)
    assert.equal(isAllowedRedirectUri('', allow), false)
    assert.equal(isAllowedRedirectUri('http://x', []), false)
    // empty uri with empty allowlist still false (both arms of ||)
    assert.equal(isAllowedRedirectUri('', []), false)
    assert.equal(isAllowedRedirectUri('http://only', []), false)
    assert.equal(isAllowedRedirectUri('', ['http://x']), false)
    assert.equal(isAllowedRedirectUri('not a url', allow), false)
    assert.equal(isAllowedRedirectUri('http://127.0.0.1:3456/CB', allow), false)
    // some() not every(): multi-allowlist with single match
    assert.equal(
      isAllowedRedirectUri('http://127.0.0.1:3456/cb', [
        'http://other/cb',
        'http://127.0.0.1:3456/cb',
      ]),
      true,
    )
    assert.equal(
      isAllowedRedirectUri('http://127.0.0.1:3456/cb', ['http://a', 'http://b']),
      false,
    )
    // allowlist entry must equal uri exactly — not URL-normalized variants
    assert.equal(
      isAllowedRedirectUri('http://127.0.0.1:3456/cb/', ['http://127.0.0.1:3456/cb']),
      false,
    )
  })

  it('mergeRefreshedTokens keeps previous refresh when next omits it', () => {
    const m = mergeRefreshedTokens(
      { accessToken: 'a', refreshToken: 'r-old', userId: 'u' },
      { access_token: 'a2', expires_in: 10 },
    )
    assert.equal(m.refresh_token, 'r-old')
    assert.equal(m.access_token, 'a2')
    assert.equal(m.userId, 'u')
    assert.equal(m.expires_in, 10)
    const m2 = mergeRefreshedTokens(
      { accessToken: 'a', refreshToken: 'r-old' },
      { access_token: 'a3', refresh_token: 'r-new' },
    )
    assert.equal(m2.refresh_token, 'r-new')
    assert.equal(m2.userId, undefined)
  })

  it('parseRetryAfterMs handles seconds, date, invalid and caps with deterministic clock', () => {
    assert.equal(parseRetryAfterMs(null, 1000, 5000), 1000)
    // empty string is falsy → fallback
    assert.equal(parseRetryAfterMs('', 1000, 5000), 1000)
    assert.equal(parseRetryAfterMs('2', 1000, 5000), 2000)
    assert.equal(parseRetryAfterMs('0', 1000, 5000), 0)
    assert.equal(parseRetryAfterMs('9999', 1000, 5000), 5000)
    assert.equal(parseRetryAfterMs('-1', 1500, 5000), 1500) // Number('-1') finite but <0 → date path fails → fallback
    assert.equal(parseRetryAfterMs('nope', 1500, 5000), 1500)
    assert.equal(parseRetryAfterMs('NaN', 1500, 5000), 1500)

    // HTTP-date in the future relative to fixed now
    const now = Date.now()
    const future = new Date(now + 2500).toUTCString()
    const ms = parseRetryAfterMs(future, 1000, 10_000)
    assert.ok(ms > 0 && ms <= 10_000)
    // past date → fallback
    const past = new Date(now - 10_000).toUTCString()
    assert.equal(parseRetryAfterMs(past, 1200, 5000), 1200)
    // date far future capped
    const far = new Date(now + 999_999_000).toUTCString()
    assert.equal(parseRetryAfterMs(far, 1000, 3000), 3000)
    // delta <= 0 → fallback (kills delta >= 0 mutant for exact-now edge)
    const justPast = new Date(Date.now() - 1).toUTCString()
    assert.equal(parseRetryAfterMs(justPast, 1800, 5000), 1800)
    // default fallback and max
    assert.equal(parseRetryAfterMs(null), 60_000)
    assert.equal(parseRetryAfterMs('999999'), 300_000)
  })

  it('addOauthSession pruning is finite and drops oldest', () => {
    let map = new Map()
    const base = Date.now()
    for (let i = 0; i < 5; i++) {
      map = addOauthSession(
        map,
        {
          state: `k${i}`,
          verifier: 'v',
          redirectUri: 'http://x',
          expires: new Date(base + i * 1000).toISOString(),
        },
        2,
      )
    }
    assert.equal(map.size, 2)
    assert.equal(map.has('k0'), false)
    assert.equal(map.has('k4'), true)
  })
})
