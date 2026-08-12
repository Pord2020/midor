import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { safeVaultRead } from './safe-path'

describe('mcp safeVaultRead', () => {
  it('allows reads under vault and blocks traversal', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'midor-mcp-'))
    const vault = path.join(tmp, 'vault')
    fs.mkdirSync(path.join(vault, 'wiki'), { recursive: true })
    fs.writeFileSync(path.join(vault, 'wiki', 'a.md'), '# ok\n')

    const good = safeVaultRead(vault, 'wiki/a.md')
    assert.equal(good.ok, true)
    if (good.ok) {
      assert.match(good.content, /ok/)
      assert.equal(good.rel, 'wiki/a.md')
      assert.equal(path.isAbsolute(good.rel), false)
    }

    const bad = safeVaultRead(vault, '../a.md')
    assert.equal(bad.ok, false)

    const abs = safeVaultRead(vault, '/etc/passwd')
    assert.equal(abs.ok, false)

    const nullByte = safeVaultRead(vault, 'wiki/\0a.md')
    assert.equal(nullByte.ok, false)
  })

  it('blocks symlink that escapes vault via realpath', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'midor-mcp-sym-'))
    const vault = path.join(tmp, 'vault')
    const outside = path.join(tmp, 'outside.md')
    fs.mkdirSync(vault, { recursive: true })
    fs.writeFileSync(outside, 'SECRET\n')
    fs.symlinkSync(outside, path.join(vault, 'escape.md'))

    const r = safeVaultRead(vault, 'escape.md')
    assert.equal(r.ok, false)
    if (!r.ok) assert.match(r.error, /traversal|denegado/i)
  })

  it('rejects empty, non-string, windows roots, encoded separators, missing vault', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'midor-mcp-edge-'))
    const vault = path.join(tmp, 'vault')
    fs.mkdirSync(vault, { recursive: true })
    fs.writeFileSync(path.join(vault, 'ok.md'), 'x')

    assert.equal(safeVaultRead(vault, '').ok, false)
    assert.equal(safeVaultRead(vault, null as unknown as string).ok, false)
    assert.equal(safeVaultRead(vault, 'C:\\Windows\\system.ini').ok, false)
    assert.equal(safeVaultRead(vault, 'wiki%2fnote.md').ok, false)
    assert.equal(safeVaultRead(vault, 'wiki\\note.md').ok, false)
    assert.equal(safeVaultRead(path.join(tmp, 'missing-vault'), 'ok.md').ok, false)
    assert.equal(safeVaultRead(vault, 'wiki').ok, false) // dir not file
    assert.equal(safeVaultRead(vault, 'nope.md').ok, false)

    const big = path.join(vault, 'big.md')
    fs.writeFileSync(big, 'x'.repeat(1000))
    assert.equal(safeVaultRead(vault, 'big.md').ok, true)

    const tooBig = path.join(vault, 'toobig.md')
    fs.writeFileSync(tooBig, Buffer.alloc(2_000_001))
    const huge = safeVaultRead(vault, 'toobig.md')
    assert.equal(huge.ok, false)
    if (!huge.ok) assert.match(huge.error, /grande/i)

    // broken symlink → realpath/stat catch paths
    try {
      fs.symlinkSync(path.join(vault, 'missing-target.md'), path.join(vault, 'broken.md'))
      assert.equal(safeVaultRead(vault, 'broken.md').ok, false)
    } catch {
      // platforms without symlink support
    }
  })

  it('rejects %2E encoded traversal tokens', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'midor-mcp-enc-'))
    const vault = path.join(tmp, 'vault')
    fs.mkdirSync(vault, { recursive: true })
    assert.equal(safeVaultRead(vault, '%2e%2e/etc/passwd').ok, false)
    assert.equal(safeVaultRead(vault, 'a%5cb').ok, false)
  })

  it('returns a bounded error when a file becomes unreadable', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'midor-mcp-perm-'))
    const vault = path.join(tmp, 'vault')
    const locked = path.join(vault, 'locked.md')
    fs.mkdirSync(vault, { recursive: true })
    fs.writeFileSync(locked, 'private')
    fs.chmodSync(locked, 0)
    try {
      const result = safeVaultRead(vault, 'locked.md')
      // Root-like environments may still read mode 000; normal desktop users must get a bounded error.
      if (typeof process.geteuid !== 'function' || process.geteuid() !== 0) {
        assert.equal(result.ok, false)
        if (!result.ok) assert.match(result.error, /no disponible/i)
      }
    } finally {
      fs.chmodSync(locked, 0o600)
      fs.rmSync(tmp, { recursive: true, force: true })
    }
  })
})
