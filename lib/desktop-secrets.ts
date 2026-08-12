/**
 * Secrets persistence for Midor Desktop.
 *
 * Priority for API keys (highest first):
 * 1. Explicit override / Settings UI (SQLite Setting table)
 * 2. process.env (dev .env.local, or vars injected by Tauri)
 * 3. App-data secrets file (desktop): ~/Library/Application Support/…/secrets.env
 *
 * Never commit secrets. The .app bundle ships without keys; each user
 * configures their own (or migrates once from env → DB).
 */

import fs from 'fs'
import path from 'path'
import prisma from '@/lib/db'

const SECRET_KEYS = [
  'XAI_API_KEY',
  'GROK_API_KEY',
  'OPENAI_API_KEY',
  'ANTHROPIC_API_KEY',
  'GEMINI_API_KEY',
  'GEMINI_MODEL',
  'MIDOR_LLM_API_KEY',
  'MIDOR_LLM_BASE_URL',
  'MIDOR_LLM_PROVIDER',
  'MIDOR_LLM_MODEL',
  'XAI_MODEL',
  'MIDOR_VAULT_PATH',
] as const

/** Resolve desktop app-data dir (same layout Tauri uses). */
export function appDataDir(): string {
  if (process.env.MIDOR_APP_DATA) return process.env.MIDOR_APP_DATA
  const home = process.env.HOME || process.env.USERPROFILE || ''
  if (process.platform === 'darwin') {
    return path.join(home, 'Library', 'Application Support', 'studio.midor.desktop')
  }
  if (process.platform === 'win32') {
    return path.join(
      process.env.APPDATA || path.join(home, 'AppData', 'Roaming'),
      'studio.midor.desktop',
    )
  }
  return path.join(home, '.local', 'share', 'studio.midor.desktop')
}

export function secretsEnvPath(): string {
  return path.join(appDataDir(), 'secrets.env')
}

/** Parse KEY=VALUE lines (no export, simple quotes). */
export function parseEnvFile(content: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const raw of content.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line || line.startsWith('#')) continue
    const eq = line.indexOf('=')
    if (eq <= 0) continue
    const key = line.slice(0, eq).trim()
    let val = line.slice(eq + 1).trim()
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1)
    }
    out[key] = val
  }
  return out
}

/** Load secrets.env into process.env if keys are missing. */
export function loadSecretsFileIntoEnv(): void {
  try {
    const p = secretsEnvPath()
    if (!fs.existsSync(p)) return
    const parsed = parseEnvFile(fs.readFileSync(p, 'utf8'))
    for (const [k, v] of Object.entries(parsed)) {
      if (!v) continue
      if (!process.env[k] || process.env[k] === '') {
        process.env[k] = v
      }
    }
  } catch (e) {
    console.warn('[desktop-secrets] load failed:', e)
  }
}

/** Persist selected env keys to app-data secrets.env (desktop only). */
export function writeSecretsFile(updates: Record<string, string | undefined>): void {
  const dir = appDataDir()
  fs.mkdirSync(dir, { recursive: true })
  const p = secretsEnvPath()
  let existing: Record<string, string> = {}
  if (fs.existsSync(p)) {
    existing = parseEnvFile(fs.readFileSync(p, 'utf8'))
  }
  for (const [k, v] of Object.entries(updates)) {
    if (v === undefined || v === '') delete existing[k]
    else existing[k] = v
  }
  const body =
    '# Midor desktop secrets — local only, never commit\n' +
    Object.entries(existing)
      .map(([k, v]) => `${k}=${JSON.stringify(v)}`)
      .join('\n') +
    '\n'
  fs.writeFileSync(p, body, { mode: 0o600 })
}

const DB_KEY_MAP: Record<string, string> = {
  XAI_API_KEY: 'xaiApiKey',
  GROK_API_KEY: 'xaiApiKey',
  OPENAI_API_KEY: 'openaiApiKey',
  ANTHROPIC_API_KEY: 'anthropicApiKey',
  GEMINI_API_KEY: 'geminiApiKey',
}

/**
 * One-shot: if Setting table lacks API keys but env has them, copy into DB
 * so they survive restarts even without .env.local (desktop).
 */
export async function migrateEnvKeysToSettings(): Promise<void> {
  loadSecretsFileIntoEnv()
  try {
    for (const [envKey, settingKey] of Object.entries(DB_KEY_MAP)) {
      const envVal = process.env[envKey]?.trim()
      if (!envVal) continue
      const existing = await prisma.setting.findUnique({ where: { key: settingKey } })
      if (existing?.value) continue
      await prisma.setting.upsert({
        where: { key: settingKey },
        update: { value: envVal },
        create: { key: settingKey, value: envVal },
      })
      console.info(`[desktop-secrets] migrated ${envKey} → Setting.${settingKey}`)
    }
    // Provider hint
    if (process.env.XAI_API_KEY || process.env.GROK_API_KEY) {
      const p = await prisma.setting.findUnique({ where: { key: 'aiProvider' } })
      if (!p) {
        await prisma.setting.create({ data: { key: 'aiProvider', value: 'xai' } })
      }
    }
  } catch (e) {
    console.warn('[desktop-secrets] migrate failed:', e)
  }
}

/** Call once at server boot (instrumentation / first API hit). */
let _bootstrapped = false
export async function bootstrapDesktopSecrets(): Promise<void> {
  if (_bootstrapped) return
  _bootstrapped = true
  loadSecretsFileIntoEnv()
  await migrateEnvKeysToSettings()
}

export { SECRET_KEYS }
