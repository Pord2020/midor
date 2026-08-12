import { NextRequest, NextResponse } from 'next/server'
import prisma from '@/lib/db'
import {
  defaultProviderModel,
  providerApiKeySetting,
  providerModelSetting,
  type ConfiguredAIProvider,
} from '@/lib/provider-config'
import { PROVIDER_ERROR_COPY, verifyProviderCandidate } from '@/lib/provider-verification'

const PROVIDERS = new Set<ConfiguredAIProvider>(['anthropic', 'openai', 'xai', 'gemini'])

export async function POST(request: NextRequest): Promise<NextResponse> {
  let body: { provider?: string; candidateKey?: string } = {}
  try {
    const text = await request.text()
    if (text.trim()) body = JSON.parse(text) as { provider?: string; candidateKey?: string }
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })
  }

  if (!body.provider || !PROVIDERS.has(body.provider as ConfiguredAIProvider)) {
    return NextResponse.json({ error: 'Unknown provider' }, { status: 400 })
  }
  const provider = body.provider as ConfiguredAIProvider
  const [keyRow, modelRow] = await Promise.all([
    prisma.setting.findUnique({ where: { key: providerApiKeySetting(provider) } }),
    prisma.setting.findUnique({ where: { key: providerModelSetting(provider) } }),
  ])
  const candidateKey = typeof body.candidateKey === 'string' ? body.candidateKey.trim() : ''
  if (candidateKey && (candidateKey.length < 8 || candidateKey.length > 2_048)) {
    return NextResponse.json({ working: false, error: 'La API key no tiene un formato válido.', code: 'invalid_key' })
  }
  const key = candidateKey || keyRow?.value?.trim()
  if (!key) return NextResponse.json({ working: false, error: 'Guarda una API key antes de probarla.', code: 'invalid_key' })

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 20_000)
  try {
    const result = await verifyProviderCandidate({
      provider,
      key,
      model: modelRow?.value?.trim() || defaultProviderModel(provider),
      signal: controller.signal,
    })
    return result.ok
      ? NextResponse.json({ working: true })
      : NextResponse.json({ working: false, error: PROVIDER_ERROR_COPY[result.code], code: result.code })
  } finally {
    clearTimeout(timer)
  }
}
