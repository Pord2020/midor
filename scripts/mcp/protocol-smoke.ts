#!/usr/bin/env npx tsx
/** Real stdio MCP contract smoke against a disposable SQLite database. */
import fs from 'fs'
import os from 'os'
import path from 'path'
import Database from 'better-sqlite3'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { redactDiagnostic } from '../../lib/redact-diagnostic'

async function main() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'midor-mcp-protocol-'))
  const dbPath = path.join(tmp, 'test.db')
  let client: Client | null = null
  try {
  const db = new Database(dbPath)
  db.exec(fs.readFileSync(path.resolve('prisma/schema.full.sql'), 'utf8'))
  db.prepare(
    `INSERT INTO Bookmark (id, sourceId, sourceType, title, text, content, updatedAt, importedAt, source, vaultPath)
     VALUES ('b1', 'wiki/rag.md', 'concepto', 'Hello RAG', 'texto RAG vector', 'body', datetime('now'), datetime('now'), 'vault', 'wiki/rag.md')`,
  ).run()
  db.close()

  const env = Object.fromEntries(
    Object.entries(process.env).filter((entry): entry is [string, string] => typeof entry[1] === 'string'),
  )
  env.MIDOR_DB_PATH = dbPath
  delete env.MIDOR_VAULT_PATH

  const transport = new StdioClientTransport({
    command: path.resolve('node_modules/.bin/tsx'),
    args: [path.resolve('scripts/mcp/midor-mcp.ts')],
    env,
  })
  client = new Client({ name: 'midor-protocol-smoke', version: '1.0.0' })
  await client.connect(transport)

  const tools = await client.listTools()
  const health = await client.callTool({ name: 'midor_health', arguments: { verbose: false } })
  const names = tools.tools.map((tool) => tool.name)
  if (!names.includes('midor_health') || !names.includes('midor_search_nodes')) {
    throw new Error(`tools/list incompleto: ${names.join(', ')}`)
  }
  const healthContent = Array.isArray((health as { content?: unknown }).content)
    ? ((health as { content: Array<{ type?: string; text?: string }> }).content)
    : []
  const healthText = healthContent
    .filter((item) => item.type === 'text')
    .map((item) => item.text ?? '')
    .join('\n')
  if (!healthText.includes('"ok": true') || !healthText.includes('"writeTools": false')) {
    throw new Error(`midor_health inválido: ${healthText}`)
  }

  console.log(JSON.stringify({ ok: true, protocol: 'stdio', toolCount: names.length }))
  } finally {
    if (client) await client.close().catch(() => {})
    fs.rmSync(tmp, { recursive: true, force: true })
  }
}

main().catch((error) => {
  console.error(redactDiagnostic(error))
  process.exit(1)
})
