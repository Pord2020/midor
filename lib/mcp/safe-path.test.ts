import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { safeVaultRead } from './server'

describe('mcp safeVaultRead', () => {
  it('allows reads under vault and blocks traversal', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'midor-mcp-'))
    const vault = path.join(tmp, 'vault')
    fs.mkdirSync(path.join(vault, 'wiki'), { recursive: true })
    fs.writeFileSync(path.join(vault, 'wiki', 'a.md'), '# ok\n')

    const good = safeVaultRead(vault, 'wiki/a.md')
    assert.equal(good.ok, true)
    if (good.ok) assert.match(good.content, /ok/)

    const bad = safeVaultRead(vault, '../a.md')
    assert.equal(bad.ok, false)

    const abs = safeVaultRead(vault, '/etc/passwd')
    assert.equal(abs.ok, false)
  })
})
