#!/usr/bin/env npx tsx
/**
 * Smoke: open temp DB, exercise MCP tool handlers via createMidorServer internals
 * by reusing the same SQL paths as midor_search_nodes / midor_read_node.
 */
import fs from 'fs'
import os from 'os'
import path from 'path'
import Database from 'better-sqlite3'
import { safeVaultRead } from '../../lib/mcp/server'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'midor-mcp-proto-'))
const dbPath = path.join(tmp, 't.db')
const vault = path.join(tmp, 'vault')
fs.mkdirSync(path.join(vault, 'wiki'), { recursive: true })
fs.writeFileSync(path.join(vault, 'wiki', 'rag.md'), '# RAG\ncontenido vault\n')

const schema = fs.readFileSync(path.resolve('prisma/schema.full.sql'), 'utf8')
const db = new Database(dbPath)
db.exec(schema)
db.prepare(
  `INSERT INTO Bookmark (id, sourceId, sourceType, title, text, content, updatedAt, importedAt, source, vaultPath)
   VALUES ('b1', 'wiki/rag.md', 'concepto', 'Hello RAG', 'texto RAG vector', 'body', datetime('now'), datetime('now'), 'vault', 'wiki/rag.md')`,
).run()

const rows = db
  .prepare(
    `SELECT id, title, text FROM Bookmark WHERE text LIKE ? OR title LIKE ? LIMIT 10`,
  )
  .all('%RAG%', '%RAG%') as Array<{ id: string; title: string; text: string }>

if (!rows.length) {
  console.error('search failed')
  process.exit(1)
}

const read = db
  .prepare(`SELECT id, title, vaultPath, text FROM Bookmark WHERE id = ?`)
  .get(rows[0]!.id) as { id: string; title: string; vaultPath: string; text: string }

const vaultRead = safeVaultRead(vault, read.vaultPath)
if (!vaultRead.ok) {
  console.error('vault read failed', vaultRead)
  process.exit(1)
}

db.close()
console.log(
  JSON.stringify({
    ok: true,
    searchHits: rows.length,
    readId: read.id,
    vaultSnippet: vaultRead.content.slice(0, 40),
  }),
)
