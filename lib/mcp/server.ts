/**
 * Midor MCP server — read-only by default, vault + SQLite + learning + weekly.
 * Transport: stdio. Configurable via MIDOR_DB_PATH / MIDOR_VAULT_PATH / DATABASE_URL.
 */
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { z } from 'zod'
import Database from 'better-sqlite3'
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

const MAX_ROWS = 30
const MAX_BODY = 24_000

function resolveDbPath(): string {
  if (process.env.MIDOR_DB_PATH) return path.resolve(process.env.MIDOR_DB_PATH)
  if (process.env.DATABASE_URL) return process.env.DATABASE_URL.replace(/^file:/, '')
  return path.resolve(__dirname, '../../prisma/dev.db')
}

function resolveVaultPath(): string | null {
  const p = process.env.MIDOR_VAULT_PATH
  if (!p) return null
  return path.resolve(p)
}

function openDb(): Database.Database {
  const dbPath = resolveDbPath()
  if (!fs.existsSync(dbPath)) {
    throw new Error(`Base Midor no encontrada: ${dbPath}`)
  }
  return new Database(dbPath, { readonly: true, fileMustExist: true })
}

/** Safe path under vault root — no traversal. */
export function safeVaultRead(vaultRoot: string, relPath: string): {
  ok: true
  abs: string
  content: string
} | { ok: false; error: string } {
  if (!relPath || relPath.includes('\0')) return { ok: false, error: 'Ruta inválida' }
  const root = path.resolve(vaultRoot)
  const abs = path.resolve(root, relPath)
  const rel = path.relative(root, abs)
  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    return { ok: false, error: 'Path traversal denegado' }
  }
  if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) {
    return { ok: false, error: 'Archivo no encontrado' }
  }
  const st = fs.statSync(abs)
  if (st.size > 2_000_000) return { ok: false, error: 'Archivo demasiado grande' }
  return { ok: true, abs, content: fs.readFileSync(abs, 'utf8').slice(0, MAX_BODY) }
}

function textResult(text: string) {
  return { content: [{ type: 'text' as const, text }] }
}

function tableExists(db: Database.Database, name: string): boolean {
  const row = db.prepare(
    `SELECT name FROM sqlite_master WHERE type='table' AND name=?`,
  ).get(name) as { name: string } | undefined
  return Boolean(row)
}

export function createMidorServer() {
  const server = new McpServer({
    name: 'midor',
    version: '1.0.0',
  })

  let db: Database.Database | null = null
  function getDb() {
    if (!db) db = openDb()
    return db
  }

  server.tool(
    'midor_get_context',
    'Orientación del Second Brain: conteos, dominios recientes y actividad.',
    {},
    async () => {
      const d = getDb()
      const total = (d.prepare('SELECT COUNT(*) as n FROM Bookmark').get() as { n: number }).n
      const byType = d.prepare(
        `SELECT sourceType, COUNT(*) as n FROM Bookmark GROUP BY sourceType ORDER BY n DESC LIMIT 12`,
      ).all() as Array<{ sourceType: string; n: number }>
      const recent = d.prepare(
        `SELECT id, title, area, sourceType, updatedAt FROM Bookmark ORDER BY updatedAt DESC LIMIT 8`,
      ).all() as Array<{ id: string; title: string | null; area: string | null; sourceType: string; updatedAt: string }>

      let paths = 0
      let weeklies = 0
      if (tableExists(d, 'LearningPath')) {
        paths = (d.prepare(`SELECT COUNT(*) as n FROM LearningPath WHERE status='ready'`).get() as { n: number }).n
      }
      if (tableExists(d, 'WeeklyEdition')) {
        weeklies = (d.prepare(`SELECT COUNT(*) as n FROM WeeklyEdition WHERE status='ready'`).get() as { n: number }).n
      }

      const lines = [
        `# Midor Second Brain`,
        `- Nodos indexados: ${total}`,
        `- Rutas de aprendizaje ready: ${paths}`,
        `- Ediciones Semanario: ${weeklies}`,
        `- Vault: ${resolveVaultPath() ?? '(MIDOR_VAULT_PATH no configurado)'}`,
        ``,
        `## Tipos`,
        ...byType.map((t) => `- ${t.sourceType}: ${t.n}`),
        ``,
        `## Recientes`,
        ...recent.map((r) => `- [${r.sourceType}] ${r.title ?? r.id} (${r.area ?? 's/d'})`),
      ]
      return textResult(lines.join('\n'))
    },
  )

  server.tool(
    'midor_search_nodes',
    'Búsqueda de nodos (FTS si existe, si no LIKE parametrizado). Filtros: tipo, dominio, fecha.',
    {
      query: z.string().describe('Consulta de búsqueda'),
      limit: z.number().min(1).max(MAX_ROWS).default(10),
      sourceType: z.string().optional(),
      area: z.string().optional(),
      since: z.string().optional().describe('ISO date'),
    },
    async ({ query, limit, sourceType, area, since }) => {
      const d = getDb()
      const lim = Math.min(MAX_ROWS, limit ?? 10)
      const keywords = query
        .toLowerCase()
        .replace(/[^\w\sáéíóúñü]/gi, ' ')
        .split(/\s+/)
        .filter((w) => w.length > 2)
        .slice(0, 6)

      // Prefer FTS5 when available
      let ids: string[] = []
      try {
        const fts = d.prepare(
          `SELECT bookmark_id FROM bookmark_fts WHERE bookmark_fts MATCH ? LIMIT ?`,
        )
        const q = keywords.map((k) => `"${k.replace(/"/g, '')}"`).join(' OR ')
        if (q) {
          ids = (fts.all(q, lim * 3) as Array<{ bookmark_id: string }>).map((r) => r.bookmark_id)
        }
      } catch {
        ids = []
      }

      type Row = {
        id: string
        title: string | null
        text: string
        area: string | null
        sourceType: string
        vaultPath: string | null
        updatedAt: string
      }

      let rows: Row[] = []
      if (ids.length) {
        const placeholders = ids.map(() => '?').join(',')
        rows = d.prepare(
          `SELECT id, title, text, area, sourceType, vaultPath, updatedAt FROM Bookmark WHERE id IN (${placeholders})`,
        ).all(...ids) as Row[]
      } else if (keywords.length) {
        // Parametrized LIKE — never concatenate user text into SQL structure
        const clauses = keywords.map(() => `(text LIKE ? OR title LIKE ? OR IFNULL(content,'') LIKE ?)`)
        const params: string[] = []
        for (const k of keywords) {
          const p = `%${k}%`
          params.push(p, p, p)
        }
        const extra: string[] = []
        if (sourceType) {
          extra.push('sourceType = ?')
          params.push(sourceType)
        }
        if (area) {
          extra.push('area = ?')
          params.push(area)
        }
        if (since) {
          extra.push('updatedAt >= ?')
          params.push(since)
        }
        const where = [...clauses, ...extra].join(' AND ')
        rows = d.prepare(
          `SELECT id, title, text, area, sourceType, vaultPath, updatedAt FROM Bookmark WHERE ${where} ORDER BY updatedAt DESC LIMIT ?`,
        ).all(...params, lim) as Row[]
      } else {
        const params: string[] = []
        const extra: string[] = ['1=1']
        if (sourceType) {
          extra.push('sourceType = ?')
          params.push(sourceType)
        }
        if (area) {
          extra.push('area = ?')
          params.push(area)
        }
        rows = d.prepare(
          `SELECT id, title, text, area, sourceType, vaultPath, updatedAt FROM Bookmark WHERE ${extra.join(' AND ')} ORDER BY updatedAt DESC LIMIT ?`,
        ).all(...params, lim) as Row[]
      }

      // Post-filter
      if (sourceType) rows = rows.filter((r) => r.sourceType === sourceType)
      if (area) rows = rows.filter((r) => r.area === area)
      rows = rows.slice(0, lim)

      if (!rows.length) return textResult(`Sin resultados para: ${query}`)
      const body = rows
        .map(
          (r) =>
            `### ${r.title ?? r.id}\n- id: ${r.id}\n- tipo: ${r.sourceType}\n- área: ${r.area ?? '—'}\n- vault: ${r.vaultPath ?? '—'}\n- ${r.text.slice(0, 280)}`,
        )
        .join('\n\n')
      return textResult(`Encontrados ${rows.length}:\n\n${body}`)
    },
  )

  server.tool(
    'midor_read_node',
    'Lee un nodo por id o sourceId con metadata, wikilinks y URL original. Confirma Markdown del vault si es posible.',
    {
      id: z.string().optional(),
      sourceId: z.string().optional(),
    },
    async ({ id, sourceId }) => {
      if (!id && !sourceId) return textResult('Proporciona id o sourceId')
      const d = getDb()
      const row = id
        ? (d.prepare(
            `SELECT id, sourceId, sourceType, title, text, content, area, vaultPath, entities, frontmatter, authorHandle, authorName, updatedAt FROM Bookmark WHERE id = ?`,
          ).get(id) as Record<string, unknown> | undefined)
        : (d.prepare(
            `SELECT id, sourceId, sourceType, title, text, content, area, vaultPath, entities, frontmatter, authorHandle, authorName, updatedAt FROM Bookmark WHERE sourceId = ?`,
          ).get(sourceId!) as Record<string, unknown> | undefined)

      if (!row) return textResult('Nodo no encontrado')

      let wikiLinks: Array<{ toSlug: string; toId: string | null }> = []
      if (tableExists(d, 'WikiLink')) {
        wikiLinks = d.prepare(
          `SELECT toSlug, toId FROM WikiLink WHERE fromId = ? LIMIT 40`,
        ).all(row.id) as Array<{ toSlug: string; toId: string | null }>
      }

      let sourceUrl: string | null = null
      try {
        const ent = JSON.parse(String(row.entities ?? '{}')) as { sourceUrl?: string }
        sourceUrl = ent.sourceUrl ?? null
      } catch { /* */ }

      let vaultConfirm = ''
      const vault = resolveVaultPath()
      if (vault && row.vaultPath) {
        const read = safeVaultRead(vault, String(row.vaultPath))
        if (read.ok) {
          vaultConfirm = `\n\n## Markdown vault (confirmado)\n${read.content.slice(0, 8000)}`
        } else {
          vaultConfirm = `\n\n_(vault: ${read.error})_`
        }
      }

      const body = (row.content as string) || (row.text as string) || ''
      const text = [
        `# ${row.title ?? row.sourceId}`,
        `- id: ${row.id}`,
        `- sourceId: ${row.sourceId}`,
        `- tipo: ${row.sourceType} · área: ${row.area ?? '—'}`,
        `- vaultPath: ${row.vaultPath ?? '—'}`,
        `- url: ${sourceUrl ?? '—'}`,
        `- autor: ${row.authorName ?? row.authorHandle ?? '—'}`,
        ``,
        `## Contenido (índice)`,
        body.slice(0, MAX_BODY),
        ``,
        `## Wikilinks (${wikiLinks.length})`,
        wikiLinks.map((w) => `- [[${w.toSlug}]]${w.toId ? ` → ${w.toId}` : ''}`).join('\n') || '(ninguno)',
        vaultConfirm,
      ].join('\n')
      return textResult(text)
    },
  )

  server.tool(
    'midor_get_related',
    'Conceptos, entidades, fuentes y relaciones asociadas a un nodo.',
    {
      id: z.string(),
      limit: z.number().min(1).max(20).default(10),
    },
    async ({ id, limit }) => {
      const d = getDb()
      const lines: string[] = []
      if (tableExists(d, 'PrerequisiteEdge')) {
        const prereqs = d.prepare(
          `SELECT e.strength, e.reason, e.source, e.status, b.title, b.id
           FROM PrerequisiteEdge e JOIN Bookmark b ON b.id = e.prerequisiteId
           WHERE e.topicId = ? LIMIT ?`,
        ).all(id, limit) as Array<{ strength: string; reason: string | null; source: string; status: string; title: string | null; id: string }>
        const unlocks = d.prepare(
          `SELECT e.strength, e.reason, b.title, b.id
           FROM PrerequisiteEdge e JOIN Bookmark b ON b.id = e.topicId
           WHERE e.prerequisiteId = ? LIMIT ?`,
        ).all(id, limit) as Array<{ strength: string; reason: string | null; title: string | null; id: string }>
        lines.push('## Prerrequisitos')
        lines.push(...prereqs.map((p) => `- ${p.title} (${p.strength}, ${p.source}/${p.status ?? 'n/a'}): ${p.reason ?? ''}`))
        lines.push('## Desbloquea')
        lines.push(...unlocks.map((p) => `- ${p.title}: ${p.reason ?? ''}`))
      }
      if (tableExists(d, 'WikiLink')) {
        const links = d.prepare(
          `SELECT toSlug, toId FROM WikiLink WHERE fromId = ? LIMIT ?`,
        ).all(id, limit) as Array<{ toSlug: string; toId: string | null }>
        lines.push('## Wikilinks')
        lines.push(...links.map((l) => `- [[${l.toSlug}]]`))
      }
      if (!lines.length) return textResult('Sin tablas de relaciones en esta base')
      return textResult(lines.join('\n'))
    },
  )

  server.tool(
    'midor_get_learning_path',
    'Ruta de aprendizaje, prerrequisitos, progreso y fuentes.',
    {
      pathId: z.string().optional(),
      seedId: z.string().optional(),
    },
    async ({ pathId, seedId }) => {
      const d = getDb()
      if (!tableExists(d, 'LearningPath')) {
        return textResult('Esquema de rutas no migrado en esta base')
      }
      let id = pathId
      if (!id && seedId) {
        const step = d.prepare(
          `SELECT pathId FROM LearningPathStep WHERE bookmarkId = ? LIMIT 1`,
        ).get(seedId) as { pathId: string } | undefined
        id = step?.pathId
      }
      if (!id) {
        const latest = d.prepare(
          `SELECT id, title, status, version FROM LearningPath WHERE status='ready' ORDER BY updatedAt DESC LIMIT 5`,
        ).all() as Array<{ id: string; title: string; status: string; version: number }>
        return textResult(
          latest.map((p) => `- ${p.id}: ${p.title} (v${p.version}, ${p.status})`).join('\n') ||
            'Sin rutas',
        )
      }
      const pathRow = d.prepare(
        `SELECT * FROM LearningPath WHERE id = ?`,
      ).get(id) as Record<string, unknown> | undefined
      if (!pathRow) return textResult('Ruta no encontrada')
      const steps = d.prepare(
        `SELECT s.order, s.title, s.phase, s.reason, s.evidenceSource, s.bookmarkId, b.vaultPath
         FROM LearningPathStep s LEFT JOIN Bookmark b ON b.id = s.bookmarkId
         WHERE s.pathId = ? ORDER BY s."order" ASC`,
      ).all(id) as Array<Record<string, unknown>>
      const enr = d.prepare(
        `SELECT id, resumeStepOrder, masteryScore, status FROM LearningEnrollment WHERE pathId = ? AND status='active' LIMIT 1`,
      ).get(id) as Record<string, unknown> | undefined

      const lines = [
        `# ${pathRow.title}`,
        `- id: ${pathRow.id} v${pathRow.version} (${pathRow.status})`,
        `- mastery: ${enr?.masteryScore ?? 0} · resume step: ${enr?.resumeStepOrder ?? 1}`,
        ``,
        `## Pasos`,
        ...steps.map(
          (s) =>
            `${s.order}. [${s.phase}] ${s.title}\n   razón: ${s.reason ?? '—'}\n   evidencia: ${s.evidenceSource ?? '—'}\n   vault: ${s.vaultPath ?? '—'}`,
        ),
      ]
      return textResult(lines.join('\n'))
    },
  )

  server.tool(
    'midor_get_due_learning',
    'Repaso SRS y pasos pendientes de rutas activas.',
    {},
    async () => {
      const d = getDb()
      const cards = d.prepare(
        `SELECT c.id, c.front, c.dueAt, b.title FROM LearningCard c
         JOIN Bookmark b ON b.id = c.bookmarkId
         WHERE c.dueAt <= datetime('now') ORDER BY c.dueAt ASC LIMIT 20`,
      ).all() as Array<{ id: string; front: string; dueAt: string; title: string | null }>

      let pending: Array<Record<string, unknown>> = []
      if (tableExists(d, 'LearningEnrollment')) {
        pending = d.prepare(
          `SELECT e.id as enrollmentId, e.resumeStepOrder, p.title as pathTitle, p.id as pathId
           FROM LearningEnrollment e JOIN LearningPath p ON p.id = e.pathId
           WHERE e.status='active' AND p.status='ready' LIMIT 10`,
        ).all() as Array<Record<string, unknown>>
      }

      return textResult(
        [
          `## Tarjetas due (${cards.length})`,
          ...cards.map((c) => `- ${c.front.slice(0, 120)} ← ${c.title}`),
          ``,
          `## Rutas a continuar (${pending.length})`,
          ...pending.map((p) => `- ${p.pathTitle} (step ${p.resumeStepOrder}) id=${p.pathId}`),
        ].join('\n'),
      )
    },
  )

  server.tool(
    'midor_list_weeklies',
    'Lista ediciones del Semanario.',
    {},
    async () => {
      const d = getDb()
      if (!tableExists(d, 'WeeklyEdition')) return textResult('Sin tabla WeeklyEdition')
      const rows = d.prepare(
        `SELECT id, weekKey, version, title, headline, status, vaultPath, generatedAt
         FROM WeeklyEdition ORDER BY weekKey DESC, version DESC LIMIT 20`,
      ).all() as Array<Record<string, unknown>>
      return textResult(
        rows.map((r) => `- ${r.weekKey} v${r.version}: ${r.headline} [${r.status}] id=${r.id}`).join('\n') ||
          'Sin ediciones',
      )
    },
  )

  server.tool(
    'midor_read_weekly',
    'Lee una edición del Semanario por id o weekKey.',
    {
      id: z.string().optional(),
      weekKey: z.string().optional(),
    },
    async ({ id, weekKey }) => {
      const d = getDb()
      if (!tableExists(d, 'WeeklyEdition')) return textResult('Sin tabla WeeklyEdition')
      const ed = id
        ? (d.prepare(`SELECT * FROM WeeklyEdition WHERE id = ?`).get(id) as Record<string, unknown> | undefined)
        : (d.prepare(
            `SELECT * FROM WeeklyEdition WHERE weekKey = ? AND status='ready' ORDER BY version DESC LIMIT 1`,
          ).get(weekKey!) as Record<string, unknown> | undefined)
      if (!ed) return textResult('Edición no encontrada')

      const articles = d.prepare(
        `SELECT title, section, dek, bodyMd, whyItMatters FROM WeeklyArticle WHERE editionId = ? ORDER BY "order" ASC`,
      ).all(ed.id) as Array<Record<string, unknown>>

      let vaultExtra = ''
      const vault = resolveVaultPath()
      if (vault && ed.vaultPath) {
        const read = safeVaultRead(vault, String(ed.vaultPath))
        if (read.ok) vaultExtra = `\n\n## Vault Markdown\n${read.content.slice(0, 12000)}`
      }

      const body = [
        `# ${ed.title}`,
        `## ${ed.headline}`,
        ed.lede,
        `checksum: ${ed.checksum ?? '—'}`,
        ``,
        ...articles.map(
          (a) => `### [${a.section}] ${a.title}\n${a.dek ?? ''}\n\n${String(a.bodyMd).slice(0, 4000)}\n`,
        ),
        vaultExtra,
      ].join('\n')
      return textResult(body)
    },
  )

  server.tool(
    'midor_find_for_project',
    'Material del Second Brain útil para un proyecto descrito por Codex o Claude.',
    {
      project: z.string(),
      topics: z.array(z.string()).default([]),
      limit: z.number().min(1).max(20).default(10),
    },
    async ({ project, topics, limit }) => {
      const combined = [project, ...topics].join(' ')
      // Reuse search logic via internal call pattern
      const d = getDb()
      const keywords = combined
        .toLowerCase()
        .replace(/[^\w\sáéíóúñü]/gi, ' ')
        .split(/\s+/)
        .filter((w) => w.length > 2)
        .slice(0, 8)
      if (!keywords.length) return textResult('Proyecto sin keywords útiles')

      const clauses = keywords.map(() => `(text LIKE ? OR title LIKE ? OR IFNULL(semanticTags,'') LIKE ?)`)
      const params: string[] = []
      for (const k of keywords) {
        const p = `%${k}%`
        params.push(p, p, p)
      }
      const rows = d.prepare(
        `SELECT id, title, text, area, sourceType, vaultPath FROM Bookmark
         WHERE ${clauses.join(' OR ')}
         ORDER BY updatedAt DESC LIMIT ?`,
      ).all(...params, limit) as Array<Record<string, unknown>>

      if (!rows.length) return textResult(`Sin material para: ${project}`)
      return textResult(
        rows
          .map(
            (r) =>
              `### ${r.title}\n- id: ${r.id}\n- ${r.sourceType} / ${r.area ?? '—'}\n- ${String(r.text).slice(0, 300)}`,
          )
          .join('\n\n'),
      )
    },
  )

  server.tool(
    'midor_list_learning_paths',
    'Lista rutas de aprendizaje (ready/draft/error) con paginación.',
    {
      limit: z.number().min(1).max(MAX_ROWS).default(10),
      offset: z.number().min(0).default(0),
      status: z.string().optional(),
    },
    async ({ limit, offset, status }) => {
      const d = getDb()
      if (!tableExists(d, 'LearningPath')) {
        return textResult('Esquema de rutas no migrado (DB vacía o antigua)')
      }
      const lim = Math.min(MAX_ROWS, limit ?? 10)
      const off = offset ?? 0
      const rows = status
        ? (d.prepare(
            `SELECT id, title, status, version, familyKey, level, summary FROM LearningPath WHERE status = ? ORDER BY updatedAt DESC LIMIT ? OFFSET ?`,
          ).all(status, lim, off) as Array<Record<string, unknown>>)
        : (d.prepare(
            `SELECT id, title, status, version, familyKey, level, summary FROM LearningPath ORDER BY updatedAt DESC LIMIT ? OFFSET ?`,
          ).all(lim, off) as Array<Record<string, unknown>>)
      if (!rows.length) return textResult('Sin rutas de aprendizaje')
      return textResult(
        rows
          .map(
            (r) =>
              `- ${r.id}: ${r.title} (v${r.version}, ${r.status}, ${r.level})\n  ${String(r.summary ?? '').slice(0, 160)}`,
          )
          .join('\n'),
      )
    },
  )

  server.tool(
    'midor_taxonomy_provenance',
    'Explica procedencia y política de una recomendación OS Taxonomy (checksum, capas, nunca SIMCE/PAES como prereq).',
    {
      oaId: z.string().optional(),
      layer: z.string().optional(),
    },
    async ({ oaId, layer }) => {
      try {
        const { explainRecommendationProvenance, getTaxonomyStatus, explainFoundation } =
          await import('../os-taxonomy/adapter')
        const st = getTaxonomyStatus()
        const lines = [
          '# Taxonomy provenance',
          explainRecommendationProvenance({
            oaId,
            layer,
            checksum: st.available ? String(st.datasetVersion ?? '') : undefined,
          }),
          `status: ${JSON.stringify(st)}`,
        ]
        if (oaId && st.available) {
          const exp = await explainFoundation(oaId)
          lines.push('', '## Foundations', JSON.stringify(exp, null, 2))
        }
        return textResult(lines.join('\n'))
      } catch (e) {
        return textResult(
          `Taxonomy no disponible: ${e instanceof Error ? e.message : String(e)}`,
        )
      }
    },
  )

  // Health — no absolute secret paths in default output
  server.tool(
    'midor_health',
    'Self-test del servidor MCP Midor (sin secretos ni rutas sensibles completas).',
    {
      verbose: z.boolean().optional().describe('Si true, incluye basenames de db/vault'),
    },
    async ({ verbose }) => {
      try {
        let nodes = 0
        let dbOk = false
        try {
          const d = getDb()
          nodes = (d.prepare('SELECT COUNT(*) as n FROM Bookmark').get() as { n: number }).n
          dbOk = true
        } catch {
          dbOk = false
        }
        const vault = resolveVaultPath()
        const payload: Record<string, unknown> = {
          ok: dbOk || Boolean(vault),
          server: 'midor',
          version: '1.1.0',
          dbAvailable: dbOk,
          vaultConfigured: Boolean(vault),
          nodes,
          writeTools: false,
          legacyAlias: 'siftly→midor (compat name only, not product brand)',
        }
        if (verbose) {
          payload.dbBasename = path.basename(resolveDbPath())
          payload.vaultBasename = vault ? path.basename(vault) : null
        }
        return textResult(JSON.stringify(payload, null, 2))
      } catch (e) {
        return textResult(
          JSON.stringify({
            ok: false,
            error: e instanceof Error ? e.message : String(e),
          }),
        )
      }
    },
  )

  return server
}

export async function startMidorMcpStdio() {
  const server = createMidorServer()
  const transport = new StdioServerTransport()
  await server.connect(transport)
}
