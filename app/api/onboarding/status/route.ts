import { NextResponse } from 'next/server'
import prisma from '@/lib/db'
import { getConfiguredVaultPath } from '@/lib/vault-paths'
import { readSecret } from '@/lib/desktop-secrets'
import { providerApiKeySetting } from '@/lib/provider-config'
import {
  configuredProviderFromSettings,
  isLegacyInstallation,
  milestonesFromSettings,
  ONBOARDING_KEYS,
} from '@/lib/onboarding'

export const dynamic = 'force-dynamic'

export async function GET() {
  const [bookmarkCount, rows] = await Promise.all([
    prisma.bookmark.count(),
    prisma.setting.findMany(),
  ])
  const settings = new Map(rows.map((row) => [row.key, row.value]))
  const explicit = settings.get(ONBOARDING_KEYS.completed) === '1'
  const legacy = !explicit && isLegacyInstallation({ bookmarkCount, settings: rows })
  const provider = configuredProviderFromSettings(settings)
  if (provider) {
    const envKeys = provider === 'anthropic' ? ['ANTHROPIC_API_KEY']
      : provider === 'openai' ? ['OPENAI_API_KEY']
        : provider === 'xai' ? ['XAI_API_KEY', 'GROK_API_KEY']
          : ['GEMINI_API_KEY']
    const secret = readSecret(...envKeys)
    if (secret) settings.set(providerApiKeySetting(provider), secret)
  }

  return NextResponse.json({
    completed: explicit || legacy,
    legacy,
    required: !explicit && !legacy,
    name: settings.get(ONBOARDING_KEYS.name) ?? null,
    vaultPath: settings.get('vaultPath') ?? getConfiguredVaultPath(),
    provider,
    providerManagedByEnvironment: Boolean(process.env.MIDOR_LLM_PROVIDER?.trim()),
    milestones: milestonesFromSettings(settings),
  })
}
