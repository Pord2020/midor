import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { atMostOneReadyPerWeek, isIsoWeekPeriodValid, isoWeekKeyFromDate } from './week-key'

describe('week key (production isoWeekKeyFromDate)', () => {
  it('formats ISO week keys', () => {
    const { weekKey } = isoWeekKeyFromDate(new Date('2026-08-11T12:00:00Z'))
    assert.match(weekKey, /^2026-W\d{2}$/)
  })

  it('is stable for same calendar day (UTC)', () => {
    const a = isoWeekKeyFromDate(new Date('2026-08-11T01:00:00Z'))
    const b = isoWeekKeyFromDate(new Date('2026-08-11T23:00:00Z'))
    assert.equal(a.weekKey, b.weekKey)
    assert.equal(a.periodStart.getTime(), b.periodStart.getTime())
  })

  it('period is Monday 00:00 UTC through Sunday 23:59:59.999 UTC (7 days)', () => {
    // 2026-08-11 is a Tuesday UTC
    const { weekKey, periodStart, periodEnd } = isoWeekKeyFromDate(
      new Date('2026-08-11T15:00:00Z'),
    )
    assert.equal(weekKey, '2026-W33')
    assert.equal(periodStart.getUTCDay(), 1) // Monday
    assert.equal(periodStart.getUTCHours(), 0)
    assert.equal(periodStart.getUTCMinutes(), 0)
    assert.equal(periodEnd.getUTCDay(), 0) // Sunday
    assert.equal(periodEnd.getUTCHours(), 23)
    assert.equal(periodEnd.getUTCMilliseconds(), 999)
    const span = periodEnd.getTime() - periodStart.getTime()
    // Exactly 7 days minus 1ms → almost 7*86400000
    assert.ok(span >= 6 * 86400000 && span < 7 * 86400000)
    assert.equal(periodStart.toISOString().slice(0, 10), '2026-08-10')
    assert.equal(periodEnd.toISOString().slice(0, 10), '2026-08-16')
  })

  it('handles ISO week 53 year boundary', () => {
    // 2020-12-31 is Thursday → ISO week 53 of 2020
    const d = isoWeekKeyFromDate(new Date('2020-12-31T12:00:00Z'))
    assert.equal(d.weekKey, '2020-W53')
    assert.equal(d.periodStart.getUTCDay(), 1)
    // 2021-01-01 is Friday → still week 53 of 2020
    const jan1 = isoWeekKeyFromDate(new Date('2021-01-01T12:00:00Z'))
    assert.equal(jan1.weekKey, '2020-W53')
  })

  it('Monday starts a new ISO week', () => {
    const sun = isoWeekKeyFromDate(new Date('2026-08-09T12:00:00Z')) // Sun W32
    const mon = isoWeekKeyFromDate(new Date('2026-08-10T12:00:00Z')) // Mon W33
    assert.notEqual(sun.weekKey, mon.weekKey)
    assert.equal(mon.periodStart.toISOString().slice(0, 10), '2026-08-10')
  })

  it('isIsoWeekPeriodValid rejects non-Monday and short windows', () => {
    const mon = new Date(Date.UTC(2026, 7, 10, 0, 0, 0, 0))
    const sun = new Date(Date.UTC(2026, 7, 16, 23, 59, 59, 999))
    assert.equal(isIsoWeekPeriodValid(mon, sun), true)
    const tue = new Date(Date.UTC(2026, 7, 11, 0, 0, 0, 0))
    assert.equal(isIsoWeekPeriodValid(tue, sun), false)
    const shortEnd = new Date(Date.UTC(2026, 7, 11, 0, 0, 0, 0))
    assert.equal(isIsoWeekPeriodValid(mon, shortEnd), false)
  })

  it('atMostOneReadyPerWeek', () => {
    assert.equal(
      atMostOneReadyPerWeek(
        [
          { weekKey: '2026-W33', status: 'ready' },
          { weekKey: '2026-W33', status: 'ready' },
        ],
        '2026-W33',
      ),
      false,
    )
    assert.equal(
      atMostOneReadyPerWeek(
        [
          { weekKey: '2026-W33', status: 'ready' },
          { weekKey: '2026-W33', status: 'superseded' },
        ],
        '2026-W33',
      ),
      true,
    )
  })
})
