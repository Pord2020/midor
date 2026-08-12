import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type Anthropic from '@anthropic-ai/sdk'
import type OpenAI from 'openai'
import { AnthropicAIClient, OpenAIAIClient, type AIMessage } from './ai-client'

const multimodalMessage: AIMessage = {
  role: 'user',
  content: [
    { type: 'text', text: 'Analiza esta fuente' },
    {
      type: 'image',
      source: { type: 'base64', media_type: 'image/png', data: 'c3ludGhldGlj' },
    },
  ],
}

describe('shared AI provider contract', () => {
  it('sends the same text/image contract through OpenAI, xAI and Gemini adapters', async () => {
    for (const provider of ['openai', 'xai', 'gemini'] as const) {
      let request: Record<string, unknown> | null = null
      let requestOptions: { signal?: AbortSignal } | undefined
      const sdk = {
        chat: {
          completions: {
            create: async (value: Record<string, unknown>, options?: { signal?: AbortSignal }) => {
              request = value
              requestOptions = options
              return { choices: [{ message: { content: `respuesta-${provider}` } }] }
            },
          },
        },
      } as unknown as OpenAI
      const client = new OpenAIAIClient(sdk, provider)
      const controller = new AbortController()
      const result = await client.createMessage({
        model: 'synthetic-multimodal',
        max_tokens: 321,
        messages: [multimodalMessage],
        signal: controller.signal,
      })
      assert.equal(result.text, `respuesta-${provider}`)
      assert.equal(client.provider, provider)
      assert.ok(request)
      const captured = request as unknown as Record<string, unknown>
      assert.equal(captured.model, 'synthetic-multimodal')
      assert.equal(captured.max_tokens, 321)
      assert.equal(requestOptions?.signal, controller.signal)
      const messages = captured.messages as Array<{ content: Array<Record<string, unknown>> }>
      assert.equal(messages[0]?.content[0]?.type, 'text')
      assert.equal(messages[0]?.content[1]?.type, 'image_url')
      assert.deepEqual(messages[0]?.content[1]?.image_url, {
        url: 'data:image/png;base64,c3ludGhldGlj',
      })
    }
  })

  it('maps the shared text/image contract to Anthropic without exposing provider credentials', async () => {
    let request: Record<string, unknown> | null = null
    const sdk = {
      messages: {
        create: async (value: Record<string, unknown>) => {
          request = value
          return { content: [{ type: 'text', text: 'respuesta-anthropic' }] }
        },
      },
    } as unknown as Anthropic
    const client = new AnthropicAIClient(sdk)
    const result = await client.createMessage({
      model: 'synthetic-multimodal',
      max_tokens: 321,
      messages: [multimodalMessage],
    })
    assert.equal(result.text, 'respuesta-anthropic')
    assert.ok(request)
    const captured = request as unknown as Record<string, unknown>
    const messages = captured.messages as Array<{ content: Array<Record<string, unknown>> }>
    assert.equal(messages[0]?.content[0]?.type, 'text')
    assert.deepEqual(messages[0]?.content[1]?.source, {
      type: 'base64',
      media_type: 'image/png',
      data: 'c3ludGhldGlj',
    })
    assert.equal(JSON.stringify(request).includes('apiKey'), false)
  })
})
