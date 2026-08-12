/**
 * ISO week: seven days, Monday start (UTC).
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { fc, fcParams } from './fc-config'
import {
  isoWeekKeyFromDate,
  isIsoWeekPeriodValid,
  atMostOneReadyPerWeek,
} from '../../lib/weekly/generate'

describe('property: weekly ISO', () => {
  it('isoWeekKeyFromDate: 7 days, Monday start, stable weekKey format', () => {
    fc.assert(
      fc.property(
        fc.integer({
          min: Date.UTC(2015, 0, 1),
          max: Date.UTC(2035, 11, 31),
        }),
        (ms) => {
          const d = new Date(ms)
          const { weekKey, periodStart, periodEnd } = isoWeekKeyFromDate(d)
          assert.match(weekKey, /^\d{4}-W\d{2}$/)
          assert.equal(periodStart.getUTCDay(), 1, `expected Monday, got ${periodStart.toISOString()}`)
          assert.equal(periodEnd.getUTCDay(), 0, `expected Sunday end, got ${periodEnd.toISOString()}`)
          assert.equal(isIsoWeekPeriodValid(periodStart, periodEnd), true)

          // All days inside period share the same weekKey
          for (let i = 0; i < 7; i++) {
            const mid = new Date(periodStart)
            mid.setUTCDate(periodStart.getUTCDate() + i)
            mid.setUTCHours(12, 0, 0, 0)
            const k = isoWeekKeyFromDate(mid).weekKey
            assert.equal(k, weekKey, `day+${i} key mismatch`)
          }
          return true
        },
      ),
      fcParams(),
    )
  })

  it('same UTC calendar day always same weekKey', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: Date.UTC(2020, 0, 1), max: Date.UTC(2030, 0, 1) }),
        fc.integer({ min: 0, max: 23 }),
        fc.integer({ min: 0, max: 59 }),
        (dayMs, h, m) => {
          const base = new Date(dayMs)
          const a = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth(), base.getUTCDate(), h, m))
          const b = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth(), base.getUTCDate(), 23, 59, 59))
          assert.equal(isoWeekKeyFromDate(a).weekKey, isoWeekKeyFromDate(b).weekKey)
          return true
        },
      ),
      fcParams(),
    )
  })

  it('at most one ready edition per weekKey', () => {
    fc.assert(
      fc.property(
        fc.stringMatching(/^\d{4}-W\d{2}$/),
        fc.array(fc.constantFrom('ready', 'draft', 'error', 'archived'), { maxLength: 20 }),
        (weekKey, statuses) => {
          let editions: Array<{ weekKey: string; status: string }> = []
          for (const st of statuses) {
            if (st === 'ready') {
              editions = editions.map((e) =>
                e.weekKey === weekKey && e.status === 'ready'
                  ? { ...e, status: 'archived' }
                  : e,
              )
            }
            editions.push({ weekKey, status: st })
          }
          assert.equal(atMostOneReadyPerWeek(editions, weekKey), true)
          return true
        },
      ),
      fcParams(),
    )
  })
})
