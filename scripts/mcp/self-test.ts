#!/usr/bin/env npx tsx
/**
 * MCP self-test without full protocol: exercises safeVaultRead + DB queries.
 */
import fs from 'fs'
import { redactDiagnostic } from '../../lib/redact-diagnostic'
import path from 'path'
import os from 'os'
import Database from 'better-sqlite3'
import { safeVaultRead } from '../../lib/mcp/safe-path'

function assert(cond: unknown, msg: string) {
  if (!cond) throw new Error(msg)
}

async function main() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'midor-mcp-test-'))
  const vault = path.join(tmp, 'vault')
  fs.mkdirSync(path.join(vault, 'wiki'), { recursive: true })
  fs.writeFileSync(path.join(vault, 'wiki', 'note.md'), '# Hola\ncontenido de prueba\n')

  // path traversal denied
  const bad = safeVaultRead(vault, '../outside.md')
  assert(!bad.ok, 'traversal should fail')

  const good = safeVaultRead(vault, 'wiki/note.md')
  assert(good.ok && good.ok && good.content.includes('Hola'), 'read should work')

  // optional DB if provided
  const dbPath = process.env.MIDOR_DB_PATH
  if (dbPath && fs.existsSync(dbPath)) {
    const db = new Database(dbPath, { readonly: true })
    const n = (db.prepare('SELECT COUNT(*) as n FROM Bookmark').get() as { n: number }).n
    console.log(JSON.stringify({ ok: true, vaultRead: true, traversalBlocked: true, nodes: n }))
    db.close()
  } else {
    console.log(JSON.stringify({ ok: true, vaultRead: true, traversalBlocked: true, db: 'skipped' }))
  }
}

main().catch((e) => {
  console.error(redactDiagnostic(e))
  process.exit(1)
})
