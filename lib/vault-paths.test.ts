import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { resolveAllowedVaultPath } from './vault-paths'

describe('resolveAllowedVaultPath', () => {
  it('rejects a path outside the Midor vault tree', () => {
    const result = resolveAllowedVaultPath('/tmp')
    assert.equal(result.ok, false)
  })
})
