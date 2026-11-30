import Anthropic from '@anthropic-ai/sdk'
import OpenAI from 'openai'
import { resolveAnthropicClient } from './claude-cli-auth'
import { resolveOpenAIClient } from './openai-auth'
import { readProviderSecret } from './desktop-secrets'
import { reserveUsage } from './usage-budget'
import { resolveXAIClient, DEFAULT_XAI_MODEL } from './xai-auth'
import { resolveGeminiClient } from './gemini-auth'
import { getProvider } from './settings'

export interface AIContentBlock {
  type: 'text' | 'image'
  text?: string
  source?: { type: 'base64'; media_type: string; data: string }
}

export interface AIMessage {
  role: 'user' | 'assistant'
  content: string | AIContentBlock[]
}

export interface AIResponse {
  text: string
}

export type AIProvider = 'anthropic' | 'openai' | 'xai' | 'gemini'

export interface AIClient {
  provider: AIProvider
  createMessage(params: {
    model: string
    max_tokens: number
    messages: AIMessage[]
    signal?: AbortSignal
  }): Promise<AIResponse>
}

class BudgetedAIClient implements AIClient {
  readonly provider: AIProvider

  constructor(private readonly inner: AIClient, provider: AIProvider) {
    this.provider = provider
  }

  async createMessage(request: Parameters<AIClient['createMessage']>[0]): Promise<AIResponse> {
    await reserveUsage('ai_requests', 1, this.provider)
    await reserveUsage('ai_output_tokens', request.max_tokens, this.provider)
    return this.inner.createMessage(request)
  }
}

export class AnthropicAIClient implements AIClient {
  provider = 'anthropic' as const
  constructor(private sdk: Anthropic) {}

  async createMessage(params: { model: string; max_tokens: number; messages: AIMessage[]; signal?: AbortSignal }): Promise<AIResponse> {
    const messages = params.messages.map(m => {
      if (typeof m.content === 'string') {
        return { role: m.role as 'user' | 'assistant', content: m.content }
      }
      const blocks = m.content.map(b => {
        if (b.type === 'image' && b.source) {
          return {
            type: 'image' as const,
            source: {
              type: 'base64' as const,
              media_type: b.source.media_type as 'image/jpeg' | 'image/png' | 'image/gif' | 'image/webp',
              data: b.source.data,
            },
          }
        }
        return { type: 'text' as const, text: b.text ?? '' }
      })
      return { role: m.role as 'user' | 'assistant', content: blocks }
    })

    const msg = await this.sdk.messages.create(
      {
        model: params.model,
        max_tokens: params.max_tokens,
        messages,
      },
      params.signal ? { signal: params.signal } : undefined,
    )

    const textBlock = msg.content.find(b => b.type === 'text')
    const text = textBlock && 'text' in textBlock ? textBlock.text : ''
    if (!text.trim()) throw new Error('AI returned no usable text')
    return { text }
  }
}

/** Shared OpenAI-compatible wrapper (OpenAI + xAI). */
export class OpenAIAIClient implements AIClient {
  constructor(
    private sdk: OpenAI,
    public provider: 'openai' | 'xai' | 'gemini' = 'openai',
  ) {}

  async createMessage(params: { model: string; max_tokens: number; messages: AIMessage[]; signal?: AbortSignal }): Promise<AIResponse> {
    const messages: OpenAI.ChatCompletionMessageParam[] = params.messages.map((m): OpenAI.ChatCompletionMessageParam => {
      if (typeof m.content === 'string') {
        if (m.role === 'assistant') return { role: 'assistant' as const, content: m.content }
        return { role: 'user' as const, content: m.content }
      }
      const parts: OpenAI.ChatCompletionContentPart[] = m.content.map(b => {
        if (b.type === 'image' && b.source) {
          return {
            type: 'image_url' as const,
            image_url: { url: `data:${b.source.media_type};base64,${b.source.data}` },
          }
        }
        return { type: 'text' as const, text: b.text ?? '' }
      })
      if (m.role === 'assistant') {
        return {
          role: 'assistant' as const,
          content: parts
            .filter((p): p is OpenAI.ChatCompletionContentPartText => p.type === 'text')
            .map(p => p.text)
            .join('\n'),
        }
      }
      return { role: 'user' as const, content: parts }
    })

    const request = async (model: string, retry = false) => {
      if (retry) {
        await reserveUsage('ai_requests', 1, `${this.provider}:fallback`)
        await reserveUsage('ai_output_tokens', params.max_tokens, `${this.provider}:fallback`)
      }
      return this.sdk.chat.completions.create(
        {
          model,
          max_tokens: params.max_tokens,
          messages,
        },
        params.signal ? { signal: params.signal } : undefined,
      )
    }

    const extractText = (completion: OpenAI.Chat.Completions.ChatCompletion): string => {
      const text = completion.choices[0]?.message?.content
      return typeof text === 'string' ? text : ''
    }

    let completion
    try {
      completion = await request(params.model)
    } catch (error) {
      const fallbackModel = process.env.MIDOR_LLM_FALLBACK_MODEL?.trim()
      const message = error instanceof Error ? error.message : String(error)
      const isModelAvailabilityError = /model_not_found|no available channel|model .*not found/i.test(message)
      if (this.provider !== 'openai' || !fallbackModel || fallbackModel === params.model || !isModelAvailabilityError) {
        throw error
      }
      console.warn(`[ai] ${params.model} unavailable; retrying once with ${fallbackModel}`)
      completion = await request(fallbackModel, true)
    }

    const text = extractText(completion)
    if (text.trim()) return { text }

    const fallbackModel = process.env.MIDOR_LLM_FALLBACK_MODEL?.trim()
    if (this.provider === 'openai' && fallbackModel && fallbackModel !== params.model) {
      console.warn(`[ai] ${params.model} returned no usable text; retrying once with ${fallbackModel}`)
      const fallbackText = extractText(await request(fallbackModel, true))
      if (fallbackText.trim()) return { text: fallbackText }
    }

    throw new Error('AI returned no usable text')
  }
}

export async function resolveAIClient(options: {
  dbKey?: string
} = {}): Promise<AIClient> {
  const provider = await getProvider()

  if (provider === 'xai') {
    const dbKey = options.dbKey ?? readProviderSecret('xai')
    const client = resolveXAIClient({ dbKey })
    return new BudgetedAIClient(new OpenAIAIClient(client, 'xai'), 'xai')
  }

  if (provider === 'gemini') {
    const dbKey = options.dbKey ?? readProviderSecret('gemini')
    const client = resolveGeminiClient({ dbKey })
    return new BudgetedAIClient(new OpenAIAIClient(client, 'gemini'), 'gemini')
  }

  if (provider === 'openai') {
    // Always prefer Settings DB key on desktop (no .env.local in the .app)
    const dbKey = options.dbKey ?? readProviderSecret('openai')
    const client = resolveOpenAIClient({ ...options, dbKey })
    return new BudgetedAIClient(new OpenAIAIClient(client, 'openai'), 'openai')
  }

  const dbKey = options.dbKey ?? readProviderSecret('anthropic')
  const client = resolveAnthropicClient({ ...options, dbKey })
  return new BudgetedAIClient(new AnthropicAIClient(client), 'anthropic')
}

export { DEFAULT_XAI_MODEL }
