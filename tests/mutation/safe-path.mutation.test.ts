/**
 * Refuerzo mutación/seguridad para safeVaultRead (lib/mcp/safe-path.ts).
 * API actual: ok+rel+content (sin exponer abs). realpath anti-symlink.
 * Cero sobrevivientes deseable en path traversal / null-byte / absolute.
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { safeVaultRead } from '../../lib/mcp/safe-path'

function tmpVault(): string {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'midor-mut-vault-'))
  const vault = path.join(tmp, 'vault')
  fs.mkdirSync(path.join(vault, 'wiki'), { recursive: true })
  fs.writeFileSync(path.join(vault, 'wiki', 'note.md'), '# body\nline2\n')
  fs.writeFileSync(path.join(vault, 'empty.md'), '')
  return vault
}

describe('mutation: safeVaultRead', () => {
  it('rejects empty, null-byte, absolute, backslash and encoded separators', () => {
    const vault = tmpVault()
    assert.equal(safeVaultRead(vault, '').ok, false)
    assert.equal(safeVaultRead(vault, 'wiki/\0note.md').ok, false)
    assert.equal(safeVaultRead(vault, '/etc/passwd').ok, false)
    assert.equal(safeVaultRead(vault, 'wiki\\note.md').ok, false)
    assert.equal(safeVaultRead(vault, 'wiki%2fnote.md').ok, false)
    assert.equal(safeVaultRead(vault, '..%2fpasswd').ok, false)
  })

  it('rejects lexical traversal outside vault', () => {
    const vault = tmpVault()
    // sibling file outside vault
    fs.writeFileSync(path.join(path.dirname(vault), 'secret.md'), 'nope')
    assert.equal(safeVaultRead(vault, '../secret.md').ok, false)
    assert.equal(safeVaultRead(vault, '../../etc/passwd').ok, false)
  })

  it('rejects missing file and directory paths', () => {
    const vault = tmpVault()
    const missing = safeVaultRead(vault, 'wiki/nope.md')
    assert.equal(missing.ok, false)
    if (!missing.ok) assert.match(missing.error, /no encontrado|inválida|traversal/i)

    const dir = safeVaultRead(vault, 'wiki')
    assert.equal(dir.ok, false)
  })

  it('allows nested file and returns relative path (never absolute)', () => {
    const vault = tmpVault()
    const good = safeVaultRead(vault, 'wiki/note.md')
    assert.equal(good.ok, true)
    if (good.ok) {
      assert.match(good.content, /body/)
      assert.equal(good.rel, 'wiki/note.md')
      assert.equal(path.isAbsolute(good.rel), false)
      assert.ok(!good.rel.includes('..'))
    }
  })

  it('rejects oversized files', () => {
    const vault = tmpVault()
    const big = path.join(vault, 'big.md')
    const fd = fs.openSync(big, 'w')
    const chunk = Buffer.alloc(1024 * 64, 97)
    for (let i = 0; i < 40; i++) fs.writeSync(fd, chunk)
    fs.closeSync(fd)
    const res = safeVaultRead(vault, 'big.md')
    assert.equal(res.ok, false)
    if (!res.ok) assert.match(res.error, /grande|large|tamaño|demasiado/i)
  })

  it('blocks symlink escape when OS supports symlinks', () => {
    const vault = tmpVault()
    const outside = path.join(path.dirname(vault), 'outside.md')
    fs.writeFileSync(outside, 'escaped')
    const link = path.join(vault, 'link.md')
    try {
      fs.symlinkSync(outside, link)
    } catch {
      // Windows sin privilegios: skip soft
      return
    }
    const res = safeVaultRead(vault, 'link.md')
    assert.equal(res.ok, false)
  })
})
