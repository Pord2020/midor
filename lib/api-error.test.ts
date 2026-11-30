import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { internalApiError, redactDiagnostic } from './api-error'
import { UsageBudgetExceededError } from './usage-budget'

describe('public API error boundary', () => {
  it('redacts secrets and absolute local paths from diagnostics', () => {
    const text = redactDiagnostic(new Error('token=abc123 API_KEY: sk-secret /Users/alice/vault/private.md'))
    assert.equal(text.includes('abc123'), false)
    assert.equal(text.includes('sk-secret'), false)
    assert.equal(text.includes('/Users/alice'), false)
    assert.match(text, /REDACTED/)
  })

  it('returns bounded public copy plus a correlation id', async () => {
    const original = console.error
    console.error = () => {}
    try {
      const response = internalApiError('test', new Error('password=hunter2 /private/db'))
      const body = await response.json() as Record<string, unknown>
      assert.equal(response.status, 500)
      assert.equal(body.code, 'internal_error')
      assert.equal(typeof body.correlationId, 'string')
      assert.equal(JSON.stringify(body).includes('hunter2'), false)
      assert.equal(JSON.stringify(body).includes('/private/db'), false)
    } finally {
      console.error = original
    }
  })

  it('returns an actionable 429 without exposing provider diagnostics when a budget is exhausted', async () => {
    const original = console.error
    console.error = () => {}
    try {
      const response = internalApiError(
        'test-budget',
        new UsageBudgetExceededError('ai_requests', 250, 250),
      )
      const body = await response.json() as Record<string, unknown>
      assert.equal(response.status, 429)
      assert.equal(response.headers.get('retry-after'), '3600')
      assert.equal(body.code, 'usage_budget_exceeded')
      assert.equal(body.kind, 'ai_requests')
      assert.equal(body.limit, 250)
      assert.equal('used' in body, false)
    } finally {
      console.error = original
    }
  })
})
