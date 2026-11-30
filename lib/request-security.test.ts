import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  isUnsafeMethod,
  secretMatches,
  validateBrowserIntent,
} from './request-security'

describe('request security boundary', () => {
  it('treats every mutating HTTP method as unsafe', () => {
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) assert.equal(isUnsafeMethod(method), true)
    for (const method of ['GET', 'HEAD', 'OPTIONS']) assert.equal(isUnsafeMethod(method), false)
  })

  it('rejects cross-site writes even when Host/effective origin looks local', () => {
    assert.deepEqual(validateBrowserIntent({
      method: 'POST',
      requestOrigin: 'https://attacker.example',
      effectiveOrigin: 'http://localhost:3456',
      secFetchSite: 'cross-site',
    }), { allowed: false, reason: 'cross_site' })
  })

  it('allows same-origin writes and explicitly configured trusted origins', () => {
    assert.equal(validateBrowserIntent({
      method: 'DELETE',
      requestOrigin: 'http://127.0.0.1:3456',
      effectiveOrigin: 'http://127.0.0.1:3456',
      secFetchSite: 'same-origin',
    }).allowed, true)
    assert.equal(validateBrowserIntent({
      method: 'POST',
      requestOrigin: 'https://midor.example',
      effectiveOrigin: 'http://app:3000',
      secFetchSite: 'same-site',
      allowedOrigins: 'not-a-url, https://midor.example/path',
    }).allowed, true)
  })

  it('allows authenticated non-browser clients without Origin but rejects malformed origins', () => {
    assert.equal(validateBrowserIntent({
      method: 'PATCH', requestOrigin: null, effectiveOrigin: 'https://midor.example', secFetchSite: null,
    }).allowed, true)
    assert.equal(validateBrowserIntent({
      method: 'PATCH', requestOrigin: 'null', effectiveOrigin: 'https://midor.example', secFetchSite: 'same-origin',
    }).allowed, false)
  })

  it('compares session secrets exactly', () => {
    assert.equal(secretMatches('a'.repeat(64), 'a'.repeat(64)), true)
    assert.equal(secretMatches('a'.repeat(64), 'b'.repeat(64)), false)
    assert.equal(secretMatches('short', 'longer'), false)
    assert.equal(secretMatches(null, 'secret'), false)
  })
})
