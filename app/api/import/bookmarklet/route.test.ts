import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { OPTIONS, POST } from './route'

describe('retired X bookmarklet boundary', () => {
  it('fails closed for writes and preflight without granting cross-origin access', async () => {
    for (const handler of [POST, OPTIONS]) {
      const response = await handler()
      const body = await response.json() as Record<string, unknown>
      assert.equal(response.status, 410)
      assert.equal(response.headers.get('access-control-allow-origin'), null)
      assert.equal(response.headers.get('cache-control'), 'no-store')
      assert.equal(body.code, 'bookmarklet_retired')
    }
  })
})
