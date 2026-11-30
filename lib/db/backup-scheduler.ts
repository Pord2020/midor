import fs from 'node:fs'
import path from 'node:path'
import { createOperationalBackup } from './backup'

const DAY_MS = 24 * 60 * 60 * 1000
let scheduled = false

function hasRecentManifest(backupDir: string, nowMs: number, intervalMs: number): boolean {
  try {
    return fs.readdirSync(backupDir)
      .filter((name) => name.endsWith('.manifest.json'))
      .some((name) => nowMs - fs.statSync(path.join(backupDir, name)).mtimeMs < intervalMs)
  } catch {
    return false
  }
}

export function runAutomaticBackup(input: {
  dbPath: string
  backupDir: string
  keep?: number
  intervalMs?: number
  nowMs?: number
}): boolean {
  const intervalMs = input.intervalMs ?? DAY_MS
  const nowMs = input.nowMs ?? Date.now()
  if (hasRecentManifest(input.backupDir, nowMs, intervalMs)) return false
  createOperationalBackup({ dbPath: input.dbPath, backupDir: input.backupDir, keep: input.keep ?? 14 })
  return true
}

export function scheduleAutomaticBackups(input: {
  dbPath: string
  backupDir: string
  keep?: number
  intervalMs?: number
}): void {
  if (scheduled || process.env.MIDOR_DISABLE_AUTOMATIC_BACKUP === '1') return
  scheduled = true
  const intervalMs = input.intervalMs ?? DAY_MS
  const run = () => {
    try {
      const created = runAutomaticBackup({ ...input, intervalMs })
      if (created) console.info('[backup] automatic SQLite snapshot verified')
    } catch (error) {
      console.error(`[backup] automatic snapshot failed: ${error instanceof Error ? error.name : 'unknown'}`)
    }
  }
  run()
  const timer = setInterval(run, intervalMs)
  timer.unref()
}
