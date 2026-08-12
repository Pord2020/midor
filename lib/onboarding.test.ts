import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  canCompleteOnboarding,
  isLegacyInstallation,
  milestonesFromSettings,
  ONBOARDING_KEYS,
  providerVerificationStamp,
  sanitizeDisplayName,
} from './onboarding'

describe('onboarding semantics', () => {
  it('requires onboarding for a clean profile but not an existing installation', () => {
    assert.equal(isLegacyInstallation({ bookmarkCount: 0, settings: [] }), false)
    assert.equal(isLegacyInstallation({ bookmarkCount: 1, settings: [] }), true)
    assert.equal(
      isLegacyInstallation({ bookmarkCount: 0, settings: [{ key: 'lastVaultSync', value: 'now' }] }),
      true,
    )
  })

  it('does not misclassify an onboarding in progress as legacy', () => {
    assert.equal(
      isLegacyInstallation({
        bookmarkCount: 0,
        settings: [
          { key: ONBOARDING_KEYS.started, value: '1' },
          { key: 'aiProvider', value: 'openai' },
        ],
      }),
      false,
    )
  })

  it('requires every verified milestone and validates the visible name', () => {
    assert.equal(sanitizeDisplayName('  Ana   Pérez '), 'Ana Pérez')
    assert.equal(sanitizeDisplayName('A'), null)
    const settings = new Map<string, string>(Object.values(ONBOARDING_KEYS).map((key) => [key, '1']))
    settings.set('aiProvider', 'gemini')
    settings.set('geminiApiKey', 'synthetic-key')
    const stamp = providerVerificationStamp(settings)
    assert.ok(stamp)
    settings.set(ONBOARDING_KEYS.providerVerified, stamp)
    settings.set(ONBOARDING_KEYS.questionVerified, stamp)
    assert.equal(canCompleteOnboarding(milestonesFromSettings(settings)), true)
    settings.delete(ONBOARDING_KEYS.questionVerified)
    assert.equal(canCompleteOnboarding(milestonesFromSettings(settings)), false)
  })

  it('invalidates provider and question milestones when key or model changes', () => {
    const settings = new Map([
      ['aiProvider', 'openai'],
      ['openaiApiKey', 'first-key'],
      ['openaiModel', 'gpt-4.1-mini'],
    ])
    const stamp = providerVerificationStamp(settings)
    assert.ok(stamp)
    settings.set(ONBOARDING_KEYS.providerVerified, stamp)
    settings.set(ONBOARDING_KEYS.questionVerified, stamp)
    assert.equal(milestonesFromSettings(settings).provider, true)
    assert.equal(milestonesFromSettings(settings).question, true)
    settings.set('openaiApiKey', 'second-key')
    assert.equal(milestonesFromSettings(settings).provider, false)
    assert.equal(milestonesFromSettings(settings).question, false)
  })
})
