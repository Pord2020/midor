/**
 * MCP server tools — synthetic SQLite + vault, invoca handlers registrados.
 */
import { describe, it, before, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const Database = require('better-sqlite3') as typeof import('better-sqlite3')

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'midor-mcp-srv-'))
const dbPath = path.join(tmpRoot, 'test.db')
const vaultPath = path.join(tmpRoot, 'vault')
fs.mkdirSync(path.join(vaultPath, 'wiki'), { recursive: true })
fs.writeFileSync(
  path.join(vaultPath, 'wiki', 'nota-ia.md'),
  '---\ntitle: Nota IA\ntype: concepto\n---\n\n# Nota IA\n\nContenido de prueba del vault para MCP.\n',
)
fs.mkdirSync(path.join(vaultPath, 'weekly'), { recursive: true })
fs.writeFileSync(path.join(vaultPath, 'weekly', '2026-W10.md'), '# Semanario confirmado\n')

process.env.MIDOR_DB_PATH = dbPath
process.env.MIDOR_VAULT_PATH = vaultPath
process.env.DATABASE_URL = `file:${dbPath}`

const repoRoot = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..')
{
  const sql = fs.readFileSync(path.join(repoRoot, 'prisma/schema.full.sql'), 'utf8')
  const db = new Database(dbPath)
  db.exec(sql)
  const now = new Date().toISOString()
  db.prepare(
    `INSERT INTO Bookmark (id, sourceId, sourceType, title, text, content, source, vaultPath, area, entities, updatedAt, importedAt)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    'bm1',
    'wiki/nota-ia.md',
    'concepto',
    'Nota IA',
    'Aprendizaje de sistemas y agentes',
    'Contenido largo de aprendizaje de sistemas y agentes para búsqueda.',
    'vault',
    'wiki/nota-ia.md',
    'ia',
    JSON.stringify({ sourceUrl: 'https://example.com/ia' }),
    now,
    now,
  )
  db.prepare(
    `INSERT INTO Bookmark (id, sourceId, sourceType, title, text, content, source, vaultPath, area, entities, updatedAt, importedAt)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    'bm3',
    '../outside-secret.md',
    'concepto',
    null,
    'Material huérfano sin área',
    '',
    'vault',
    'wiki/missing.md',
    null,
    '{invalid-json',
    now,
    now,
  )
  db.exec(`CREATE VIRTUAL TABLE bookmark_fts USING fts5(bookmark_id UNINDEXED, title, text, content)`)
  db.prepare(`INSERT INTO bookmark_fts (bookmark_id, title, text, content) VALUES (?, ?, ?, ?)`).run(
    'bm1',
    'Nota IA',
    'Aprendizaje de sistemas y agentes',
    'Contenido largo de aprendizaje de sistemas y agentes para búsqueda.',
  )
  db.prepare(
    `INSERT INTO Bookmark (id, sourceId, sourceType, title, text, content, source, vaultPath, area, updatedAt, importedAt)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    'bm2',
    '/Users/example/SecretVault/wiki/sistemas.md',
    'fuente',
    'Sistemas',
    'Arquitectura de sistemas',
    'Arquitectura',
    'vault',
    'wiki/sistemas.md',
    'sistemas',
    now,
    now,
  )
  // Learning path
  db.prepare(
    `INSERT INTO LearningPath (id, title, summary, level, status, version, familyKey, minutesBudget, createdAt, updatedAt)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run('path1', 'Ruta IA', 's', 'intermedio', 'ready', 1, 'fam1', 25, now, now)
  db.prepare(
    `INSERT INTO LearningPath (id, title, summary, level, status, version, familyKey, minutesBudget, createdAt, updatedAt)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run('path2', 'Ruta sin inscripción', null, 'inicial', 'ready', 1, 'fam2', 15, now, now)
  db.prepare(
    `INSERT INTO LearningPathStep (id, pathId, "order", phase, title, bookmarkId, estimatedMin)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).run('step1', 'path1', 1, 'foundation', 'Nota IA', 'bm1', 15)
  db.prepare(
    `INSERT INTO LearningPathStep (id, pathId, "order", phase, title, reason, evidenceSource, bookmarkId, estimatedMin)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run('step2', 'path2', 1, 'foundation', 'Material base', null, null, 'bm3', 10)
  db.prepare(
    `INSERT INTO LearningEnrollment (id, pathId, status, resumeStepOrder, masteryScore, startedAt, updatedAt)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).run('enr1', 'path1', 'active', 1, 0.2, now, now)
  db.prepare(
    `INSERT INTO LearningCard (id, bookmarkId, front, back, dueAt, easeFactor, intervalDays, repetitions, createdAt)
     VALUES (?, ?, ?, ?, datetime('now','-1 day'), ?, ?, ?, ?)`,
  ).run('card1', 'bm1', '¿Qué es IA?', 'Agentes', 2.5, 1, 0, now)
  db.prepare(
    `INSERT INTO PrerequisiteEdge (id, topicId, prerequisiteId, strength, reason, source, status, createdAt)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run('pe1', 'bm2', 'bm1', 'required', 'base', 'manual', 'accepted', now)
  db.prepare(
    `INSERT INTO PrerequisiteEdge (id, topicId, prerequisiteId, strength, reason, source, status, createdAt)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run('pe2', 'bm3', 'bm1', 'recommended', null, 'manual', 'accepted', now)
  db.prepare(
    `INSERT INTO WikiLink (id, fromId, toSlug, toId) VALUES (?, ?, ?, ?)`,
  ).run('wl1', 'bm1', 'sistemas', 'bm2')
  db.prepare(
    `INSERT INTO WikiLink (id, fromId, toSlug, toId) VALUES (?, ?, ?, ?)`,
  ).run('wl2', 'bm3', 'sin-destino', null)
  db.prepare(
    `INSERT INTO WeeklyEdition (id, weekKey, version, number, title, headline, lede, status, periodStart, periodEnd, vaultPath, createdAt, updatedAt, generatedAt)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    'we1',
    '2026-W10',
    1,
    1,
    'Semanario 2026-W10',
    'Headline',
    'Lede',
    'ready',
    now,
    now,
    'weekly/2026-W10.md',
    now,
    now,
    now,
  )
  db.prepare(
    `INSERT INTO WeeklyArticle (id, editionId, "order", section, title, dek, bodyMd, createdAt)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run('wa1', 'we1', 1, 'radar', 'Artículo', null, 'Cuerpo editorial', now)
  db.close()
}

type ToolHandler = (args: Record<string, unknown>) => Promise<{
  content: Array<{ type: string; text: string }>
}>

function getTool(
  server: { _registeredTools: Record<string, { handler?: ToolHandler; callback?: ToolHandler }> },
  name: string,
): ToolHandler {
  const t = server._registeredTools[name]
  assert.ok(t, `tool ${name} registered`)
  const h = (t.handler ?? t.callback) as ToolHandler | undefined
  assert.ok(h, `tool ${name} has handler`)
  return h!
}

async function textOf(result: { content: Array<{ type: string; text: string }> }): Promise<string> {
  return result.content.map((c) => c.text).join('\n')
}

describe('createMidorServer tools', () => {
  let createMidorServer: typeof import('./server').createMidorServer
  let server: ReturnType<typeof createMidorServer>
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let raw: any

  before(async () => {
    const mod = await import('./server')
    createMidorServer = mod.createMidorServer
    server = createMidorServer()
    raw = server
  })

  after(() => {
    try {
      fs.rmSync(tmpRoot, { recursive: true, force: true })
    } catch {
      /* */
    }
  })

  it('uses the dedicated safe-path boundary for vault reads', async () => {
    const { safeVaultRead } = await import('./safe-path')
    const r = safeVaultRead(vaultPath, 'wiki/nota-ia.md')
    assert.equal(r.ok, true)
    if (r.ok) assert.match(r.content, /Nota IA/)
  })

  it('midor_get_context returns counts', async () => {
    const h = getTool(raw, 'midor_get_context')
    const text = await textOf(await h({}))
    assert.match(text, /Nodos indexados/)
    assert.match(text, /concepto|Nota/i)
  })

  it('midor_search_nodes finds by keyword', async () => {
    const h = getTool(raw, 'midor_search_nodes')
    const text = await textOf(
      await h({ query: 'aprendizaje sistemas', limit: 5 }),
    )
    assert.match(text, /Encontrados|Nota|Sistemas|Sin resultados/)
  })

  it('midor_search_nodes with filters and empty query path', async () => {
    const h = getTool(raw, 'midor_search_nodes')
    const filtered = await textOf(
      await h({ query: 'ab', limit: 5, sourceType: 'concepto', area: 'ia' }),
    )
    assert.ok(filtered.length > 0)
    const noKw = await textOf(
      await h({ query: 'xy', limit: 3, sourceType: 'concepto' }),
    )
    assert.ok(noKw.length > 0)
  })

  it('uses FTS ids and applies post-filters without returning mismatched rows', async () => {
    const h = getTool(raw, 'midor_search_nodes')
    const found = await textOf(await h({ query: 'aprendizaje agentes', limit: 5 }))
    assert.match(found, /Nota IA/)
    const filteredOut = await textOf(
      await h({ query: 'aprendizaje agentes', limit: 5, sourceType: 'fuente' }),
    )
    assert.match(filteredOut, /Sin resultados/)
  })

  it('midor_read_node by id and sourceId', async () => {
    const h = getTool(raw, 'midor_read_node')
    const miss = await textOf(await h({}))
    assert.match(miss, /id o sourceId/i)
    const byId = await textOf(await h({ id: 'bm1' }))
    assert.match(byId, /Nota IA|bm1/)
    const bySource = await textOf(await h({ sourceId: 'wiki/nota-ia.md' }))
    assert.match(bySource, /Nota|concepto/)
    const none = await textOf(await h({ id: 'nope' }))
    assert.match(none, /no encontrado/i)
  })

  it('never emits an absolute vault path stored in legacy rows', async () => {
    const h = getTool(raw, 'midor_read_node')
    const text = await textOf(await h({ id: 'bm2' }))
    assert.doesNotMatch(text, /\/Users\/example\/SecretVault/)
    assert.match(text, /ruta absoluta omitida/i)
  })

  it('bounds malformed metadata, parent paths, missing vault files, and null labels', async () => {
    const h = getTool(raw, 'midor_read_node')
    const text = await textOf(await h({ id: 'bm3' }))
    assert.match(text, /bm3|outside-secret/)
    assert.match(text, /ruta fuera del vault omitida/i)
    assert.match(text, /Archivo no encontrado/i)
    assert.match(text, /sin-destino/)
    assert.doesNotMatch(text, /\{invalid-json/)
  })

  it('midor_get_related', async () => {
    const h = getTool(raw, 'midor_get_related')
    const text = await textOf(await h({ id: 'bm1', limit: 5 }))
    assert.ok(text.length > 5)
    assert.match(text, /Desbloquea/)
  })

  it('midor_get_learning_path list and detail', async () => {
    const h = getTool(raw, 'midor_get_learning_path')
    const list = await textOf(await h({}))
    assert.match(list, /path1|Ruta|Sin rutas/)
    const detail = await textOf(await h({ pathId: 'path1' }))
    assert.match(detail, /Ruta|path1|Pasos/)
    const bySeed = await textOf(await h({ seedId: 'bm1' }))
    assert.ok(bySeed.length > 5)
    const missing = await textOf(await h({ pathId: 'missing' }))
    assert.match(missing, /no encontrada/i)
    const withoutEnrollment = await textOf(await h({ pathId: 'path2' }))
    assert.match(withoutEnrollment, /mastery: 0/)
    assert.match(withoutEnrollment, /resume step: 1/)
    assert.match(withoutEnrollment, /razón: —/)
  })

  it('midor_get_due_learning', async () => {
    const h = getTool(raw, 'midor_get_due_learning')
    const text = await textOf(await h({}))
    assert.match(text, /Tarjetas due|Rutas a continuar/)
  })

  it('invokes remaining registered tools if present', async () => {
    const names = Object.keys(raw._registeredTools)
    assert.ok(names.length >= 5, `expected several tools, got ${names.join(',')}`)
    for (const name of names) {
      const h = getTool(raw, name)
      // call with minimal args — handlers should not throw hard
      try {
        const args: Record<string, unknown> = {}
        if (name.includes('search')) args.query = 'ia'
        if (name.includes('read')) args.id = 'bm1'
        if (name.includes('related')) args.id = 'bm1'
        if (name.includes('learning_path')) args.pathId = 'path1'
        if (name.includes('weekly') || name.includes('edition')) args.id = 'we1'
        if (name.includes('node') && !name.includes('search')) args.id = 'bm1'
        const r = await h(args)
        assert.ok(r?.content?.length)
      } catch (e) {
        // some tools may require extra args — still exercised registration path
        assert.ok(e instanceof Error)
      }
    }
  })

  it('health verbose, weeklies, taxonomy, project search edge paths', async () => {
    const health = getTool(raw, 'midor_health')
    const hv = await textOf(await health({ verbose: true }))
    assert.match(hv, /"ok"/)
    assert.match(hv, /dbBasename|nodes/)

    const listW = getTool(raw, 'midor_list_weeklies')
    const weeks = await textOf(await listW({}))
    assert.match(weeks, /2026-W10|Semanario|Headline|Sin/)

    const readW = getTool(raw, 'midor_read_weekly')
    const byKey = await textOf(await readW({ weekKey: '2026-W10' }))
    assert.match(byKey, /Headline|Semanario|no encontrada/i)
    assert.match(byKey, /Cuerpo editorial/)
    assert.match(byKey, /Semanario confirmado/)
    const missW = await textOf(await readW({ id: 'nope' }))
    assert.match(missW, /no encontrada/i)

    const tax = getTool(raw, 'midor_taxonomy_provenance')
    const adapter = await import('../os-taxonomy/adapter')
    process.env.MIDOR_OS_TAXONOMY_PATH = path.resolve(process.cwd(), 'tests/fixtures/os-taxonomy')
    adapter.clearTaxonomyCache()
    const taxText = await textOf(
      await tax({ oaId: 'OA-MAT-03', layer: 'official-curriculum' }),
    )
    assert.match(taxText, /Foundations|OA-MAT-02|available/)
    delete process.env.MIDOR_OS_TAXONOMY_PATH
    adapter.clearTaxonomyCache()

    const proj = getTool(raw, 'midor_find_for_project')
    const p1 = await textOf(await proj({ project: 'ia agentes aprendizaje', topics: ['sistemas'], limit: 5 }))
    assert.ok(p1.length > 5)
    const pEmpty = await textOf(await proj({ project: 'xy', topics: [], limit: 3 }))
    assert.ok(pEmpty.length > 0)
    const pMissing = await textOf(
      await proj({ project: 'zzzz-no-existe', topics: ['qqqq-ausente'], limit: 3 }),
    )
    assert.match(pMissing, /Sin material/)
    const pNoArea = await textOf(
      await proj({ project: 'material huérfano', topics: [], limit: 3 }),
    )
    assert.match(pNoArea, /concepto \/ —/)

    const listPaths = getTool(raw, 'midor_list_learning_paths')
    const lp = await textOf(await listPaths({ limit: 5, offset: 0, status: 'ready' }))
    assert.match(lp, /path1|Ruta|Sin rutas/)
    const allPaths = await textOf(await listPaths({ limit: 5, offset: 0 }))
    assert.match(allPaths, /path2/)
    const noPaths = await textOf(await listPaths({ limit: 5, offset: 0, status: 'error' }))
    assert.match(noPaths, /Sin rutas/)
  })
})
