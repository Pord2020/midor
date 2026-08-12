/**
 * Isolated torture environment: tmp vault + tmp SQLite only.
 * Never touches real vault or prisma/dev.db.
 */
import fs from 'fs'
import os from 'os'
import path from 'path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'url'
import type Database from 'better-sqlite3'

const require = createRequire(import.meta.url)
const BetterSqlite3 = require('better-sqlite3') as typeof import('better-sqlite3')

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')

export type IsolatedEnv = {
  tmpRoot: string
  vaultPath: string
  dbPath: string
  appData: string
  taxonomyPath: string | null
  openDb: (opts?: { readonly?: boolean }) => Database.Database
  cleanup: () => void
  /** Absolute paths that are the only allowed write roots */
  allowedWriteRoots: string[]
}

export function projectRoot(): string {
  return ROOT
}

export function applySchema(dbPath: string): void {
  const sqlPath = path.join(ROOT, 'prisma/schema.full.sql')
  const sql = fs.readFileSync(sqlPath, 'utf8')
  const db = new BetterSqlite3(dbPath)
  try {
    db.pragma('journal_mode = WAL')
    db.pragma('synchronous = NORMAL')
    db.pragma('foreign_keys = ON')
    db.exec(sql)
  } finally {
    db.close()
  }
}

export function seedMinimalVault(vaultPath: string): void {
  fs.mkdirSync(path.join(vaultPath, 'wiki', 'learning', 'paths'), { recursive: true })
  fs.mkdirSync(path.join(vaultPath, 'wiki', 'semanario', '2026'), { recursive: true })
  fs.mkdirSync(path.join(vaultPath, 'raw'), { recursive: true })
  fs.writeFileSync(
    path.join(vaultPath, 'wiki', 'index.md'),
    '---\ntitle: Index\n---\n\n# Index sintético torture\n',
  )
}

/**
 * Create fully isolated env under os.tmpdir().
 * Sets process.env for prod modules that read DATABASE_URL / MIDOR_VAULT_PATH.
 * Call BEFORE dynamic-importing modules that bind prisma singleton.
 */
export function createIsolatedEnv(opts?: {
  label?: string
  setProcessEnv?: boolean
  copyTaxonomyFixture?: boolean
}): IsolatedEnv {
  const label = opts?.label ?? 'midor-torture'
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), `${label}-`))
  const vaultPath = path.join(tmpRoot, 'vault')
  const dbPath = path.join(tmpRoot, 'torture.db')
  const appData = path.join(tmpRoot, 'appdata')
  fs.mkdirSync(appData, { recursive: true })
  seedMinimalVault(vaultPath)
  applySchema(dbPath)

  let taxonomyPath: string | null = null
  if (opts?.copyTaxonomyFixture !== false) {
    const fixture = path.join(ROOT, 'tests/fixtures/os-taxonomy')
    if (fs.existsSync(path.join(fixture, 'data', 'manifest.json'))) {
      taxonomyPath = path.join(tmpRoot, 'os-taxonomy')
      copyDir(fixture, taxonomyPath)
    }
  }

  if (opts?.setProcessEnv !== false) {
    process.env.DATABASE_URL = `file:${dbPath}`
    process.env.MIDOR_DB_PATH = dbPath
    process.env.MIDOR_VAULT_PATH = vaultPath
    process.env.MIDOR_APP_DATA = appData
    process.env.MIDOR_STRICT_VAULT = '0'
    if (taxonomyPath) process.env.MIDOR_OS_TAXONOMY_PATH = taxonomyPath
    // Never leak real secrets into torture
    delete process.env.XAI_API_KEY
    delete process.env.OPENAI_API_KEY
    delete process.env.ANTHROPIC_API_KEY
    delete process.env.X_CLIENT_SECRET
    delete process.env.X_ACCESS_TOKEN
  }

  const openDb = (o?: { readonly?: boolean }) => {
    const db = new BetterSqlite3(dbPath, {
      readonly: Boolean(o?.readonly),
      fileMustExist: true,
    })
    if (!o?.readonly) {
      db.pragma('journal_mode = WAL')
      db.pragma('foreign_keys = ON')
      db.pragma('busy_timeout = 5000')
    } else {
      db.pragma('busy_timeout = 2000')
    }
    return db
  }

  const cleanup = () => {
    try {
      fs.rmSync(tmpRoot, { recursive: true, force: true })
    } catch {
      /* best effort */
    }
  }

  return {
    tmpRoot,
    vaultPath,
    dbPath,
    appData,
    taxonomyPath,
    openDb,
    cleanup,
    allowedWriteRoots: [tmpRoot],
  }
}

function copyDir(src: string, dest: string): void {
  fs.mkdirSync(dest, { recursive: true })
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, entry.name)
    const d = path.join(dest, entry.name)
    if (entry.isDirectory()) copyDir(s, d)
    else fs.copyFileSync(s, d)
  }
}

/** Generate deterministic-ish ids without cuid dep. */
let idSeq = 0
export function tortureId(prefix = 't'): string {
  idSeq += 1
  return `${prefix}_${Date.now().toString(36)}_${idSeq.toString(36)}_${Math.random().toString(36).slice(2, 8)}`
}

export function resetIdSeq(): void {
  idSeq = 0
}
