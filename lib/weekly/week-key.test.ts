import { describe, it } from 'node:test'
import assert from 'node:assert/strict'

/** Mirror of iso week helper used by weekly generator (unit, no DB). */
function isoWeekKey(d: Date): string {
  const date = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()))
  const dayNum = date.getUTCDay() || 7
  date.setUTCDate(date.getUTCDate() + 4 - dayNum)
  const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1))
  const weekNo = Math.ceil(((date.getTime() - yearStart.getTime()) / 86400000 + 1) / 7)
  return `${date.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`
}

describe('week key', () => {
  it('formats ISO week keys', () => {
    const key = isoWeekKey(new Date('2026-08-11T12:00:00Z'))
    assert.match(key, /^2026-W\d{2}$/)
  })

  it('is stable for same calendar day', () => {
    const a = isoWeekKey(new Date('2026-08-11T01:00:00'))
    const b = isoWeekKey(new Date('2026-08-11T23:00:00'))
    assert.equal(a, b)
  })
})
