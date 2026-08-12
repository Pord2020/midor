import Anthropic from '@anthropic-ai/sdk'

// Re-export CLI utilities for text-based tasks
export { claudePrompt, getCliAvailability, modelNameToCliAlias } from './claude-cli'

/**
 * Resolves an Anthropic client using the first available auth method:
 * 1. DB-saved API key (pass pre-fetched to avoid async)
 * 2. ANTHROPIC_API_KEY env var
 * 3. Local proxy via ANTHROPIC_BASE_URL
 *
 * Claude subscription/CLI OAuth credentials are intentionally not read or
 * reused. Anthropic directs third-party products to API keys or supported
 * cloud-provider authentication.
 *
 * @param options.dbKey - Pre-fetched key from prisma.setting (avoids async import)
 * @param options.baseURL - Custom base URL (defaults to ANTHROPIC_BASE_URL env)
 * @throws Error if no auth method is available
 */
export function resolveAnthropicClient(options: {
  dbKey?: string
  baseURL?: string
} = {}): Anthropic {
  const baseURL = options.baseURL ?? process.env.ANTHROPIC_BASE_URL

  // 1. DB-saved key
  if (options.dbKey?.trim()) {
    return new Anthropic({ apiKey: options.dbKey.trim(), ...(baseURL ? { baseURL } : {}) })
  }

  // 2. ANTHROPIC_API_KEY environment variable
  const envKey = process.env.ANTHROPIC_API_KEY?.trim()
  if (envKey) {
    return new Anthropic({ apiKey: envKey, ...(baseURL ? { baseURL } : {}) })
  }

  // 3. Local proxy (assumes proxy handles auth)
  if (baseURL) {
    return new Anthropic({ apiKey: 'proxy', baseURL })
  }

  throw new Error('No Anthropic API key found. Add your key in Settings or configure a trusted proxy.')
}
