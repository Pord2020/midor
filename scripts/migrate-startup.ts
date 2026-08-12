#!/usr/bin/env npx tsx
/**
 * CLI: run Midor SQLite migrator (0.1.7 → 0.1.8) once.
 *
 * Usage:
 *   npx tsx scripts/migrate-startup.ts
 *   DATABASE_URL=file:./prisma/dev.db npx tsx scripts/migrate-startup.ts
 *   npx tsx scripts/migrate-startup.ts --db /path/to.db
 *
 * Does NOT run `prisma migrate deploy` (legacy Siftly history is unsafe on Midor DBs).
 * Rollback: restore the `.pre-0.1.8.*.bak` file created next to the DB (see report).
 */
import path from 'path'
import { fileURLToPath } from 'url'
import { migrateDatabase } from '../lib/db/migrator'
import { readFileSync, existsSync } from 'fs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(__dirname, '..')

function parseArgs(argv: string[]): { dbPath?: string; help?: boolean } {
  const out: { dbPath?: string; help?: boolean } = {}
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--help' || a === '-h') out.help = true
    else if (a === '--db' && argv[i + 1]) {
      out.dbPath = path.resolve(argv[++i]!)
    }
  }
  return out
}

function appVersion(): string {
  try {
    const pkg = JSON.parse(
      readFileSync(path.join(repoRoot, 'package.json'), 'utf8'),
    ) as { version?: string }
    return pkg.version ?? '0.1.8'
  } catch {
    return '0.1.8'
  }
}

const args = parseArgs(process.argv.slice(2))
if (args.help) {
  console.log(`Usage: npx tsx scripts/migrate-startup.ts [--db path]

Environment:
  DATABASE_URL   file:… path to SQLite (default prisma/dev.db)
  MIDOR_SKIP_MIGRATE=1  no-op exit 0

Rollback:
  Copy the verified backup path printed as backupPath over the live DB,
  then remove any *.migrate-in-progress.json next to the DB.
`)
  process.exit(0)
}

if (process.env.MIDOR_SKIP_MIGRATE === '1') {
  console.log('[migrate-startup] MIDOR_SKIP_MIGRATE=1 — skip')
  process.exit(0)
}

const report = migrateDatabase({
  dbPath: args.dbPath,
  repoRoot,
  appVersion: appVersion(),
  silent: false,
})

console.log(
  JSON.stringify(
    {
      status: report.status,
      fromVersion: report.fromVersion,
      toVersion: report.toVersion,
      dbPath: report.dbPath,
      backupPath: report.backupPath,
      integrityOk: report.integrityOk,
      foreignKeyViolations: report.foreignKeyViolations,
      beforeCounts: report.before.counts,
      afterCounts: report.after.counts,
      countsHashBefore: report.before.countsHash,
      countsHashAfter: report.after.countsHash,
      durationMs: report.durationMs,
      notes: report.notes,
    },
    null,
    2,
  ),
)

if (!report.integrityOk || report.foreignKeyViolations > 0) {
  process.exit(1)
}

// Sanity: schema.full present for bootstrap path
if (!existsSync(path.join(repoRoot, 'prisma', 'schema.full.sql'))) {
  console.warn('[migrate-startup] warning: prisma/schema.full.sql missing')
}

process.exit(0)
