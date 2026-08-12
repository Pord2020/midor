import OpenAI from 'openai'

/** Official Gemini OpenAI-compatibility endpoint. */
export const GEMINI_OPENAI_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta/openai/'
export const DEFAULT_GEMINI_MODEL = process.env.GEMINI_MODEL ?? 'gemini-3.6-flash'

function timeoutMs(): number {
  const raw = Number(process.env.MIDOR_LLM_TIMEOUT_MS ?? 180_000)
  return Number.isFinite(raw) && raw >= 10_000 && raw <= 900_000 ? Math.trunc(raw) : 180_000
}

export function resolveGeminiClient(options: {
  dbKey?: string
} = {}): OpenAI {
  const key = options.dbKey?.trim() || process.env.GEMINI_API_KEY?.trim()
  if (!key) {
    throw new Error('Missing Gemini API key. Add your Google AI Studio key in Settings.')
  }

  return new OpenAI({
    apiKey: key,
    baseURL: GEMINI_OPENAI_BASE_URL,
    timeout: timeoutMs(),
    maxRetries: 1,
  })
}
