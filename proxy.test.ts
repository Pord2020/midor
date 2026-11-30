import assert from 'node:assert/strict'
import { afterEach, describe, it } from 'node:test'
import { NextRequest } from 'next/server'
import { proxy } from './proxy'
import { generateState } from './lib/x/oauth-pure'

const originalEnv = { ...process.env }

afterEach(() => {
  for (const key of Object.keys(process.env)) {
    if (!(key in originalEnv)) delete process.env[key]
  }
  Object.assign(process.env, originalEnv)
})

function request(path: string, init: ConstructorParameters<typeof NextRequest>[1] = {}) {
  return new NextRequest(`http://localhost:3456${path}`, init)
}

describe('production request boundary', () => {
  it('does not treat a localhost Host header as authentication', () => {
    Object.assign(process.env, { NODE_ENV: 'production' })
    delete process.env.MIDOR_USERNAME
    delete process.env.MIDOR_PASSWORD
    delete process.env.MIDOR_DESKTOP_SESSION_TOKEN
    const response = proxy(request('/api/stats', { headers: { Host: 'localhost:3456' } }))
    assert.equal(response.status, 503)
  })

  it('accepts exact Basic credentials but still rejects cross-site writes', () => {
    Object.assign(process.env, { NODE_ENV: 'production' })
    process.env.MIDOR_USERNAME = 'owner'
    process.env.MIDOR_PASSWORD = 'correct horse battery staple'
    const auth = `Basic ${Buffer.from('owner:correct horse battery staple').toString('base64')}`

    assert.equal(proxy(request('/api/stats', { headers: { Authorization: auth } })).status, 200)
    assert.equal(proxy(request('/api/settings', {
      method: 'POST',
      headers: {
        Authorization: auth,
        Origin: 'https://attacker.example',
        'Sec-Fetch-Site': 'cross-site',
      },
    })).status, 403)
  })

  it('does not let anonymous requests consume the owner rate-limit bucket', () => {
    Object.assign(process.env, {
      NODE_ENV: 'production',
      MIDOR_USERNAME: 'owner',
      MIDOR_PASSWORD: 'correct horse battery staple',
    })
    const origin = 'http://localhost:3456'
    for (let index = 0; index < 8; index += 1) {
      const rejected = proxy(request('/api/settings/test', {
        method: 'POST',
        headers: { Origin: origin, Authorization: 'Basic invalid' },
      }))
      assert.equal(rejected.status, 401)
    }
    const auth = `Basic ${Buffer.from('owner:correct horse battery staple').toString('base64')}`
    assert.equal(proxy(request('/api/settings/test', {
      method: 'POST',
      headers: { Origin: origin, Authorization: auth },
    })).status, 200)
  })

  it('allows only a bounded, syntactically valid OAuth state without the desktop cookie', () => {
    Object.assign(process.env, { NODE_ENV: 'production' })
    delete process.env.MIDOR_USERNAME
    delete process.env.MIDOR_PASSWORD
    const state = generateState()
    assert.match(state, /^[A-Za-z0-9_-]{22}$/)
    assert.equal(proxy(request('/api/import/x-oauth/callback')).status, 503)
    assert.equal(proxy(request('/api/import/x-oauth/callback?state=short')).status, 503)
    assert.equal(proxy(request(`/api/import/x-oauth/callback?state=${state}`)).status, 200)
    assert.equal(proxy(request('/api/import/x-oauth/status')).status, 503)
  })

  it('rate-limits anonymous OAuth callback attempts before they reach SQLite', () => {
    Object.assign(process.env, { NODE_ENV: 'production', MIDOR_TRUST_PROXY: '1' })
    delete process.env.MIDOR_USERNAME
    delete process.env.MIDOR_PASSWORD
    const state = generateState()
    for (let index = 0; index < 5; index += 1) {
      assert.equal(proxy(request(`/api/import/x-oauth/callback?state=${state}`, {
        headers: { 'x-forwarded-for': '198.51.100.77' },
      })).status, 200)
    }
    assert.equal(proxy(request(`/api/import/x-oauth/callback?state=${state}`, {
      headers: { 'x-forwarded-for': '198.51.100.77' },
    })).status, 429)
  })

  it('does not let unrelated synthetic states exhaust a legitimate callback bucket', () => {
    Object.assign(process.env, { NODE_ENV: 'production', MIDOR_TRUST_PROXY: '1' })
    delete process.env.MIDOR_USERNAME
    delete process.env.MIDOR_PASSWORD
    const headers = { 'x-forwarded-for': '198.51.100.78' }
    for (let index = 0; index < 20; index += 1) {
      assert.equal(proxy(request(`/api/import/x-oauth/callback?state=${generateState()}`, { headers })).status, 200)
    }
    assert.equal(proxy(request(`/api/import/x-oauth/callback?state=${generateState()}`, { headers })).status, 200)
  })

  it('rate-limits authenticated preview and media proxy transport', () => {
    Object.assign(process.env, {
      NODE_ENV: 'production',
      MIDOR_USERNAME: 'owner',
      MIDOR_PASSWORD: 'correct horse battery staple',
      MIDOR_TRUST_PROXY: '1',
    })
    const auth = `Basic ${Buffer.from('owner:correct horse battery staple').toString('base64')}`
    const headers = { Authorization: auth, 'x-forwarded-for': '198.51.100.79' }
    for (let index = 0; index < 20; index += 1) {
      assert.equal(proxy(request('/api/link-preview?url=https://example.com', { headers })).status, 200)
    }
    assert.equal(proxy(request('/api/link-preview?url=https://example.com', { headers })).status, 429)
    for (let index = 0; index < 60; index += 1) {
      assert.equal(proxy(request('/api/media?url=https://pbs.twimg.com/a.jpg', { headers })).status, 200)
    }
    assert.equal(proxy(request('/api/media?url=https://pbs.twimg.com/a.jpg', { headers })).status, 429)
  })

  it('exchanges the exact desktop nonce for an HttpOnly strict cookie', () => {
    Object.assign(process.env, { NODE_ENV: 'production' })
    process.env.MIDOR_DESKTOP_SESSION_TOKEN = 'a'.repeat(64)
    const response = proxy(request(`/?midor_session=${'a'.repeat(64)}`))
    assert.equal(response.status, 307)
    assert.match(response.headers.get('set-cookie') ?? '', /midor_desktop_session=/)
    assert.match(response.headers.get('set-cookie') ?? '', /HttpOnly/i)
    assert.match(response.headers.get('set-cookie') ?? '', /SameSite=Strict/i)
    assert.equal(response.headers.get('location')?.includes('midor_session'), false)
    assert.equal(proxy(request(`/api/stats?midor_session=${'a'.repeat(64)}`)).status, 503)
  })
})
