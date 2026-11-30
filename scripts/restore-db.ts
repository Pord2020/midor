#!/usr/bin/env npx tsx
import { restoreOperationalBackup } from '../lib/db/backup'
import { resolveDbPath } from '../lib/db/migrator'

interface Args {
  db?: string
  manifest?: string
  confirmAppStopped: boolean
  help: boolean
}

function usage(): string {
  return `Usage: npm run db:restore -- --manifest PATH [--db PATH] --confirm-app-stopped

Validates manifest, size, SHA-256, SQLite integrity and schema before replacing
the target. Midor must remain fully stopped for the complete restore command.
`
}

function parseArgs(argv: string[]): Args {
  const parsed: Args = { confirmAppStopped: false, help: false }
  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index]
    if (arg === '--help' || arg === '-h') {
      parsed.help = true
      continue
    }
    if (arg === '--confirm-app-stopped') {
      parsed.confirmAppStopped = true
      continue
    }
    if (arg === '--db' || arg === '--manifest') {
      const value = argv[++index]
      if (!value) throw new Error(`Missing value for ${arg}`)
      if (arg === '--db') parsed.db = value
      if (arg === '--manifest') parsed.manifest = value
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
  if (!args.manifest) throw new Error('--manifest is required')
  const result = restoreOperationalBackup({
    dbPath: resolveDbPath(args.db),
    manifestPath: args.manifest,
    confirmAppStopped: args.confirmAppStopped,
  })
  process.stdout.write(
    `${JSON.stringify(
      {
        status: 'ok',
        dbPath: result.dbPath,
        manifestPath: result.manifestPath,
        bytes: result.bytes,
        sha256: result.sha256,
        schemaVersion: result.schemaVersion,
      },
      null,
      2,
    )}\n`,
  )
} catch (error) {
  process.stderr.write(`[db:restore] ${(error as Error).message}\n`)
  process.exit(1)
}
