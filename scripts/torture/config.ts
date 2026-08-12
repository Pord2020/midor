/**
 * Torture scale config. Default light for CI; full for local heavy runs.
 * MIDOR_TORTURE=light|full
 */

export type TortureMode = 'light' | 'full'

export type ScaleConfig = {
  mode: TortureMode
  bookmarks: number
  cards: number
  paths: number
  weeklies: number
  concurrentReaders: number
  concurrentWriters: number
  concurrentPathBuilders: number
  concurrentWeeklies: number
  progressWorkers: number
  progressActionsPerWorker: number
  flakeRuns: number
  /** Soft wall for seed (ms); used only for metrics, not hard abort */
  seedBudgetMs: number
}

const LIGHT: ScaleConfig = {
  mode: 'light',
  bookmarks: 1_000,
  cards: 100,
  paths: 50,
  weeklies: 8,
  concurrentReaders: 8,
  concurrentWriters: 4,
  concurrentPathBuilders: 6,
  concurrentWeeklies: 4,
  progressWorkers: 6,
  progressActionsPerWorker: 40,
  flakeRuns: 20,
  seedBudgetMs: 30_000,
}

const FULL: ScaleConfig = {
  mode: 'full',
  bookmarks: 100_000,
  cards: 10_000,
  paths: 1_000,
  weeklies: 104,
  concurrentReaders: 16,
  concurrentWriters: 8,
  concurrentPathBuilders: 12,
  concurrentWeeklies: 8,
  progressWorkers: 12,
  progressActionsPerWorker: 80,
  flakeRuns: 20,
  seedBudgetMs: 300_000,
}

export function getTortureMode(): TortureMode {
  const raw = (process.env.MIDOR_TORTURE ?? 'light').toLowerCase()
  return raw === 'full' ? 'full' : 'light'
}

export function getScaleConfig(mode = getTortureMode()): ScaleConfig {
  return mode === 'full' ? { ...FULL } : { ...LIGHT }
}

/** Forbidden substrings that must never appear in harness stdout/logs. */
export const SECRET_PATTERNS = [
  /sk-[a-zA-Z0-9]{20,}/,
  /xai-[a-zA-Z0-9]{20,}/,
  /Bearer\s+[A-Za-z0-9\-._~+/]+=*/i,
  /api[_-]?key\s*[:=]\s*['"]?[A-Za-z0-9\-_]{16,}/i,
  /password\s*[:=]\s*\S+/i,
  /refresh_token\s*[:=]\s*\S+/i,
]
