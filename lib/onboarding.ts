import { createHash } from 'node:crypto'
import {
  defaultProviderModel,
  providerApiKeySetting,
  providerModelSetting,
  type ConfiguredAIProvider,
} from './provider-config'

export const ONBOARDING_KEYS = {
  completed: 'onboardingCompleted',
  started: 'onboardingStarted',
  name: 'userDisplayName',
  providerVerified: 'onboardingProviderVerified',
  vaultVerified: 'onboardingVaultVerified',
  sourceId: 'onboardingSourceId',
  questionVerified: 'onboardingQuestionVerified',
} as const

export const SUBSTANTIVE_LEGACY_KEYS = new Set([
  'vaultPath',
  'lastVaultSync',
  'aiProvider',
  'anthropicApiKey',
  'openaiApiKey',
  'xaiApiKey',
  'geminiApiKey',
  'x_oauth_client_id',
])

export type OnboardingMilestones = {
  name: boolean
  provider: boolean
  vault: boolean
  source: boolean
  question: boolean
}

export function configuredProviderFromSettings(settings: Map<string, string>): ConfiguredAIProvider | null {
  const provider = settings.get('aiProvider')
  return provider === 'anthropic' || provider === 'openai' || provider === 'xai' || provider === 'gemini'
    ? provider
    : null
}

export function providerVerificationStamp(settings: Map<string, string>): string | null {
  const provider = configuredProviderFromSettings(settings)
  if (!provider) return null
  const key = settings.get(providerApiKeySetting(provider))?.trim()
  if (!key) return null
  const model = settings.get(providerModelSetting(provider))?.trim() || defaultProviderModel(provider)
  const fingerprint = createHash('sha256')
    .update(`${provider}\0${model}\0${key}`)
    .digest('hex')
  return `v1:${provider}:${model}:${fingerprint}`
}

export function isProviderVerified(settings: Map<string, string>): boolean {
  const expected = providerVerificationStamp(settings)
  return expected !== null && settings.get(ONBOARDING_KEYS.providerVerified) === expected
}

export function isLegacyInstallation(input: {
  bookmarkCount: number
  settings: Array<{ key: string; value: string }>
}): boolean {
  if (input.settings.some((row) => row.key === ONBOARDING_KEYS.started)) return false
  return (
    input.bookmarkCount > 0 ||
    input.settings.some((row) => SUBSTANTIVE_LEGACY_KEYS.has(row.key) && row.value.trim() !== '')
  )
}

export function sanitizeDisplayName(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const clean = value.trim().replace(/\s+/g, ' ')
  if (clean.length < 2 || clean.length > 50 || /[\u0000-\u001f\u007f]/.test(clean)) return null
  return clean
}

export function milestonesFromSettings(settings: Map<string, string>): OnboardingMilestones {
  const providerVerified = isProviderVerified(settings)
  return {
    name: Boolean(settings.get(ONBOARDING_KEYS.name)),
    provider: providerVerified,
    vault: Boolean(settings.get(ONBOARDING_KEYS.vaultVerified)),
    source: Boolean(settings.get(ONBOARDING_KEYS.sourceId)),
    question: providerVerified && settings.get(ONBOARDING_KEYS.questionVerified) === settings.get(ONBOARDING_KEYS.providerVerified),
  }
}

export function canCompleteOnboarding(milestones: OnboardingMilestones): boolean {
  return Object.values(milestones).every(Boolean)
}
