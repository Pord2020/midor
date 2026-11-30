import fs from 'node:fs'
import path from 'node:path'
import { createHash, randomUUID } from 'node:crypto'
import { NextRequest, NextResponse } from 'next/server'
import prisma from '@/lib/db'
import { streamAskAnswer } from '@/lib/ask'
import { persistSecret, readSecret, writeSecretsFile } from '@/lib/desktop-secrets'
import {
  defaultProviderModel,
  providerApiKeySetting,
  providerModelSetting,
  type ConfiguredAIProvider,
} from '@/lib/provider-config'
import {
  PROVIDER_ERROR_COPY,
  verifyProviderCandidate,
  type ProviderVerificationResult,
} from '@/lib/provider-verification'
import { invalidateSettingsCache } from '@/lib/settings'
import {
  canCompleteOnboarding,
  isLegacyInstallation,
  isProviderVerified,
  milestonesFromSettings,
  ONBOARDING_KEYS,
  providerVerificationStamp,
  sanitizeDisplayName,
} from '@/lib/onboarding'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

type Provider = ConfiguredAIProvider
const PROVIDERS = new Set<Provider>(['anthropic', 'openai', 'xai', 'gemini'])
const activeProviderChecks = new Map<string, Promise<ProviderVerificationResult>>()

const PROVIDER_SECRET_ENV: Record<Provider, readonly string[]> = {
  anthropic: ['ANTHROPIC_API_KEY'],
  openai: ['OPENAI_API_KEY'],
  xai: ['XAI_API_KEY', 'GROK_API_KEY'],
  gemini: ['GEMINI_API_KEY'],
}

function attachProviderSecret(settings: Map<string, string>): Map<string, string> {
  const copy = new Map(settings)
  const provider = copy.get('aiProvider') as Provider | undefined
  if (!provider || !PROVIDERS.has(provider)) return copy
  const secret = readSecret(...PROVIDER_SECRET_ENV[provider])
  if (secret) copy.set(providerApiKeySetting(provider), secret)
  return copy
}

async function upsert(key: string, value: string) {
  await prisma.setting.upsert({ where: { key }, update: { value }, create: { key, value } })
}

function validateVault(requested: string): { ok: true; path: string } | { ok: false; error: string } {
  try {
    if (!path.isAbsolute(requested.trim())) return { ok: false, error: 'Escribe una ruta absoluta.' }
    const real = fs.realpathSync(path.resolve(requested.trim()))
    if (!fs.statSync(real).isDirectory()) return { ok: false, error: 'La ruta no es una carpeta.' }
    fs.accessSync(real, fs.constants.R_OK | fs.constants.W_OK)
    const obsidian = path.join(real, '.obsidian')
    if (!fs.existsSync(obsidian) || !fs.statSync(obsidian).isDirectory()) {
      return {
        ok: false,
        error: 'Abre esta carpeta como vault en Obsidian y vuelve a verificarla. Falta el handshake .obsidian.',
      }
    }
    const probe = path.join(real, `.midor-write-check-${randomUUID()}`)
    fs.writeFileSync(probe, 'Midor write check', { flag: 'wx' })
    fs.unlinkSync(probe)
    return { ok: true, path: real }
  } catch {
    console.warn('[onboarding.vault] vault verification failed')
    return {
      ok: false,
      error: 'Midor no puede leer y escribir este vault. Revisa permisos y vuelve a intentar.',
    }
  }
}

async function verifyProviderUpstream(
  provider: Provider,
  key: string,
  model: string,
): Promise<ProviderVerificationResult> {
  const checkId = createHash('sha256').update(`${provider}\0${model}\0${key}`).digest('hex')
  const existing = activeProviderChecks.get(checkId)
  if (existing) return existing

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 20_000)
  const pending = verifyProviderCandidate({ provider, key, model, signal: controller.signal })
  activeProviderChecks.set(checkId, pending)
  try {
    return await pending
  } finally {
    clearTimeout(timer)
    activeProviderChecks.delete(checkId)
  }
}

function parseAskEvents(raw: string): { answer: string; sourceIds: string[] } {
  let answer = ''
  let sourceIds: string[] = []
  for (const line of raw.split('\n')) {
    if (!line.startsWith('data:')) continue
    try {
      const event = JSON.parse(line.slice(5).trim()) as { type?: string; data?: unknown }
      if (event.type === 'delta' && typeof event.data === 'string') answer += event.data
      if (event.type === 'sources' && Array.isArray(event.data)) {
        sourceIds = event.data.flatMap((source) => {
          if (!source || typeof source !== 'object') return []
          const row = source as { id?: unknown; sourceId?: unknown }
          return [row.id, row.sourceId].filter((id): id is string => typeof id === 'string')
        })
      }
    } catch {
      // Ignore malformed/heartbeat lines; final verification remains fail-closed.
    }
  }
  return { answer: answer.trim(), sourceIds }
}

export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const action = body.action

  const completed = await prisma.setting.findUnique({ where: { key: ONBOARDING_KEYS.completed } })
  if (completed?.value === '1') {
    return NextResponse.json({ error: 'La configuración inicial ya fue completada.' }, { status: 409 })
  }

  if (action === 'profile') {
    const name = sanitizeDisplayName(body.name)
    if (!name) return NextResponse.json({ error: 'Escribe un nombre de 2 a 50 caracteres.' }, { status: 400 })
    const [bookmarkCount, existingSettings] = await Promise.all([
      prisma.bookmark.count(),
      prisma.setting.findMany({ select: { key: true, value: true } }),
    ])
    const legacy = isLegacyInstallation({ bookmarkCount, settings: existingSettings })
    const writes = [
      prisma.setting.upsert({ where: { key: ONBOARDING_KEYS.name }, update: { value: name }, create: { key: ONBOARDING_KEYS.name, value: name } }),
    ]
    if (!legacy) {
      writes.push(prisma.setting.upsert({ where: { key: ONBOARDING_KEYS.started }, update: { value: '1' }, create: { key: ONBOARDING_KEYS.started, value: '1' } }))
    }
    await prisma.$transaction(writes)
    return NextResponse.json({ ok: true, name })
  }

  if (action === 'provider') {
    const provider = body.provider
    if (typeof provider !== 'string' || !PROVIDERS.has(provider as Provider)) {
      return NextResponse.json({ error: 'Proveedor inválido.' }, { status: 400 })
    }
    const selected = provider as Provider
    const candidateKey = typeof body.apiKey === 'string' ? body.apiKey.trim() : ''
    if (candidateKey.length < 8 || candidateKey.length > 2_048) {
      return NextResponse.json({ error: 'Escribe una API key válida para probarla.' }, { status: 400 })
    }

    if (process.env.MIDOR_LLM_PROVIDER?.trim()) {
      return NextResponse.json({
        error: 'Esta instalación administra el proveedor por variables MIDOR_LLM_*. Retira esa configuración para usar BYOK desde la aplicación.',
      }, { status: 409 })
    }

    const modelKey = providerModelSetting(selected)
    const modelRow = await prisma.setting.findUnique({ where: { key: modelKey } })
    const envModel = selected === 'openai'
      ? process.env.MIDOR_LLM_MODEL
      : selected === 'gemini'
          ? process.env.GEMINI_MODEL
          : undefined
    const model = modelRow?.value?.trim() || envModel?.trim() || defaultProviderModel(selected)
    const upstream = await verifyProviderUpstream(selected, candidateKey, model)
    if (!upstream.ok) {
      return NextResponse.json({ error: PROVIDER_ERROR_COPY[upstream.code], code: upstream.code }, { status: 409 })
    }

    const nextSettings = new Map<string, string>([
      ['aiProvider', selected],
      [providerApiKeySetting(selected), candidateKey],
      [modelKey, model],
    ])
    const stamp = providerVerificationStamp(nextSettings)
    if (!stamp) return NextResponse.json({ error: 'No se pudo sellar la configuración verificada.' }, { status: 500 })
    persistSecret(PROVIDER_SECRET_ENV[selected][0]!, candidateKey)
    await prisma.$transaction([
      prisma.setting.deleteMany({ where: { key: providerApiKeySetting(selected) } }),
      prisma.setting.upsert({ where: { key: 'aiProvider' }, update: { value: selected }, create: { key: 'aiProvider', value: selected } }),
      prisma.setting.upsert({ where: { key: modelKey }, update: { value: model }, create: { key: modelKey, value: model } }),
      prisma.setting.upsert({ where: { key: ONBOARDING_KEYS.providerVerified }, update: { value: stamp }, create: { key: ONBOARDING_KEYS.providerVerified, value: stamp } }),
      prisma.setting.deleteMany({ where: { key: ONBOARDING_KEYS.questionVerified } }),
    ])
    invalidateSettingsCache()
    return NextResponse.json({ ok: true })
  }

  if (action === 'vault') {
    if (typeof body.path !== 'string') return NextResponse.json({ error: 'Escribe la ruta del vault.' }, { status: 400 })
    if (process.env.NODE_ENV === 'production' && process.env.MIDOR_DESKTOP !== '1') {
      return NextResponse.json({ error: 'El vault sólo se puede conectar desde la app local.' }, { status: 403 })
    }
    const checked = validateVault(body.path)
    if (!checked.ok) return NextResponse.json({ error: checked.error }, { status: 400 })
    writeSecretsFile({ MIDOR_VAULT_PATH: checked.path })
    process.env.MIDOR_VAULT_PATH = checked.path
    await prisma.$transaction([
      prisma.setting.upsert({ where: { key: 'vaultPath' }, update: { value: checked.path }, create: { key: 'vaultPath', value: checked.path } }),
      prisma.setting.upsert({ where: { key: ONBOARDING_KEYS.vaultVerified }, update: { value: checked.path }, create: { key: ONBOARDING_KEYS.vaultVerified, value: checked.path } }),
      prisma.setting.deleteMany({ where: { key: { in: [ONBOARDING_KEYS.sourceId, ONBOARDING_KEYS.questionVerified] } } }),
    ])
    return NextResponse.json({ ok: true, path: checked.path })
  }

  if (action === 'source') {
    if (typeof body.bookmarkId !== 'string') return NextResponse.json({ error: 'Falta la fuente importada.' }, { status: 400 })
    const [bookmark, vaultRow] = await Promise.all([
      prisma.bookmark.findUnique({ where: { id: body.bookmarkId } }),
      prisma.setting.findUnique({ where: { key: ONBOARDING_KEYS.vaultVerified } }),
    ])
    if (!bookmark || !vaultRow) return NextResponse.json({ error: 'La fuente aún no está en el índice.' }, { status: 409 })
    const file = bookmark.vaultPath
      ? path.isAbsolute(bookmark.vaultPath) ? bookmark.vaultPath : path.join(vaultRow.value, bookmark.vaultPath)
      : path.join(vaultRow.value, bookmark.sourceId)
    const relative = path.relative(vaultRow.value, file)
    if (relative.startsWith('..') || path.isAbsolute(relative) || !fs.existsSync(file)) {
      return NextResponse.json({ error: 'La fuente no está dentro del vault verificado.' }, { status: 409 })
    }
    await prisma.$transaction([
      prisma.setting.upsert({ where: { key: ONBOARDING_KEYS.sourceId }, update: { value: bookmark.id }, create: { key: ONBOARDING_KEYS.sourceId, value: bookmark.id } }),
      prisma.setting.deleteMany({ where: { key: ONBOARDING_KEYS.questionVerified } }),
    ])
    return NextResponse.json({ ok: true, bookmark: { id: bookmark.id, title: bookmark.title, sourceId: bookmark.sourceId } })
  }

  if (action === 'question') {
    const question = typeof body.question === 'string' ? body.question.trim() : ''
    if (question.length < 8) return NextResponse.json({ error: 'Haz una pregunta más específica.' }, { status: 400 })
    const sourceRow = await prisma.setting.findUnique({ where: { key: ONBOARDING_KEYS.sourceId } })
    if (!sourceRow) return NextResponse.json({ error: 'Primero importa y verifica una fuente.' }, { status: 409 })
    const bookmark = await prisma.bookmark.findUnique({ where: { id: sourceRow.value } })
    if (!bookmark) return NextResponse.json({ error: 'La fuente verificada ya no está en el índice.' }, { status: 409 })
    const allSettings = attachProviderSecret(new Map((await prisma.setting.findMany()).map((row) => [row.key, row.value])))
    if (!isProviderVerified(allSettings)) {
      return NextResponse.json({ error: 'Vuelve a probar el proveedor activo antes de preguntar.' }, { status: 409 })
    }
    const response = await streamAskAnswer({
      question,
      sourceId: bookmark.id,
    })
    const parsed = parseAskEvents(await response.text())
    const citesSource = parsed.sourceIds.includes(bookmark.id) || parsed.sourceIds.includes(bookmark.sourceId)
    const useful = parsed.answer.length >= 20 && !/No hay IA configurada|Error al generar|Ocurrió un error/i.test(parsed.answer)
    if (!useful || !citesSource) {
      return NextResponse.json({ error: 'La IA no respondió usando tu fuente. Revisa el proveedor o reformula la pregunta.' }, { status: 409 })
    }
    await upsert(ONBOARDING_KEYS.questionVerified, allSettings.get(ONBOARDING_KEYS.providerVerified)!)
    return NextResponse.json({ ok: true, answer: parsed.answer, source: { id: bookmark.id, title: bookmark.title } })
  }

  if (action === 'complete') {
    const rows = await prisma.setting.findMany()
    const settings = attachProviderSecret(new Map(rows.map((row) => [row.key, row.value])))
    const milestones = milestonesFromSettings(settings)
    if (!canCompleteOnboarding(milestones)) {
      return NextResponse.json({ error: 'Completa y verifica todos los pasos antes de terminar.', milestones }, { status: 409 })
    }
    if (!isProviderVerified(settings)) {
      return NextResponse.json({ error: 'El proveedor activo cambió. Vuelve a probarlo.' }, { status: 409 })
    }
    const vault = validateVault(settings.get(ONBOARDING_KEYS.vaultVerified) ?? '')
    const sourceId = settings.get(ONBOARDING_KEYS.sourceId)
    const source = sourceId ? await prisma.bookmark.findUnique({ where: { id: sourceId } }) : null
    if (!vault.ok || !source) return NextResponse.json({ error: 'El vault o la fuente dejaron de estar disponibles.' }, { status: 409 })
    await upsert(ONBOARDING_KEYS.completed, '1')
    return NextResponse.json({ ok: true })
  }

  return NextResponse.json({ error: 'Acción inválida.' }, { status: 400 })
}
