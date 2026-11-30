/**
 * Secrets persistence for Midor Desktop.
 *
 * Source of truth for credentials:
 * 1. process.env (deployment secret / current process mirror)
 * 2. App-data secrets file with mode 0600 (desktop BYOK)
 *
 * Never commit secrets. The .app bundle ships without keys; each user
 * configures their own. SQLite is deliberately not a secret store because DB
 * snapshots are portable and routinely backed up.
 */

import fs from 'fs'
import path from 'path'
import prisma from '@/lib/db'
import type { ConfiguredAIProvider } from '@/lib/provider-config'
import { redactDiagnostic } from '@/lib/redact-diagnostic'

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
    console.warn(`[desktop-secrets] load failed ${redactDiagnostic(e)}`)
  }
}

/** Persist selected env keys to app-data secrets.env (mode 0600). */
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
  fs.chmodSync(p, 0o600)
}

const LEGACY_SECRET_SETTINGS: Record<string, readonly string[]> = {
  xaiApiKey: ['XAI_API_KEY'],
  openaiApiKey: ['OPENAI_API_KEY'],
  anthropicApiKey: ['ANTHROPIC_API_KEY'],
  geminiApiKey: ['GEMINI_API_KEY'],
  x_oauth_client_id: ['X_OAUTH_CLIENT_ID'],
  x_oauth_client_secret: ['X_OAUTH_CLIENT_SECRET'],
}

export function readSecret(...envKeys: string[]): string | undefined {
  loadSecretsFileIntoEnv()
  for (const key of envKeys) {
    const value = process.env[key]?.trim()
    if (value) return value
  }
  return undefined
}

export function readProviderSecret(provider: ConfiguredAIProvider): string | undefined {
  switch (provider) {
    case 'anthropic': return readSecret('ANTHROPIC_API_KEY')
    case 'openai': return readSecret('OPENAI_API_KEY')
    case 'xai': return readSecret('XAI_API_KEY', 'GROK_API_KEY')
    case 'gemini': return readSecret('GEMINI_API_KEY')
  }
}

export function persistSecret(envKey: string, value: string | undefined): void {
  const trimmed = value?.trim()
  writeSecretsFile({ [envKey]: trimmed })
  if (trimmed) process.env[envKey] = trimmed
  else delete process.env[envKey]
}

/**
 * One-shot copy → verify → delete migration from legacy SQLite secrets.
 * If persistence or verification fails, the DB row remains and boot fails
 * closed instead of silently losing credentials.
 */
export async function migrateLegacySettingsSecrets(): Promise<number> {
  loadSecretsFileIntoEnv()
  let migrated = 0
  for (const [settingKey, envKeys] of Object.entries(LEGACY_SECRET_SETTINGS)) {
    const existing = await prisma.setting.findUnique({ where: { key: settingKey } })
    if (!existing?.value?.trim()) continue
    const target = envKeys[0]!
    if (!readSecret(...envKeys)) persistSecret(target, existing.value)
    if (readSecret(...envKeys) !== existing.value.trim()) {
      throw new Error(`No se pudo verificar la migración segura de ${settingKey}`)
    }
    await prisma.setting.delete({ where: { key: settingKey } })
    migrated += 1
  }
  return migrated
}

/** Call once at server boot (instrumentation / first API hit). */
let _bootstrapped = false
export async function bootstrapDesktopSecrets(): Promise<void> {
  if (_bootstrapped) return
  loadSecretsFileIntoEnv()
  const migrated = await migrateLegacySettingsSecrets()
  _bootstrapped = true
  if (migrated > 0) console.info(`[desktop-secrets] migrated ${migrated} legacy secret setting(s) out of SQLite`)
}

export { SECRET_KEYS }
