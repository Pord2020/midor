/**
 * ISO week pure helpers (no Prisma / AI / vault).
 * Timezone policy: **UTC** (documentada en docs/ops/WEEKLY.md).
 */

/**
 * ISO-8601 week in **UTC**:
 * - weekKey: `YYYY-Www`
 * - periodStart: Monday 00:00:00.000 UTC
 * - periodEnd: Sunday 23:59:59.999 UTC
 * Handles week 53 and year boundaries via Thursday rule.
 */
export function isoWeekKeyFromDate(d = new Date()): {
  weekKey: string
  periodStart: Date
  periodEnd: Date
} {
  const utc = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()))
  const dayNum = utc.getUTCDay() || 7
  const thursday = new Date(utc)
  thursday.setUTCDate(utc.getUTCDate() + 4 - dayNum)
  const isoYear = thursday.getUTCFullYear()
  const yearStart = new Date(Date.UTC(isoYear, 0, 1))
  const weekNo = Math.ceil(((thursday.getTime() - yearStart.getTime()) / 86400000 + 1) / 7)
  const weekKey = `${isoYear}-W${String(weekNo).padStart(2, '0')}`

  const periodStart = new Date(utc)
  periodStart.setUTCDate(utc.getUTCDate() - (dayNum - 1))
  periodStart.setUTCHours(0, 0, 0, 0)
  const periodEnd = new Date(periodStart)
  periodEnd.setUTCDate(periodStart.getUTCDate() + 6)
  periodEnd.setUTCHours(23, 59, 59, 999)
  return { weekKey, periodStart, periodEnd }
}

/** Pure check: period is ~7 days and starts on Monday (UTC). */
export function isIsoWeekPeriodValid(periodStart: Date, periodEnd: Date): boolean {
  if (periodStart.getUTCDay() !== 1) return false
  const ms = periodEnd.getTime() - periodStart.getTime()
  const days = ms / 86_400_000
  return days >= 6.9 && days <= 7.0
}

/** At most one ready weekly edition per weekKey. */
export function atMostOneReadyPerWeek(
  editions: Array<{ weekKey: string; status: string }>,
  weekKey: string,
): boolean {
  return editions.filter((e) => e.weekKey === weekKey && e.status === 'ready').length <= 1
}
