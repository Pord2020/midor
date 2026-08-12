/**
 * MCP server with minimal schema — exercises table-missing branches.
 */
import { describe, it, before, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const Database = require('better-sqlite3') as typeof import('better-sqlite3')

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'midor-mcp-empty-'))
const dbPath = path.join(tmpRoot, 'minimal.db')
const vaultPath = path.join(tmpRoot, 'vault')
fs.mkdirSync(vaultPath, { recursive: true })

// Minimal Bookmark-only schema
{
  const db = new Database(dbPath)
  db.exec(`
    CREATE TABLE Bookmark (
      id TEXT PRIMARY KEY,
      sourceId TEXT NOT NULL,
      sourceType TEXT NOT NULL,
      title TEXT,
      text TEXT NOT NULL DEFAULT '',
      content TEXT,
      area TEXT,
      vaultPath TEXT,
      entities TEXT,
      frontmatter TEXT,
      authorHandle TEXT,
      authorName TEXT,
      updatedAt TEXT NOT NULL,
      importedAt TEXT NOT NULL
    );
  `)
  const now = new Date().toISOString()
  db.prepare(
    `INSERT INTO Bookmark (id, sourceId, sourceType, title, text, content, area, vaultPath, updatedAt, importedAt)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run('m1', 'wiki/m.md', 'concepto', 'Minimal', 'texto buscable aprendizaje', 'c', 'ia', null, now, now)
  db.prepare(
    `INSERT INTO Bookmark (id, sourceId, sourceType, title, text, content, area, vaultPath, updatedAt, importedAt)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    'm2',
    'C:\\Users\\secret\\note.md',
    'concepto',
    'Windows source',
    'ruta privada',
    null,
    null,
    null,
    now,
    now,
  )
  db.close()
}

// Must set env before importing server (resolveDbPath reads env at call time — ok)
process.env.MIDOR_DB_PATH = dbPath
// intentionally no vault
delete process.env.MIDOR_VAULT_PATH
process.env.DATABASE_URL = `file:${dbPath}`

describe('createMidorServer minimal schema branches', () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let raw: any

  before(async () => {
    // Dynamic import after env — server module may already be cached from other tests
    // when run under c8 suite. createMidorServer still reads env at call time for paths.
    const { createMidorServer } = await import('./server')
    raw = createMidorServer()
  })

  after(() => {
    try {
      fs.rmSync(tmpRoot, { recursive: true, force: true })
    } catch {
      /* */
    }
  })

  async function call(name: string, args: Record<string, unknown> = {}) {
    const t = raw._registeredTools[name]
    assert.ok(t, name)
    const h = t.handler ?? t.callback
    return h(args)
  }

  function text(r: { content: Array<{ text: string }> }) {
    return r.content.map((c) => c.text).join('\n')
  }

  it('context without learning/weekly tables', async () => {
    const t = text(await call('midor_get_context'))
    assert.match(t, /Nodos/)
  })

  it('search with sourceType area since filters and empty query keywords', async () => {
    const withFilters = text(
      await call('midor_search_nodes', {
        query: 'aprendizaje',
        limit: 5,
        sourceType: 'concepto',
        area: 'ia',
        since: '2020-01-01',
      }),
    )
    assert.ok(withFilters.length > 0)

    const short = text(await call('midor_search_nodes', { query: 'ab', limit: 3 }))
    assert.ok(short.length > 0)

    const none = text(
      await call('midor_search_nodes', { query: 'zzzznotfound999', limit: 3 }),
    )
    assert.match(none, /Sin resultados|Encontrados|zzzz/i)
  })

  it('learning path tools without LearningPath table', async () => {
    const t = text(await call('midor_get_learning_path', {}))
    assert.match(t, /no migrado|Sin rutas|Esquema/i)
    const list = text(await call('midor_list_learning_paths', { limit: 5, offset: 0 }))
    assert.match(list, /no migrado|Sin rutas|vacía/i)
  })

  it('related without relation tables', async () => {
    const t = text(await call('midor_get_related', { id: 'm1', limit: 5 }))
    assert.match(t, /Sin tablas|Wikilinks|Prerreq|relaciones/i)
  })

  it('weeklies without WeeklyEdition', async () => {
    const t = text(await call('midor_list_weeklies', {}))
    assert.match(t, /Sin tabla|Sin ediciones/i)
    const r = text(await call('midor_read_weekly', { weekKey: '2026-W01' }))
    assert.match(r, /Sin tabla|no encontrada/i)
  })

  it('health without vault', async () => {
    const t = text(await call('midor_health', { verbose: false }))
    assert.match(t, /"ok"/)
    const v = text(await call('midor_health', { verbose: true }))
    assert.match(v, /dbBasename/)
  })

  it('read_node without vault path confirmation', async () => {
    const t = text(await call('midor_read_node', { id: 'm1' }))
    assert.match(t, /Minimal|m1/)
    const windows = text(await call('midor_read_node', { id: 'm2' }))
    assert.match(windows, /ruta absoluta omitida/i)
    assert.doesNotMatch(windows, /C:\\Users\\secret/)
  })

  it('find_for_project empty keywords', async () => {
    const t = text(await call('midor_find_for_project', { project: 'xy', topics: [], limit: 3 }))
    assert.ok(t.length > 0)
  })

  it('resolves DATABASE_URL explicitly when MIDOR_DB_PATH is absent', async () => {
    const { createMidorServer } = await import('./server')
    delete process.env.MIDOR_DB_PATH
    process.env.DATABASE_URL = `file:${dbPath}`
    const viaDatabaseUrl = createMidorServer() as typeof raw
    const tool = viaDatabaseUrl._registeredTools.midor_health
    const result = await (tool.handler ?? tool.callback)({ verbose: true })
    assert.match(text(result), /"dbAvailable": true/)
    process.env.MIDOR_DB_PATH = dbPath
  })

  it('health remains bounded for a missing DB, with and without a configured vault', async () => {
    const { createMidorServer } = await import('./server')
    const missing = path.join(tmpRoot, 'does-not-exist.db')
    process.env.MIDOR_DB_PATH = missing
    delete process.env.DATABASE_URL
    process.env.MIDOR_VAULT_PATH = vaultPath

    let local = createMidorServer() as typeof raw
    let tool = local._registeredTools.midor_health
    let result = await (tool.handler ?? tool.callback)({ verbose: false })
    assert.match(text(result), /"dbAvailable": false/)
    assert.match(text(result), /"ok": true/)
    assert.doesNotMatch(text(result), new RegExp(missing.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))

    delete process.env.MIDOR_VAULT_PATH
    local = createMidorServer() as typeof raw
    tool = local._registeredTools.midor_health
    result = await (tool.handler ?? tool.callback)({ verbose: false })
    assert.equal(JSON.parse(text(result)).ok, false)

    process.env.MIDOR_DB_PATH = dbPath
    process.env.DATABASE_URL = `file:${dbPath}`
  })

  it('health reports missing configuration without exposing an absolute path', async () => {
    const { createMidorServer } = await import('./server')
    delete process.env.MIDOR_DB_PATH
    delete process.env.DATABASE_URL
    delete process.env.MIDOR_VAULT_PATH
    const unconfigured = createMidorServer() as typeof raw
    const tool = unconfigured._registeredTools.midor_health
    const result = await (tool.handler ?? tool.callback)({ verbose: true })
    assert.equal(JSON.parse(text(result)).ok, false)
    assert.match(text(result), /Configura MIDOR_DB_PATH/)
    assert.doesNotMatch(text(result), /\/Users\//)
    process.env.MIDOR_DB_PATH = dbPath
    process.env.DATABASE_URL = `file:${dbPath}`
  })
})
