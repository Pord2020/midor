import OpenAI from 'openai'

function clientTimeoutMs(): number {
  const raw = Number(process.env.MIDOR_LLM_TIMEOUT_MS ?? process.env.OPENAI_TIMEOUT_MS ?? 180_000)
  return Number.isFinite(raw) && raw >= 10_000 && raw <= 900_000 ? Math.trunc(raw) : 180_000
}

function createOpenAIClient(apiKey: string, baseURL?: string): OpenAI {
  return new OpenAI({
    apiKey,
    ...(baseURL ? { baseURL } : {}),
    timeout: clientTimeoutMs(),
    maxRetries: 1,
  })
}

export function resolveOpenAIClient(options: {
  dbKey?: string
  baseURL?: string
} = {}): OpenAI {
  const compatibleBaseURL = process.env.MIDOR_LLM_BASE_URL?.trim()
  // A custom endpoint is accepted only through the explicit MIDOR_LLM gateway
  // contract (or a direct trusted caller option). Do not let a generic ambient
  // OPENAI_BASE_URL silently redirect a user's saved OpenAI key.
  const baseURL = options.baseURL ?? compatibleBaseURL

  // When a compatible gateway is explicitly configured, its key must win over
  // a stale OpenAI/CLI credential left on the machine.
  const compatibleKey = process.env.MIDOR_LLM_API_KEY?.trim()
  if (process.env.MIDOR_LLM_PROVIDER?.trim() && compatibleKey) {
    return createOpenAIClient(compatibleKey, baseURL)
  }

  if (options.dbKey?.trim()) {
    return createOpenAIClient(options.dbKey.trim(), baseURL)
  }

  const envKey = process.env.OPENAI_API_KEY?.trim()
  if (envKey) return createOpenAIClient(envKey, baseURL)

  if (baseURL) return createOpenAIClient('proxy', baseURL)

  throw new Error('No OpenAI API key found. Add your key in Settings or configure a trusted gateway.')
}
