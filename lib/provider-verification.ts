import Anthropic from '@anthropic-ai/sdk'
import OpenAI from 'openai'
import { AnthropicAIClient, OpenAIAIClient, type AIClient } from './ai-client'
import { GEMINI_OPENAI_BASE_URL } from './gemini-auth'
import { XAI_BASE_URL } from './xai-auth'
import type { ConfiguredAIProvider } from './provider-config'
import { reserveUsage } from './usage-budget'

const OPENAI_BASE_URL = 'https://api.openai.com/v1'

export type ProviderVerificationError =
  | 'invalid_key'
  | 'permission'
  | 'model_unavailable'
  | 'timeout'
  | 'network'
  | 'unknown'

export type ProviderVerificationResult =
  | { ok: true }
  | { ok: false; code: ProviderVerificationError }

export type ProviderClientFactory = (input: {
  provider: ConfiguredAIProvider
  key: string
}) => AIClient

export function createCandidateProviderClient(input: {
  provider: ConfiguredAIProvider
  key: string
}): AIClient {
  const { provider, key } = input
  if (provider === 'anthropic') {
    return new AnthropicAIClient(new Anthropic({ apiKey: key, timeout: 20_000, maxRetries: 0 }))
  }
  const baseURL = provider === 'xai'
    ? XAI_BASE_URL
    : provider === 'gemini'
      ? GEMINI_OPENAI_BASE_URL
      : OPENAI_BASE_URL
  return new OpenAIAIClient(
    new OpenAI({ apiKey: key, baseURL, timeout: 20_000, maxRetries: 0 }),
    provider,
  )
}

export function classifyProviderError(error: unknown): ProviderVerificationError {
  const message = error instanceof Error ? error.message : String(error)
  if (/abort|timeout|timed out/i.test(message)) return 'timeout'
  if (/401|invalid[_ -]?(api[_ -]?)?key|unauthenticated|authentication/i.test(message)) return 'invalid_key'
  if (/403|permission|forbidden|quota project/i.test(message)) return 'permission'
  if (/model[_ -]?not[_ -]?found|unknown model|not available/i.test(message)) return 'model_unavailable'
  if (/fetch|network|connect|socket|dns|econn/i.test(message)) return 'network'
  return 'unknown'
}

export async function verifyProviderCandidate(
  input: {
    provider: ConfiguredAIProvider
    key: string
    model: string
    signal: AbortSignal
  },
  factory: ProviderClientFactory = createCandidateProviderClient,
): Promise<ProviderVerificationResult> {
  try {
    if (factory === createCandidateProviderClient) {
      await reserveUsage('ai_requests', 1, `verify-${input.provider}`)
      await reserveUsage('ai_output_tokens', 5, `verify-${input.provider}`)
    }
    const client = factory({ provider: input.provider, key: input.key })
    const result = await client.createMessage({
      model: input.model,
      max_tokens: 5,
      messages: [{ role: 'user', content: 'Responde únicamente: ok' }],
      signal: input.signal,
    })
    return result.text.trim() ? { ok: true } : { ok: false, code: 'unknown' }
  } catch (error) {
    return { ok: false, code: classifyProviderError(error) }
  }
}

export const PROVIDER_ERROR_COPY: Record<ProviderVerificationError, string> = {
  invalid_key: 'La API key no es válida.',
  permission: 'La key no tiene permisos o proyecto de facturación habilitado.',
  model_unavailable: 'El modelo configurado no está disponible para esta key.',
  timeout: 'El proveedor no respondió dentro de 20 segundos.',
  network: 'No se pudo conectar con el proveedor. Revisa tu conexión.',
  unknown: 'El proveedor rechazó la prueba. Revisa la key y el modelo.',
}
