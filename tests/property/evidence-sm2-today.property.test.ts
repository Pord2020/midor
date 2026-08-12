/**
 * Evidence/mastery in [0,1], SM-2 invariants, daily budget.
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { fc, fcParams } from './fc-config'
import {
  computeEvidenceScore,
  computeMasteryScore,
} from '../../lib/learning/progress'
import { applySm2Step, type Sm2CardState } from '../../lib/learning/sm2'
import { planDailyQueue, DEFAULT_CARD_MINUTES } from '../../lib/learning/today'

describe('property: evidence, SM-2, today budget', () => {
  it('computeEvidenceScore always in [0, 1]', () => {
    fc.assert(
      fc.property(
        fc.nat({ max: 50 }),
        fc.nat({ max: 50 }),
        fc.nat({ max: 50 }),
        fc.nat({ max: 50 }),
        fc.constantFrom('not_started', 'in_progress', 'lesson_done', 'quiz_passed', 'mastered'),
        fc.boolean(),
        fc.boolean(),
        (ld, lt, qc, qt, status, hasReflection, hasApplication) => {
          const score = computeEvidenceScore({
            lessonsDone: ld,
            lessonsTotal: lt,
            quizCorrect: qc,
            quizTotal: qt,
            status,
            hasReflection,
            hasApplication,
          })
          assert.ok(score >= 0 && score <= 1, `score=${score}`)
          return true
        },
      ),
      fcParams(),
    )
  })

  it('computeMasteryScore always in [0, 1]', () => {
    fc.assert(
      fc.property(
        fc.array(fc.double({ min: -2, max: 3, noNaN: true }), { maxLength: 40 }),
        (scores) => {
          const m = computeMasteryScore(scores)
          assert.ok(m >= 0 && m <= 1, `mastery=${m}`)
          if (!scores.length) assert.equal(m, 0)
          return true
        },
      ),
      fcParams(),
    )
  })

  it('SM-2 preserves ease≥1.3, non-neg interval/reps, quality clamp', () => {
    const stateArb = fc.record({
      easeFactor: fc.double({ min: 1.3, max: 3.5, noNaN: true }),
      intervalDays: fc.nat({ max: 365 }),
      repetitions: fc.nat({ max: 40 }),
    })

    fc.assert(
      fc.property(
        stateArb,
        fc.double({ min: -10, max: 20, noNaN: true }),
        fc.integer({ min: 0, max: 20 }),
        (state: Sm2CardState, quality: number, extraReviews: number) => {
          const now = new Date('2026-08-11T12:00:00Z')
          let cur: Sm2CardState = { ...state }
          for (let i = 0; i < 1 + (extraReviews % 5); i++) {
            const next = applySm2Step(cur, quality, now)
            assert.ok(next.easeFactor >= 1.3 - 1e-9, `ease=${next.easeFactor}`)
            assert.ok(next.intervalDays >= 0)
            assert.ok(next.repetitions >= 0)
            assert.ok(next.quality >= 0 && next.quality <= 5)
            assert.ok(next.dueAt instanceof Date)
            if (next.quality < 3) {
              assert.equal(next.repetitions, 0)
              assert.equal(next.intervalDays, 0)
            } else {
              assert.ok(next.repetitions === cur.repetitions + 1)
            }
            cur = {
              easeFactor: next.easeFactor,
              intervalDays: next.intervalDays,
              repetitions: next.repetitions,
            }
          }
          return true
        },
      ),
      fcParams(),
    )
  })

  it('planDailyQueue never exceeds budget', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 500 }),
        fc.nat({ max: 80 }),
        fc.array(fc.integer({ min: 1, max: 120 }), { maxLength: 30 }),
        (budgetRaw, cardCount, stepCosts) => {
          const plan = planDailyQueue({
            minutesBudget: budgetRaw,
            cardCount,
            stepCosts,
          })
          assert.ok(plan.minutesBudget >= 5 && plan.minutesBudget <= 240)
          assert.ok(plan.minutesPlanned <= plan.minutesBudget)
          assert.ok(plan.minutesRemaining >= 0)
          assert.equal(plan.minutesPlanned + plan.minutesRemaining, plan.minutesBudget)
          assert.ok(plan.plannedCards * DEFAULT_CARD_MINUTES <= plan.minutesBudget)
          assert.ok(plan.plannedCards <= cardCount)
          assert.ok(plan.plannedSteps <= stepCosts.length)
          return true
        },
      ),
      fcParams(),
    )
  })
})
