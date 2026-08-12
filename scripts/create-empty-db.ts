#!/usr/bin/env npx tsx
/**
 * Generate a reproducible clean 0.1.8 SQLite template (no personal data).
 *
 * Usage:
 *   npx tsx scripts/create-empty-db.ts
 *   npx tsx scripts/create-empty-db.ts --out prisma/empty.db
 *
 * Used by build-desktop when packaging desktop installs so we never depend on
 * a committed binary empty.db or copy dev.db by accident.
 */
import path from 'path'
import { fileURLToPath } from 'url'
import { createEmptyDb018 } from '../lib/db/migrator'
import { existsSync, statSync } from 'fs'
import BetterSqlite3 from 'better-sqlite3'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(__dirname, '..')

function parseOut(argv: string[]): string {
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--out' && argv[i + 1]) return path.resolve(argv[++i]!)
  }
  return path.join(repoRoot, 'prisma', 'empty.db')
}

const out = parseOut(process.argv.slice(2))
console.log(`[create-empty-db] writing ${out}`)
createEmptyDb018(out, repoRoot)

if (!existsSync(out) || statSync(out).size === 0) {
  console.error('[create-empty-db] failed: empty or missing file')
  process.exit(1)
}

const db = new BetterSqlite3(out, { readonly: true })
try {
  const ic = db.prepare('PRAGMA integrity_check').get() as {
    integrity_check: string
  }
  const fk = db.prepare('PRAGMA foreign_key_check').all() as unknown[]
  const tables = db
    .prepare(
      `SELECT COUNT(*) AS c FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'`,
    )
    .get() as { c: number }
  const bookmarks = db.prepare(`SELECT COUNT(*) AS c FROM Bookmark`).get() as {
    c: number
  }
  console.log(
    JSON.stringify(
      {
        path: out,
        bytes: statSync(out).size,
        integrity: ic.integrity_check,
        foreignKeyViolations: fk.length,
        tables: tables.c,
        bookmarks: bookmarks.c,
      },
      null,
      2,
    ),
  )
  if (ic.integrity_check !== 'ok' || fk.length > 0 || bookmarks.c !== 0) {
    process.exit(1)
  }
} finally {
  db.close()
}

console.log('[create-empty-db] OK')
