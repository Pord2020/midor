/**
 * Minimal product instrumentation — counters in SQLite Settings.
 * Keys: metric:<name>
 */
import prisma from '@/lib/db'

const PREFIX = 'metric:'

export type MetricName =
  | 'ask_count'
  | 'sync_count'
  | 'ingest_count'
  | 'feed_deepen_count'
  | 'feed_pass_count'
  | 'path_infer_count'
  | 'universe_views'

export async function incrMetric(name: MetricName, by = 1): Promise<number> {
  const key = PREFIX + name
  try {
    const increment = Number.isFinite(by) ? Math.trunc(by) : 1
    await prisma.$executeRaw`
      INSERT INTO "Setting" ("key", "value") VALUES (${key}, ${String(increment)})
      ON CONFLICT("key") DO UPDATE SET "value" = CAST(COALESCE("value", '0') AS INTEGER) + ${increment}
    `
    const row = await prisma.setting.findUnique({ where: { key } })
    return parseInt(row?.value ?? '0', 10) || 0
  } catch {
    return 0
  }
}

export async function getMetrics(): Promise<Record<string, number>> {
  const rows = await prisma.setting.findMany({
    where: { key: { startsWith: PREFIX } },
  })
  const out: Record<string, number> = {}
  for (const r of rows) {
    out[r.key.slice(PREFIX.length)] = parseInt(r.value, 10) || 0
  }
  return out
}

export async function getProductPulse() {
  const [metrics, pending, lastSync, totalNodes, needsSync] = await Promise.all([
    getMetrics(),
    prisma.bookmark.count({
      where: {
        source: 'vault',
        // Only true stubs (not full notes with "por ver")
        status: 'por procesar',
      },
    }),
    prisma.setting.findUnique({ where: { key: 'lastVaultSync' } }),
    prisma.bookmark.count({ where: { source: 'vault' } }),
    prisma.setting.findUnique({ where: { key: 'needsSync' } }),
  ])

  return {
    metrics,
    pendingProcess: pending,
    totalNodes,
    lastVaultSync: lastSync?.value ?? null,
    needsSync: needsSync?.value === '1',
  }
}
