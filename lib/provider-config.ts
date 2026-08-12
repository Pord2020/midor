export type ConfiguredAIProvider = 'anthropic' | 'openai' | 'xai' | 'gemini'

export type ProviderApiKeySetting =
  | 'anthropicApiKey'
  | 'openaiApiKey'
  | 'xaiApiKey'
  | 'geminiApiKey'

const API_KEY_SETTING_BY_PROVIDER: Record<ConfiguredAIProvider, ProviderApiKeySetting> = {
  anthropic: 'anthropicApiKey',
  openai: 'openaiApiKey',
  xai: 'xaiApiKey',
  gemini: 'geminiApiKey',
}

/** One exhaustive provider-to-key contract shared by every AI feature. */
export function providerApiKeySetting(provider: ConfiguredAIProvider): ProviderApiKeySetting {
  return API_KEY_SETTING_BY_PROVIDER[provider]
}

export type ProviderModelSetting =
  | 'anthropicModel'
  | 'openaiModel'
  | 'xaiModel'
  | 'geminiModel'

const MODEL_SETTING_BY_PROVIDER: Record<ConfiguredAIProvider, ProviderModelSetting> = {
  anthropic: 'anthropicModel',
  openai: 'openaiModel',
  xai: 'xaiModel',
  gemini: 'geminiModel',
}

const DEFAULT_MODEL_BY_PROVIDER: Record<ConfiguredAIProvider, string> = {
  anthropic: 'claude-haiku-4-5-20251001',
  openai: 'gpt-4.1-mini',
  xai: 'grok-4.5',
  gemini: 'gemini-3.6-flash',
}

export function providerModelSetting(provider: ConfiguredAIProvider): ProviderModelSetting {
  return MODEL_SETTING_BY_PROVIDER[provider]
}

export function defaultProviderModel(provider: ConfiguredAIProvider): string {
  return DEFAULT_MODEL_BY_PROVIDER[provider]
}

const SECRET_ENV_KEYS_BY_SETTING: Record<ProviderApiKeySetting, readonly string[]> = {
  anthropicApiKey: ['ANTHROPIC_API_KEY'],
  openaiApiKey: ['OPENAI_API_KEY'],
  xaiApiKey: ['XAI_API_KEY', 'GROK_API_KEY'],
  geminiApiKey: ['GEMINI_API_KEY'],
}

/** Environment aliases that must be removed with a persisted provider key. */
export function providerSecretEnvKeys(setting: ProviderApiKeySetting): readonly string[] {
  return SECRET_ENV_KEYS_BY_SETTING[setting]
}
