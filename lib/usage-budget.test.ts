import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { UsageBudgetExceededError, usageLimit, utcUsageDay, validateReservation } from './usage-budget'

describe('durable usage budget contract', () => {
  it('uses conservative defaults and bounded positive overrides', () => {
    assert.equal(usageLimit('ai_requests', {}), 250)
    assert.equal(usageLimit('ai_output_tokens', { MIDOR_AI_DAILY_OUTPUT_TOKEN_LIMIT: '10000' }), 10_000)
    assert.equal(usageLimit('x_api_requests', { MIDOR_X_DAILY_REQUEST_LIMIT: '-1' }), 500)
    assert.equal(usageLimit('x_security_requests', {}), 10)
  })

  it('rejects zero, non-integer and oversized per-call reservations', () => {
    for (const units of [0, -1, 1.5, 8_193]) {
      assert.throws(() => validateReservation('ai_output_tokens', units), UsageBudgetExceededError)
    }
    assert.doesNotThrow(() => validateReservation('ai_output_tokens', 8_192))
    assert.doesNotThrow(() => validateReservation('ai_requests', 1))
    assert.throws(() => validateReservation('ai_requests', 2), UsageBudgetExceededError)
    assert.doesNotThrow(() => validateReservation('x_api_requests', 2))
    assert.throws(() => validateReservation('x_api_requests', 3), UsageBudgetExceededError)
  })

  it('keys durable counters by UTC day', () => {
    assert.equal(utcUsageDay(new Date('2026-09-01T23:59:59Z')), '2026-09-01')
    assert.equal(utcUsageDay(new Date('2026-09-02T00:00:00Z')), '2026-09-02')
  })
})
