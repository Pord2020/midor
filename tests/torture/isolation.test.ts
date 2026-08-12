/**
 * Gates: isolated tmp only, no secrets in harness output, schema applies.
 */
import { describe, it, before, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'fs'
import os from 'os'
import path from 'path'
import {
  createIsolatedEnv,
  projectRoot,
  findSecretsInText,
  checkSqliteInvariants,
  type IsolatedEnv,
} from '../../scripts/torture/index'

describe('torture isolation gates', () => {
  let env: IsolatedEnv

  before(() => {
    env = createIsolatedEnv({ label: 'midor-tort-iso', setProcessEnv: true })
  })

  after(() => {
    env.cleanup()
    assert.equal(fs.existsSync(env.tmpRoot), false)
  })

  it('tmp lives outside project root', () => {
    const proj = projectRoot()
    assert.ok(env.tmpRoot.startsWith(path.resolve(os.tmpdir())))
    assert.ok(!env.tmpRoot.startsWith(proj + path.sep))
    assert.notEqual(env.dbPath, path.join(proj, 'prisma', 'dev.db'))
  })

  it('schema applies and integrity is ok', () => {
    const db = env.openDb()
    try {
      const r = checkSqliteInvariants(db)
      assert.equal(r.ok, true, r.issues.map((i) => i.message).join('; '))
      assert.ok(r.stats.Bookmark === 0)
    } finally {
      db.close()
    }
  })

  it('vault is under tmp and writable', () => {
    const f = path.join(env.vaultPath, 'wiki', 'probe.md')
    fs.writeFileSync(f, '# probe\n')
    assert.ok(fs.existsSync(f))
    assert.ok(f.startsWith(env.tmpRoot))
  })

  it('rejects secret-like blobs in scanned text', () => {
    const clean = JSON.stringify({ ok: true, token: 'fake-token-not-real' })
    // fake-token-not-real should not match SECRET_PATTERNS
    assert.equal(findSecretsInText(clean).length, 0)
    const dirty = ['Authorization: Bearer ', 'sk-', 'abcdefghijklmnopqrstuvwxyz012345'].join('')
    assert.ok(findSecretsInText(dirty).length >= 1)
  })

  it('process env points at isolated paths', () => {
    assert.ok(process.env.DATABASE_URL?.includes(env.dbPath) || process.env.DATABASE_URL?.includes('torture.db'))
    assert.equal(process.env.MIDOR_VAULT_PATH, env.vaultPath)
    assert.equal(process.env.XAI_API_KEY, undefined)
    assert.equal(process.env.OPENAI_API_KEY, undefined)
  })
})
