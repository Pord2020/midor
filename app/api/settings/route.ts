import { NextRequest, NextResponse } from 'next/server'
import prisma from '@/lib/db'
import { invalidateSettingsCache } from '@/lib/settings'
import { writeSecretsFile } from '@/lib/desktop-secrets'
import { normalizeXaiModel } from '@/lib/xai-auth'
import { providerSecretEnvKeys, type ProviderApiKeySetting } from '@/lib/provider-config'
import { ONBOARDING_KEYS } from '@/lib/onboarding'

/** Mirror API keys into app-data secrets.env so desktop survives restarts. */
function persistSecretEnv(map: Record<string, string | undefined>) {
  try {
    writeSecretsFile(map)
  } catch (e) {
    console.warn('[settings] secrets.env write failed:', e)
  }
}

function maskKey(raw: string | null): string | null {
  if (!raw) return null
  if (raw.length <= 8) return '********'
  return `${raw.slice(0, 6)}${'*'.repeat(raw.length - 10)}${raw.slice(-4)}`
}

async function invalidateOnboardingAI(): Promise<void> {
  await prisma.setting.deleteMany({
    where: { key: { in: [ONBOARDING_KEYS.providerVerified, ONBOARDING_KEYS.questionVerified] } },
  })
}

const ALLOWED_ANTHROPIC_MODELS = [
  'claude-haiku-4-5-20251001',
  'claude-sonnet-4-6',
  'claude-opus-4-6',
] as const

const ALLOWED_OPENAI_MODELS = [
  'gpt-4.1-mini',
  'gpt-4.1',
  'gpt-4.1-nano',
  'o4-mini',
  'o3',
] as const

const ALLOWED_XAI_MODELS = [
  'grok-4.5',
] as const

const ALLOWED_GEMINI_MODELS = [
  'gemini-3.6-flash',
  'gemini-3.5-flash',
  'gemini-3.5-flash-lite',
] as const

function configuredProvider(value: string | undefined): 'anthropic' | 'openai' | 'xai' | 'gemini' | undefined {
  switch (value?.trim().toLowerCase()) {
    case 'anthropic': return 'anthropic'
    case 'xai':
    case 'grok': return 'xai'
    case 'gemini':
    case 'google': return 'gemini'
    case 'openai':
    case 'compatible':
    case 'hcnsec': return 'openai'
    default: return undefined
  }
}

export async function GET(): Promise<NextResponse> {
  try {
    const [anthropic, anthropicModel, provider, openai, openaiModel, xai, xaiModel, gemini, geminiModel, xClientId, xClientSecret, vaultPath, lastSync] = await Promise.all([
      prisma.setting.findUnique({ where: { key: 'anthropicApiKey' } }),
      prisma.setting.findUnique({ where: { key: 'anthropicModel' } }),
      prisma.setting.findUnique({ where: { key: 'aiProvider' } }),
      prisma.setting.findUnique({ where: { key: 'openaiApiKey' } }),
      prisma.setting.findUnique({ where: { key: 'openaiModel' } }),
      prisma.setting.findUnique({ where: { key: 'xaiApiKey' } }),
      prisma.setting.findUnique({ where: { key: 'xaiModel' } }),
      prisma.setting.findUnique({ where: { key: 'geminiApiKey' } }),
      prisma.setting.findUnique({ where: { key: 'geminiModel' } }),
      prisma.setting.findUnique({ where: { key: 'x_oauth_client_id' } }),
      prisma.setting.findUnique({ where: { key: 'x_oauth_client_secret' } }),
      prisma.setting.findUnique({ where: { key: 'vaultPath' } }),
      prisma.setting.findUnique({ where: { key: 'lastVaultSync' } }),
    ])

    const compatibleEnvConfigured = Boolean(
      process.env.MIDOR_LLM_PROVIDER?.trim() &&
      process.env.MIDOR_LLM_BASE_URL?.trim() &&
      process.env.MIDOR_LLM_API_KEY?.trim(),
    )
    const defaultProvider =
      configuredProvider(process.env.MIDOR_LLM_PROVIDER) ??
      provider?.value ??
      (process.env.XAI_API_KEY || process.env.GROK_API_KEY
        ? 'xai'
        : process.env.GEMINI_API_KEY
          ? 'gemini'
          : process.env.OPENAI_API_KEY
            ? 'openai'
            : 'anthropic')

    return NextResponse.json({
      provider: defaultProvider,
      anthropicApiKey: maskKey(anthropic?.value ?? null),
      hasAnthropicKey: anthropic !== null,
      anthropicModel: anthropicModel?.value ?? 'claude-haiku-4-5-20251001',
      openaiApiKey: maskKey(openai?.value ?? null),
      hasOpenaiKey: openai !== null,
      openaiModel: openaiModel?.value ?? process.env.MIDOR_LLM_MODEL ?? 'gpt-4.1-mini',
      compatibleEnvConfigured,
      compatibleBaseUrl: compatibleEnvConfigured ? process.env.MIDOR_LLM_BASE_URL : null,
      xaiApiKey: maskKey(xai?.value ?? null),
      hasXaiKey: xai !== null,
      xaiModel: normalizeXaiModel(xaiModel?.value ?? process.env.XAI_MODEL),
      geminiApiKey: maskKey(gemini?.value ?? null),
      hasGeminiKey: gemini !== null,
      geminiModel: geminiModel?.value ?? process.env.GEMINI_MODEL ?? 'gemini-3.6-flash',
      xOAuthClientId: maskKey(xClientId?.value ?? null),
      xOAuthClientSecret: maskKey(xClientSecret?.value ?? null),
      hasXOAuth: !!xClientId?.value,
      vaultPath: vaultPath?.value ?? process.env.MIDOR_VAULT_PATH ?? null,
      lastVaultSync: lastSync?.value ?? null,
      envXaiConfigured: !!(process.env.XAI_API_KEY || process.env.GROK_API_KEY),
      envGeminiConfigured: !!process.env.GEMINI_API_KEY,
      envOpenaiConfigured: !!process.env.OPENAI_API_KEY,
      envAnthropicConfigured: !!process.env.ANTHROPIC_API_KEY,
    })
  } catch (err) {
    console.error('Settings GET error:', err)
    return NextResponse.json(
      { error: `Failed to fetch settings: ${err instanceof Error ? err.message : String(err)}` },
      { status: 500 }
    )
  }
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  let body: {
    anthropicApiKey?: string
    anthropicModel?: string
    provider?: string
    openaiApiKey?: string
    openaiModel?: string
    xaiApiKey?: string
    xaiModel?: string
    geminiApiKey?: string
    geminiModel?: string
    xOAuthClientId?: string
    xOAuthClientSecret?: string
  } = {}
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 })
  }

  const { anthropicApiKey, anthropicModel, provider, openaiApiKey, openaiModel, xaiApiKey, xaiModel, geminiApiKey, geminiModel } = body

  // Save provider if provided
  if (provider !== undefined) {
    if (provider !== 'anthropic' && provider !== 'openai' && provider !== 'xai' && provider !== 'gemini') {
      return NextResponse.json({ error: 'Invalid provider' }, { status: 400 })
    }
    await prisma.setting.upsert({
      where: { key: 'aiProvider' },
      update: { value: provider },
      create: { key: 'aiProvider', value: provider },
    })
    await invalidateOnboardingAI()
    invalidateSettingsCache()
    return NextResponse.json({ saved: true })
  }

  if (xaiApiKey !== undefined) {
    if (typeof xaiApiKey !== 'string' || xaiApiKey.trim() === '') {
      return NextResponse.json({ error: 'Invalid xaiApiKey value' }, { status: 400 })
    }
    const trimmed = xaiApiKey.trim()
    await prisma.setting.upsert({
      where: { key: 'xaiApiKey' },
      update: { value: trimmed },
      create: { key: 'xaiApiKey', value: trimmed },
    })
    await invalidateOnboardingAI()
    persistSecretEnv({ XAI_API_KEY: trimmed, GROK_API_KEY: undefined })
    invalidateSettingsCache()
    return NextResponse.json({ saved: true })
  }

  if (xaiModel !== undefined) {
    if (!(ALLOWED_XAI_MODELS as readonly string[]).includes(xaiModel)) {
      return NextResponse.json({ error: 'Invalid xAI model' }, { status: 400 })
    }
    await prisma.setting.upsert({
      where: { key: 'xaiModel' },
      update: { value: xaiModel },
      create: { key: 'xaiModel', value: xaiModel },
    })
    await invalidateOnboardingAI()
    invalidateSettingsCache()
    return NextResponse.json({ saved: true })
  }

  if (geminiApiKey !== undefined) {
    if (typeof geminiApiKey !== 'string' || geminiApiKey.trim() === '') {
      return NextResponse.json({ error: 'Invalid geminiApiKey value' }, { status: 400 })
    }
    const trimmed = geminiApiKey.trim()
    await prisma.setting.upsert({
      where: { key: 'geminiApiKey' },
      update: { value: trimmed },
      create: { key: 'geminiApiKey', value: trimmed },
    })
    await invalidateOnboardingAI()
    persistSecretEnv({ GEMINI_API_KEY: trimmed })
    invalidateSettingsCache()
    return NextResponse.json({ saved: true })
  }

  if (geminiModel !== undefined) {
    if (!(ALLOWED_GEMINI_MODELS as readonly string[]).includes(geminiModel)) {
      return NextResponse.json({ error: 'Invalid Gemini model' }, { status: 400 })
    }
    await prisma.setting.upsert({
      where: { key: 'geminiModel' },
      update: { value: geminiModel },
      create: { key: 'geminiModel', value: geminiModel },
    })
    await invalidateOnboardingAI()
    invalidateSettingsCache()
    return NextResponse.json({ saved: true })
  }

  // Save Anthropic model if provided
  if (anthropicModel !== undefined) {
    if (!(ALLOWED_ANTHROPIC_MODELS as readonly string[]).includes(anthropicModel)) {
      return NextResponse.json({ error: 'Invalid Anthropic model' }, { status: 400 })
    }
    await prisma.setting.upsert({
      where: { key: 'anthropicModel' },
      update: { value: anthropicModel },
      create: { key: 'anthropicModel', value: anthropicModel },
    })
    await invalidateOnboardingAI()
    invalidateSettingsCache()
    return NextResponse.json({ saved: true })
  }

  // Save OpenAI model if provided
  if (openaiModel !== undefined) {
    const compatibleEnvConfigured = Boolean(
      process.env.MIDOR_LLM_PROVIDER?.trim() && process.env.MIDOR_LLM_BASE_URL?.trim(),
    )
    const validCompatibleModel = typeof openaiModel === 'string' && /^[A-Za-z0-9._:/-]{1,128}$/.test(openaiModel)
    if (!((ALLOWED_OPENAI_MODELS as readonly string[]).includes(openaiModel) || (compatibleEnvConfigured && validCompatibleModel))) {
      return NextResponse.json({ error: 'Invalid OpenAI model' }, { status: 400 })
    }
    await prisma.setting.upsert({
      where: { key: 'openaiModel' },
      update: { value: openaiModel },
      create: { key: 'openaiModel', value: openaiModel },
    })
    await invalidateOnboardingAI()
    invalidateSettingsCache()
    return NextResponse.json({ saved: true })
  }

  // Save Anthropic key if provided
  if (anthropicApiKey !== undefined) {
    if (typeof anthropicApiKey !== 'string' || anthropicApiKey.trim() === '') {
      return NextResponse.json({ error: 'Invalid anthropicApiKey value' }, { status: 400 })
    }
    const trimmed = anthropicApiKey.trim()
    try {
      await prisma.setting.upsert({
        where: { key: 'anthropicApiKey' },
        update: { value: trimmed },
        create: { key: 'anthropicApiKey', value: trimmed },
      })
      await invalidateOnboardingAI()
      persistSecretEnv({ ANTHROPIC_API_KEY: trimmed })
      invalidateSettingsCache()
      return NextResponse.json({ saved: true })
    } catch (err) {
      console.error('Settings POST (anthropic) error:', err)
      return NextResponse.json(
        { error: `Failed to save: ${err instanceof Error ? err.message : String(err)}` },
        { status: 500 }
      )
    }
  }

  // Save OpenAI key if provided
  if (openaiApiKey !== undefined) {
    if (typeof openaiApiKey !== 'string' || openaiApiKey.trim() === '') {
      return NextResponse.json({ error: 'Invalid openaiApiKey value' }, { status: 400 })
    }
    const trimmed = openaiApiKey.trim()
    try {
      await prisma.setting.upsert({
        where: { key: 'openaiApiKey' },
        update: { value: trimmed },
        create: { key: 'openaiApiKey', value: trimmed },
      })
      await invalidateOnboardingAI()
      persistSecretEnv({ OPENAI_API_KEY: trimmed })
      invalidateSettingsCache()
      return NextResponse.json({ saved: true })
    } catch (err) {
      console.error('Settings POST (openai) error:', err)
      return NextResponse.json(
        { error: `Failed to save: ${err instanceof Error ? err.message : String(err)}` },
        { status: 500 }
      )
    }
  }

  // Save X OAuth credentials if provided
  const { xOAuthClientId, xOAuthClientSecret } = body
  const xKeys: { key: string; value: string | undefined }[] = [
    { key: 'x_oauth_client_id', value: xOAuthClientId },
    { key: 'x_oauth_client_secret', value: xOAuthClientSecret },
  ]
  const xToSave = xKeys.filter((k) => k.value !== undefined && k.value.trim() !== '')
  if (xToSave.length > 0) {
    try {
      for (const { key, value } of xToSave) {
        await prisma.setting.upsert({
          where: { key },
          update: { value: value!.trim() },
          create: { key, value: value!.trim() },
        })
      }
      return NextResponse.json({ saved: true })
    } catch (err) {
      console.error('Settings POST (X OAuth) error:', err)
      return NextResponse.json(
        { error: `Failed to save: ${err instanceof Error ? err.message : String(err)}` },
        { status: 500 },
      )
    }
  }

  return NextResponse.json({ error: 'No setting provided' }, { status: 400 })
}

export async function DELETE(request: NextRequest): Promise<NextResponse> {
  let body: { key?: string } = {}
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 })
  }

  const allowed = ['anthropicApiKey', 'openaiApiKey', 'xaiApiKey', 'geminiApiKey', 'x_oauth_client_id', 'x_oauth_client_secret']
  if (!body.key || !allowed.includes(body.key)) {
    return NextResponse.json({ error: 'Invalid key' }, { status: 400 })
  }

  const envKeys = body.key.endsWith('ApiKey')
    ? providerSecretEnvKeys(body.key as ProviderApiKeySetting)
    : []
  if (envKeys.length > 0) {
    try {
      writeSecretsFile(Object.fromEntries(envKeys.map((key) => [key, undefined])))
    } catch (err) {
      console.error('[settings] failed to remove key from local secret storage:', err)
      return NextResponse.json({ error: 'Failed to remove local secret storage' }, { status: 500 })
    }
  }

  try {
    await prisma.setting.deleteMany({ where: { key: body.key } })
    if (body.key.endsWith('ApiKey')) await invalidateOnboardingAI()
  } catch (err) {
    console.error('[settings] failed to remove key from database:', err)
    return NextResponse.json({ error: 'Failed to remove saved setting' }, { status: 500 })
  }

  if (envKeys.length > 0) {
    for (const key of envKeys) delete process.env[key]
  }
  invalidateSettingsCache()
  return NextResponse.json({ deleted: true })
}
