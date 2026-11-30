#!/usr/bin/env npx tsx
import path from 'node:path'
import { createOperationalBackup } from '../lib/db/backup'
import { resolveDbPath } from '../lib/db/migrator'

interface Args {
  db?: string
  out?: string
  keep: number
  help: boolean
}

function usage(): string {
  return `Usage: npm run db:backup -- [--db PATH] [--out DIR] [--keep N]

Creates a verified SQLite snapshot and atomic manifest. Defaults:
  --db    DATABASE_URL or prisma/dev.db
  --out   <database-directory>/backups
  --keep  7
`
}

function parseArgs(argv: string[]): Args {
  const parsed: Args = { keep: 7, help: false }
  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index]
    if (arg === '--help' || arg === '-h') {
      parsed.help = true
      continue
    }
    if (arg === '--db' || arg === '--out' || arg === '--keep') {
      const value = argv[++index]
      if (!value) throw new Error(`Missing value for ${arg}`)
      if (arg === '--db') parsed.db = value
      if (arg === '--out') parsed.out = value
      if (arg === '--keep') parsed.keep = Number(value)
      continue
    }
    throw new Error(`Unknown argument: ${arg}`)
  }
  return parsed
}

try {
  const args = parseArgs(process.argv.slice(2))
  if (args.help) {
    process.stdout.write(usage())
    process.exit(0)
  }
  const dbPath = resolveDbPath(args.db)
  const backupDir = path.resolve(args.out ?? path.join(path.dirname(dbPath), 'backups'))
  const result = createOperationalBackup({ dbPath, backupDir, keep: args.keep })
  process.stdout.write(
    `${JSON.stringify(
      {
        status: 'ok',
        backupPath: result.backupPath,
        manifestPath: result.manifestPath,
        bytes: result.manifest.bytes,
        sha256: result.manifest.sha256,
        schemaVersion: result.manifest.schemaVersion,
        removed: result.removed.length,
      },
      null,
      2,
    )}\n`,
  )
} catch (error) {
  process.stderr.write(`[db:backup] ${(error as Error).message}\n`)
  process.exit(1)
}
