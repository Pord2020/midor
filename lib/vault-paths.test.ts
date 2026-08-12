import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { resolveAllowedVaultPath, vaultAbsolute } from './vault-paths'

describe('resolveAllowedVaultPath', () => {
  it('rejects a path outside the Midor vault tree', () => {
    const result = resolveAllowedVaultPath('/tmp')
    assert.equal(result.ok, false)
  })

  it('uses a newly configured desktop vault at request time in production', () => {
    const previous = process.env.MIDOR_VAULT_PATH
    const previousNodeEnv = process.env.NODE_ENV
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'midor-vault-dynamic-'))
    try {
      Reflect.set(process.env, 'NODE_ENV', 'production')
      Reflect.set(process.env, 'MIDOR_VAULT_PATH', root)
      const result = resolveAllowedVaultPath(null)
      assert.equal(result.ok, true)
      if (result.ok) assert.equal(result.path, path.resolve(root))
      assert.equal(vaultAbsolute('raw/source.md'), path.join(root, 'raw', 'source.md'))
    } finally {
      if (previous === undefined) Reflect.deleteProperty(process.env, 'MIDOR_VAULT_PATH')
      else Reflect.set(process.env, 'MIDOR_VAULT_PATH', previous)
      if (previousNodeEnv === undefined) Reflect.deleteProperty(process.env, 'NODE_ENV')
      else Reflect.set(process.env, 'NODE_ENV', previousNodeEnv)
      fs.rmSync(root, { recursive: true, force: true })
    }
  })
})
