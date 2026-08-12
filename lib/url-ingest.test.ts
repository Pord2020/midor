import { after, before, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import Database from 'better-sqlite3'

let tmp = ''
let vault = ''
let captureUrl: typeof import('./url-ingest').captureUrl | undefined
let detectKind: typeof import('./url-ingest').detectKind | undefined

before(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'midor-x-url-'))
  vault = path.join(tmp, 'vault')
  fs.mkdirSync(vault, { recursive: true })
  const db = path.join(tmp, 'test.db')
  const sqlite = new Database(db)
  sqlite.exec(fs.readFileSync(path.join(process.cwd(), 'prisma', 'schema.full.sql'), 'utf8'))
  sqlite.close()
  process.env.DATABASE_URL = `file:${db}`
  process.env.MIDOR_APP_DATA = path.join(tmp, 'app-data')
  for (const key of [
    'X_ACCESS_TOKEN',
    'X_REFRESH_TOKEN',
    'X_TOKEN_EXPIRES_AT',
    'X_USER_ID',
  ]) {
    delete process.env[key]
  }
  ;({ captureUrl, detectKind } = await import('./url-ingest'))
})

after(async () => {
  if (tmp) {
    const { default: prisma } = await import('./db')
    await new Promise((resolve) => setImmediate(resolve))
    await prisma.$disconnect()
  }
  if (tmp) fs.rmSync(tmp, { recursive: true, force: true })
})

describe('X URL capture integration', () => {
  it('classifies by exact hostname and canonicalizes one post id across aliases', async () => {
    assert.ok(detectKind)
    assert.equal(detectKind('https://example.com/docs/x.com/alice/status/123'), 'web')
    assert.equal(detectKind('https://x.com/alice/status/123'), 'x')
    assert.ok(captureUrl)
    const first = await captureUrl({ url: 'https://x.com/alice/status/123', vaultPath: vault })
    const second = await captureUrl({ url: 'https://twitter.com/i/status/123', vaultPath: vault })
    assert.equal(first.path, 'raw/x/x-123.md')
    assert.equal(second.path, first.path)
    const matches = fs.readdirSync(path.join(vault, 'raw', 'x')).filter((name) => name.endsWith('-123.md'))
    assert.deepEqual(matches, ['x-123.md'])
  })

  it('does not call X or AI without OAuth and reuses an enriched local note without new cost', async () => {
    assert.ok(captureUrl)
    const first = await captureUrl({
      url: 'https://x.com/alice/status/100?utm_source=test',
      kind: 'web',
      vaultPath: vault,
    })
    assert.equal(first.kind, 'x')
    assert.equal(first.x?.status, 'unavailable')
    assert.equal(first.x?.xApiResourcesRead, 0)
    assert.match(first.message, /OAuth/)

    const notePath = path.join(vault, first.path)
    const localNote = `${fs.readFileSync(notePath, 'utf8').trimEnd()}\n\nMi observación local.\n\n<!-- MIDOR:X-CONVERSATION:START -->\n**Estado:** Analizada con openai\n\ncontenido verificado previo\n<!-- MIDOR:X-CONVERSATION:END -->\n`
    fs.writeFileSync(notePath, localNote, 'utf8')

    const second = await captureUrl({
      url: 'https://x.com/alice/status/100',
      kind: 'x',
      vaultPath: vault,
    })
    assert.equal(second.x?.status, 'cached')
    assert.equal(second.x?.xApiResourcesRead, 0)
    assert.equal(second.x?.xApiEstimatedUsd, 0)
    assert.match(second.message, /no se repitieron lecturas ni consumo de IA/)
    assert.equal(fs.readFileSync(notePath, 'utf8'), localNote)
    assert.equal(fs.existsSync(path.join(vault, 'raw', 'x', '_cola.md')), false)
  })
})
