import OpenAI from 'openai'

/**
 * xAI Grok uses an OpenAI-compatible Chat Completions API.
 * https://docs.x.ai/docs/api-reference
 */
export const XAI_BASE_URL = process.env.XAI_BASE_URL ?? 'https://api.x.ai/v1'
export const DEFAULT_XAI_MODEL = process.env.XAI_MODEL ?? 'grok-3'

export function resolveXAIClient(options: {
  overrideKey?: string
  dbKey?: string
} = {}): OpenAI {
  const key =
    options.overrideKey ||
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
  })
}
