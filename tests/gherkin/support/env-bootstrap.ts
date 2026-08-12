/**
 * MUST load before any @/lib/* import.
 * Creates synthetic vault + tmp SQLite with full schema.
 * Never touches real vault, .env.local, or production tokens.
 */
import fs from 'fs'
import os from 'os'
import path from 'path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { seedSyntheticVault } from '../../../scripts/synth/seed-vault'

const require = createRequire(import.meta.url)
const __dirname = path.dirname(fileURLToPath(import.meta.url))
export const REPO_ROOT = path.resolve(__dirname, '../../..')

export const gherkinPaths = {
  tmpRoot: '',
  vault: '',
  dbPath: '',
  appData: '',
  taxonomy: path.join(REPO_ROOT, 'tests/fixtures/os-taxonomy'),
  xFixtures: path.join(REPO_ROOT, 'tests/fixtures/x'),
}

// Scrub any real credentials from this process
for (const k of [
  'X_ACCESS_TOKEN',
  'X_REFRESH_TOKEN',
  'X_OAUTH_CLIENT_ID',
  'X_OAUTH_CLIENT_SECRET',
  'XAI_API_KEY',
  'OPENAI_API_KEY',
  'ANTHROPIC_API_KEY',
  'GROK_API_KEY',
  'GEMINI_API_KEY',
  'MIDOR_LLM_API_KEY',
]) {
  delete process.env[k]
}

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'midor-gherkin-'))
const vaultPath = path.join(tmpRoot, 'vault')
const dbPath = path.join(tmpRoot, 'test.db')
const appData = path.join(tmpRoot, 'appdata')

fs.mkdirSync(appData, { recursive: true })
seedSyntheticVault(vaultPath, 36)

process.env.MIDOR_VAULT_PATH = vaultPath
process.env.DATABASE_URL = `file:${dbPath}`
process.env.MIDOR_APP_DATA = appData
process.env.MIDOR_OS_TAXONOMY_PATH = gherkinPaths.taxonomy
process.env.MIDOR_DB_PATH = dbPath
// Force deterministic weekly / no real LLM
process.env.MIDOR_LLM_PROVIDER = 'none'
if (!process.env.NODE_ENV) {
  Object.assign(process.env, { NODE_ENV: 'test' })
}

const Database = require('better-sqlite3') as typeof import('better-sqlite3')
const sql = fs.readFileSync(path.join(REPO_ROOT, 'prisma/schema.full.sql'), 'utf8')
const raw = new Database(dbPath)
raw.exec(sql)
raw.close()

gherkinPaths.tmpRoot = tmpRoot
gherkinPaths.vault = vaultPath
gherkinPaths.dbPath = dbPath
gherkinPaths.appData = appData

export function cleanupGherkinEnv() {
  try {
    fs.rmSync(tmpRoot, { recursive: true, force: true })
  } catch {
    /* best effort */
  }
}
