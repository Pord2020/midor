import prisma from '@/lib/db'
import { DEFAULT_XAI_MODEL, normalizeXaiModel } from '@/lib/xai-auth'
import { DEFAULT_GEMINI_MODEL } from '@/lib/gemini-auth'
import type { ConfiguredAIProvider } from '@/lib/provider-config'

export type { ConfiguredAIProvider } from '@/lib/provider-config'

let _cachedModel: string | null = null
let _modelCacheExpiry = 0

let _cachedProvider: ConfiguredAIProvider | null = null
let _providerCacheExpiry = 0

let _cachedOpenAIModel: string | null = null
let _openAIModelCacheExpiry = 0

let _cachedXaiModel: string | null = null
let _xaiModelCacheExpiry = 0
let _cachedGeminiModel: string | null = null
let _geminiModelCacheExpiry = 0

const CACHE_TTL = 5 * 60 * 1000

export async function getAnthropicModel(): Promise<string> {
  if (_cachedModel && Date.now() < _modelCacheExpiry) return _cachedModel
  const setting = await prisma.setting.findUnique({ where: { key: 'anthropicModel' } })
  _cachedModel = setting?.value ?? 'claude-haiku-4-5-20251001'
  _modelCacheExpiry = Date.now() + CACHE_TTL
  return _cachedModel
}

function getEnvProvider(): ConfiguredAIProvider | null {
  const value = process.env.MIDOR_LLM_PROVIDER?.trim().toLowerCase()
  if (value === 'anthropic') return 'anthropic'
  if (value === 'xai' || value === 'grok') return 'xai'
  if (value === 'gemini' || value === 'google') return 'gemini'
  // HCNSEC and similar gateways expose the OpenAI Chat Completions contract.
  if (value === 'openai' || value === 'compatible' || value === 'hcnsec') return 'openai'
  return null
}

export async function getProvider(): Promise<ConfiguredAIProvider> {
  if (_cachedProvider && Date.now() < _providerCacheExpiry) return _cachedProvider

  // An explicit deployment environment is authoritative. This is important
  // for desktop/dev setups that still contain a legacy aiProvider=xai row in
  // SQLite while MIDOR_LLM_* points to an OpenAI-compatible gateway.
  const envProvider = getEnvProvider()
  if (envProvider) {
    _cachedProvider = envProvider
    _providerCacheExpiry = Date.now() + CACHE_TTL
    return _cachedProvider
  }

  const setting = await prisma.setting.findUnique({ where: { key: 'aiProvider' } })
  const v = setting?.value
  if (v === 'openai') _cachedProvider = 'openai'
  else if (v === 'xai' || v === 'grok') _cachedProvider = 'xai'
  else if (v === 'anthropic') _cachedProvider = 'anthropic'
  else if (v === 'gemini') _cachedProvider = 'gemini'
  else {
    // Default for Midor Studio: xAI if key present, else anthropic
    _cachedProvider = process.env.XAI_API_KEY || process.env.GROK_API_KEY
      ? 'xai'
      : process.env.GEMINI_API_KEY
        ? 'gemini'
        : process.env.OPENAI_API_KEY
          ? 'openai'
          : 'anthropic'
  }
  _providerCacheExpiry = Date.now() + CACHE_TTL
  return _cachedProvider
}

export async function getOpenAIModel(): Promise<string> {
  if (_cachedOpenAIModel && Date.now() < _openAIModelCacheExpiry) return _cachedOpenAIModel
  const setting = await prisma.setting.findUnique({ where: { key: 'openaiModel' } })
  _cachedOpenAIModel = setting?.value ?? process.env.MIDOR_LLM_MODEL ?? 'gpt-4.1-mini'
  _openAIModelCacheExpiry = Date.now() + CACHE_TTL
  return _cachedOpenAIModel
}

export async function getXaiModel(): Promise<string> {
  if (_cachedXaiModel && Date.now() < _xaiModelCacheExpiry) return _cachedXaiModel
  const setting = await prisma.setting.findUnique({ where: { key: 'xaiModel' } })
  _cachedXaiModel = normalizeXaiModel(setting?.value ?? process.env.XAI_MODEL ?? DEFAULT_XAI_MODEL)
  _xaiModelCacheExpiry = Date.now() + CACHE_TTL
  return _cachedXaiModel
}

export async function getGeminiModel(): Promise<string> {
  if (_cachedGeminiModel && Date.now() < _geminiModelCacheExpiry) return _cachedGeminiModel
  const setting = await prisma.setting.findUnique({ where: { key: 'geminiModel' } })
  _cachedGeminiModel = setting?.value ?? process.env.GEMINI_MODEL ?? DEFAULT_GEMINI_MODEL
  _geminiModelCacheExpiry = Date.now() + CACHE_TTL
  return _cachedGeminiModel
}

export async function getActiveModel(): Promise<string> {
  const provider = await getProvider()
  if (provider === 'openai') return getOpenAIModel()
  if (provider === 'xai') return getXaiModel()
  if (provider === 'gemini') return getGeminiModel()
  return getAnthropicModel()
}

export function invalidateSettingsCache(): void {
  _cachedModel = null
  _modelCacheExpiry = 0
  _cachedProvider = null
  _providerCacheExpiry = 0
  _cachedOpenAIModel = null
  _openAIModelCacheExpiry = 0
  _cachedXaiModel = null
  _xaiModelCacheExpiry = 0
  _cachedGeminiModel = null
  _geminiModelCacheExpiry = 0
}
