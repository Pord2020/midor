/**
 * Importa la implementación real isoWeekKeyFromDate (no mirror del unit test).
 * Refuerza bordes de semana ISO para mutación futura de lib/weekly/generate.ts.
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { isoWeekKeyFromDate } from '../../lib/weekly/generate'

describe('mutation: isoWeekKeyFromDate (real module)', () => {
  it('known ISO week: 2026-08-11 is 2026-W33', () => {
    const { weekKey } = isoWeekKeyFromDate(new Date('2026-08-11T12:00:00Z'))
    assert.equal(weekKey, '2026-W33')
  })

  it('year boundary: 2026-01-01 is still 2026 week or 2025-W53 depending on Thursday rule', () => {
    const { weekKey } = isoWeekKeyFromDate(new Date('2026-01-01T12:00:00Z'))
    assert.match(weekKey, /^\d{4}-W\d{2}$/)
    // 2026-01-01 is Thursday → ISO week 1 of 2026
    assert.equal(weekKey, '2026-W01')
  })

  it('period window is 7 calendar days ending on as-of day local end', () => {
    const asOf = new Date('2026-08-11T15:30:00')
    const { periodStart, periodEnd } = isoWeekKeyFromDate(asOf)
    assert.ok(periodEnd.getTime() >= periodStart.getTime())
    const dayMs = 24 * 60 * 60 * 1000
    const span = periodEnd.getTime() - periodStart.getTime()
    // ~6d 23:59:59.999
    assert.ok(span > 6 * dayMs && span < 7 * dayMs)
  })

  it('same UTC calendar day → same weekKey', () => {
    const a = isoWeekKeyFromDate(new Date('2026-03-15T00:30:00Z'))
    const b = isoWeekKeyFromDate(new Date('2026-03-15T23:30:00Z'))
    assert.equal(a.weekKey, b.weekKey)
  })
})
