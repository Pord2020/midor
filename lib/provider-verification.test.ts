import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { AIClient } from './ai-client'
import {
  classifyProviderError,
  createCandidateProviderClient,
  verifyProviderCandidate,
} from './provider-verification'

describe('provider candidate verification', () => {
  it('uses the candidate key against each provider official endpoint', () => {
    const providers = ['openai', 'anthropic', 'xai', 'gemini'] as const
    for (const provider of providers) {
      const client = createCandidateProviderClient({ provider, key: `synthetic-${provider}` })
      assert.equal(client.provider, provider)
    }
  })

  it('propagates cancellation to the exact candidate client', async () => {
    const controller = new AbortController()
    let receivedSignal: AbortSignal | undefined
    const client: AIClient = {
      provider: 'gemini',
      async createMessage(params) {
        receivedSignal = params.signal
        return await new Promise((_, reject) => {
          params.signal?.addEventListener('abort', () => reject(new Error('aborted')), { once: true })
        })
      },
    }
    const pending = verifyProviderCandidate(
      { provider: 'gemini', key: 'candidate', model: 'model', signal: controller.signal },
      () => client,
    )
    controller.abort()
    assert.deepEqual(await pending, { ok: false, code: 'timeout' })
    assert.equal(receivedSignal, controller.signal)
  })

  it('returns bounded error codes instead of upstream details', async () => {
    assert.equal(classifyProviderError(new Error('401 secret upstream detail')), 'invalid_key')
    assert.equal(classifyProviderError(new Error('model_not_found internal-id')), 'model_unavailable')
    const result = await verifyProviderCandidate(
      { provider: 'openai', key: 'candidate', model: 'model', signal: new AbortController().signal },
      () => ({
        provider: 'openai',
        async createMessage() { throw new Error('403 account abc is forbidden') },
      }),
    )
    assert.deepEqual(result, { ok: false, code: 'permission' })
  })
})
