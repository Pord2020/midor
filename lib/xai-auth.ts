import OpenAI from 'openai'

/**
 * xAI Grok uses an OpenAI-compatible Chat Completions API.
 * https://docs.x.ai/docs/api-reference
 */
export const XAI_BASE_URL = 'https://api.x.ai/v1'
export const CURRENT_XAI_MODEL = 'grok-4.5'

/** Retired/unknown persisted choices must not keep breaking existing installs. */
export function normalizeXaiModel(value: string | null | undefined): string {
  // Consume the legacy value deliberately: only the current supported model survives.
  void value
  return CURRENT_XAI_MODEL
}

export const DEFAULT_XAI_MODEL = normalizeXaiModel(process.env.XAI_MODEL)

function timeoutMs(): number {
  const raw = Number(process.env.MIDOR_LLM_TIMEOUT_MS ?? 180_000)
  return Number.isFinite(raw) && raw >= 10_000 && raw <= 900_000 ? Math.trunc(raw) : 180_000
}

export function resolveXAIClient(options: {
  dbKey?: string
} = {}): OpenAI {
  const key =
    options.dbKey ||
    process.env.XAI_API_KEY ||
    process.env.GROK_API_KEY

  if (!key) {
    throw new Error(
      'Missing xAI API key. Set XAI_API_KEY in .env.local or save it in Settings.',
    )
  }

  return new OpenAI({
    apiKey: key,
    baseURL: XAI_BASE_URL,
    timeout: timeoutMs(),
    maxRetries: 1,
  })
}
