/**
 * Prepara vault + SQLite + appdata aislados para Playwright.
 * CJS-friendly (sin import.meta) — Playwright carga el config vía require.
 * No toca HOME del usuario ni el vault real.
 */
import fs from 'fs'
import path from 'path'
import Database from 'better-sqlite3'

export type E2eEnv = {
  root: string
  vaultPath: string
  dbPath: string
  databaseUrl: string
  appData: string
  port: number
}

const ROOT = path.join(process.cwd(), '.tmp', 'playwright-e2e')
const DOMAINS = ['ia', 'sistemas', 'educacion', 'producto', 'historia'] as const

export function e2ePaths(): E2eEnv {
  const port = Number(process.env.MIDOR_E2E_PORT || '3457')
  const vaultPath = path.join(ROOT, 'vault')
  const dbPath = path.join(ROOT, 'e2e.db')
  const appData = path.join(ROOT, 'appdata')
  return {
    root: ROOT,
    vaultPath,
    dbPath,
    databaseUrl: `file:${dbPath}`,
    appData,
    port,
  }
}

function seedSyntheticVault(root: string, count = 16): void {
  fs.mkdirSync(path.join(root, 'wiki'), { recursive: true })
  fs.mkdirSync(path.join(root, 'raw'), { recursive: true })
  fs.mkdirSync(path.join(root, 'wiki', 'learning', 'paths'), { recursive: true })
  fs.mkdirSync(path.join(root, 'wiki', 'semanario', '2026'), { recursive: true })

  for (let i = 0; i < count; i++) {
    const domain = DOMAINS[i % DOMAINS.length]!
    const slug = `${domain}-nota-${String(i + 1).padStart(2, '0')}`
    const title = `${domain.toUpperCase()}: concepto ${i + 1}`
    const body = `---
title: "${title}"
area: ${domain}
type: ${i % 3 === 0 ? 'concepto' : 'fuente'}
---

# ${title}

Resumen sintético del dominio **${domain}** para pruebas de Midor e2e.
`
    fs.writeFileSync(path.join(root, 'wiki', `${slug}.md`), body)
  }
}

function seedBookmarks(dbPath: string, vaultPath: string): void {
  const db = new Database(dbPath)
  const now = new Date().toISOString()
  const insert = db.prepare(`
    INSERT OR REPLACE INTO "Bookmark"
      (id, sourceId, sourceType, title, text, content, source, vaultPath, status, area, updatedAt, importedAt)
    VALUES
      (@id, @sourceId, @sourceType, @title, @text, @content, 'vault', @vaultPath, 'procesado', @area, @now, @now)
  `)

  const wikiDir = path.join(vaultPath, 'wiki')
  const files = fs.existsSync(wikiDir)
    ? fs.readdirSync(wikiDir).filter((f) => f.endsWith('.md')).slice(0, 16)
    : []

  const tx = db.transaction(() => {
    for (let i = 0; i < files.length; i++) {
      const file = files[i]!
      const rel = `wiki/${file}`
      const area = file.split('-')[0] || 'ia'
      insert.run({
        id: `e2e-node-${String(i + 1).padStart(3, '0')}`,
        sourceId: rel,
        sourceType: i % 3 === 0 ? 'concepto' : 'fuente',
        title: `E2E ${file.replace(/\.md$/, '')}`,
        text: `Resumen sintético e2e del nodo ${i + 1} (${area}).`,
        content: `Contenido de prueba e2e ${i + 1} para Midor Studio.`,
        vaultPath: rel,
        area,
        now,
      })
    }
    db.prepare(
      `INSERT OR REPLACE INTO "Setting" (key, value) VALUES ('e2e_harness', '1')`,
    ).run()
  })
  tx()
  db.close()
}

/**
 * Idempotent prepare: recreates .tmp/playwright-e2e each call unless MIDOR_E2E_KEEP=1
 * and artifacts already exist.
 */
export function prepareE2eEnv(): E2eEnv {
  const env = e2ePaths()

  if (process.env.MIDOR_E2E_KEEP === '1' && fs.existsSync(env.dbPath)) {
    return env
  }

  fs.rmSync(env.root, { recursive: true, force: true })
  fs.mkdirSync(env.vaultPath, { recursive: true })
  fs.mkdirSync(env.appData, { recursive: true })

  const cleanInstall = process.env.MIDOR_E2E_EMPTY === '1'
  if (!cleanInstall) seedSyntheticVault(env.vaultPath, 16)

  const schemaPath = path.join(process.cwd(), 'prisma', 'schema.full.sql')
  const sql = fs.readFileSync(schemaPath, 'utf8')
  const raw = new Database(env.dbPath)
  raw.exec(sql)
  raw.close()

  if (!cleanInstall) seedBookmarks(env.dbPath, env.vaultPath)

  fs.writeFileSync(
    path.join(env.root, 'env.json'),
    JSON.stringify(
      {
        MIDOR_VAULT_PATH: env.vaultPath,
        MIDOR_DB_PATH: env.dbPath,
        DATABASE_URL: env.databaseUrl,
        MIDOR_APP_DATA: env.appData,
        PORT: env.port,
      },
      null,
      2,
    ),
  )

  return env
}

export function teardownE2eEnv(): void {
  if (process.env.MIDOR_E2E_KEEP === '1') return
  try {
    fs.rmSync(ROOT, { recursive: true, force: true })
  } catch {
    /* best-effort */
  }
}
