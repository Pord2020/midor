/**
 * Import X bookmarks into SQLite (needsSync) using official API or manual file.
 * Never overwrites user-edited vault notes; writing to vault uses existing pipeline later.
 */
import fs from 'fs'
import prisma from '@/lib/db'
import type { XSyncJob } from '@/app/generated/prisma/client'
import {
  estimateBookmarkCost,
  iterateBookmarks,
  normalizeTweet,
  type NormalizedBookmark,
  type XBookmarkTweet,
  type XMedia,
  type XUser,
} from '@/lib/x/bookmarks-api'
import { getValidAccessToken, readStoredTokens } from '@/lib/x/oauth'

let syncJobCreationTail: Promise<void> = Promise.resolve()
const activeImportRuns = new Map<string, Promise<XSyncJob | null>>()
const activeImportControllers = new Map<string, AbortController>()

async function withSyncJobCreationLock<T>(work: () => Promise<T>): Promise<T> {
  const previous = syncJobCreationTail
  let release!: () => void
  syncJobCreationTail = new Promise<void>((resolve) => {
    release = resolve
  })
  await previous
  try {
    return await work()
  } finally {
    release()
  }
}

/** Prevent duplicate concurrent jobs of the same kind/window in the desktop server process. */
export async function createSyncJob(
  kind: 'window_7d' | 'backfill_60d' | 'manual_file',
  windowDays: number,
) {
  return withSyncJobCreationLock(async () => {
    if (kind === 'manual_file') {
      return prisma.xSyncJob.create({
        data: {
          kind,
          status: 'pending',
          windowDays,
          cutoffAt: null,
          estimateReads: null,
        },
      })
    }
    const active = await prisma.xSyncJob.findFirst({
      where: {
        kind,
        windowDays,
        status: { in: ['pending', 'running', 'paused'] },
      },
      orderBy: { createdAt: 'desc' },
    })
    if (active?.status === 'paused') {
      return prisma.xSyncJob.update({
        where: { id: active.id },
        data: {
          status: 'pending',
          cancelRequested: false,
          errorMessage: null,
          finishedAt: null,
        },
      })
    }
    if (active) return active

    const cutoffAt = new Date(Date.now() - windowDays * 86400000)
    const estimateReads = kind === 'backfill_60d' ? 20 : 5
    return prisma.xSyncJob.create({
      data: {
        kind,
        status: 'pending',
        windowDays,
        cutoffAt,
        estimateReads,
      },
    })
  })
}

export async function getJob(id: string): Promise<XSyncJob | null> {
  const job = await prisma.xSyncJob.findUnique({ where: { id } })
  if (job?.status === 'running' && !activeImportRuns.has(job.id)) {
    return prisma.xSyncJob.update({
      where: { id: job.id },
      data: {
        status: 'paused',
        errorMessage: 'La app se reinició durante la importación; reanuda el mismo job.',
      },
    })
  }
  return job
}

export async function listJobs(limit = 10) {
  const jobs = await prisma.xSyncJob.findMany({ orderBy: { createdAt: 'desc' }, take: limit })
  const interrupted = jobs.filter(
    (job) => job.status === 'running' && !activeImportRuns.has(job.id),
  )
  if (interrupted.length === 0) return jobs
  const ids = interrupted.map((job) => job.id)
  await prisma.xSyncJob.updateMany({
    where: { id: { in: ids }, status: 'running' },
    data: {
      status: 'paused',
      errorMessage: 'La app se reinició durante la importación; reanuda el mismo job.',
    },
  })
  return jobs.map((job) =>
    ids.includes(job.id)
      ? {
          ...job,
          status: 'paused',
          errorMessage: 'La app se reinició durante la importación; reanuda el mismo job.',
        }
      : job,
  )
}

export async function requestCancel(jobId: string) {
  const job = await prisma.xSyncJob.update({
    where: { id: jobId },
    data: { cancelRequested: true },
  })
  activeImportControllers.get(jobId)?.abort()
  return job
}

async function upsertNormalized(n: NormalizedBookmark): Promise<'created' | 'duplicated' | 'updated'> {
  const existing = await prisma.bookmark.findUnique({ where: { sourceId: n.sourceId } })
  if (existing) {
    // Do not clobber user content if already enriched from vault
    if (existing.source === 'vault' && existing.vaultPath) {
      return 'duplicated'
    }
    await prisma.bookmark.update({
      where: { id: existing.id },
      data: {
        text: n.text || existing.text,
        authorHandle: n.authorHandle ?? existing.authorHandle,
        authorName: n.authorName ?? existing.authorName,
        tweetCreatedAt: n.tweetCreatedAt ?? existing.tweetCreatedAt,
        rawJson: n.rawJson,
        source: existing.source === 'vault' ? existing.source : 'bookmark',
        sourceType: existing.sourceType || 'twitter',
        // needsSync flag via status
        status: existing.vaultPath ? existing.status : 'needsSync',
      },
    })
    return existing.text === n.text ? 'duplicated' : 'updated'
  }

  await prisma.bookmark.create({
    data: {
      sourceId: n.sourceId,
      sourceType: 'twitter',
      title: n.text.slice(0, 120) || `X ${n.sourceId}`,
      text: n.text,
      content: n.text,
      authorHandle: n.authorHandle,
      authorName: n.authorName,
      tweetCreatedAt: n.tweetCreatedAt,
      rawJson: n.rawJson,
      source: 'bookmark',
      status: 'needsSync',
      entities: JSON.stringify({ sourceUrl: n.url, media: n.mediaUrls }),
    },
  })
  return 'created'
}

export function runOfficialImport(jobId: string, opts?: {
  fetchImpl?: typeof fetch
  baseUrl?: string
  accessToken?: string
  userId?: string
}) {
  const active = activeImportRuns.get(jobId)
  if (active) return active
  const run = runOfficialImportOnce(jobId, opts).finally(() => {
    activeImportRuns.delete(jobId)
    activeImportControllers.delete(jobId)
  })
  activeImportRuns.set(jobId, run)
  return run
}

async function runOfficialImportOnce(jobId: string, opts?: {
  fetchImpl?: typeof fetch
  baseUrl?: string
  accessToken?: string
  userId?: string
}) {
  const job = await prisma.xSyncJob.findUnique({ where: { id: jobId } })
  if (!job) throw new Error('Job no encontrado')
  if (job.status === 'cancelled' || job.cancelRequested) {
    return prisma.xSyncJob.update({
      where: { id: jobId },
      data: { status: 'cancelled', finishedAt: job.finishedAt ?? new Date() },
    })
  }

  const token = opts?.accessToken ?? (await getValidAccessToken())
  const stored = readStoredTokens()
  const userId = opts?.userId ?? stored.userId
  if (!token || !userId) {
    await prisma.xSyncJob.update({
      where: { id: jobId },
      data: { status: 'error', errorMessage: 'Cuenta X no conectada (OAuth requerido)' },
    })
    throw new Error('Cuenta X no conectada')
  }

  await prisma.xSyncJob.update({
    where: { id: jobId },
    data: { status: 'running', startedAt: new Date(), errorMessage: null },
  })

  const controller = new AbortController()
  activeImportControllers.set(jobId, controller)

  const cutoffAt = job.cutoffAt ?? new Date(Date.now() - job.windowDays * 86400000)
  let created = job.created
  let duplicated = job.duplicated
  let updated = job.updated
  let found = job.found
  let errors = job.errors

  try {
    const result = await iterateBookmarks({
      accessToken: token,
      userId,
      cutoffAt,
      startCursor: job.cursor,
      fetchImpl: opts?.fetchImpl,
      baseUrl: opts?.baseUrl,
      signal: controller.signal,
      shouldCancel: async () => {
        const j = await prisma.xSyncJob.findUnique({ where: { id: jobId } })
        return Boolean(j?.cancelRequested)
      },
      onPage: async (_page, normalized) => {
        for (const n of normalized) {
          try {
            const r = await upsertNormalized(n)
            if (r === 'created') created++
            else if (r === 'duplicated') duplicated++
            else updated++
          } catch {
            errors++
          }
        }
        found += normalized.length
        await prisma.xSyncJob.update({
          where: { id: jobId },
          data: {
            found,
            created,
            duplicated,
            updated,
            errors,
            cursor: _page.nextToken,
          },
        })
      },
    })

    const cancelled = result.stoppedReason === 'cancelled'
    const complete = result.stoppedReason === 'end' || result.stoppedReason === 'cutoff'
    const paused = result.stoppedReason === 'rate_limit_exhausted' || result.stoppedReason === 'max_pages'
    const finalErrors = errors + result.counters.errors
    const finalStatus = cancelled ? 'cancelled' : complete ? 'done' : paused ? 'paused' : 'error'
    const errorMessage =
      result.stoppedReason === 'rate_limit_exhausted'
        ? 'Rate limit agotado; reanuda el mismo job más tarde.'
        : result.stoppedReason === 'max_pages'
          ? 'Importación parcial: se alcanzó el límite de páginas; reanuda el mismo job.'
          : finalStatus === 'error'
            ? `Importación detenida: ${result.stoppedReason}`
            : null
    await prisma.xSyncJob.update({
      where: { id: jobId },
      data: {
        status: finalStatus,
        found,
        created,
        duplicated,
        updated,
        errors: finalErrors,
        errorMessage,
        cursor: result.lastCursor,
        finishedAt: new Date(),
      },
    })

    if (complete) {
      await prisma.setting.upsert({
        where: { key: 'x_last_sync' },
        create: { key: 'x_last_sync', value: new Date().toISOString() },
        update: { value: new Date().toISOString() },
      })
    }

    return prisma.xSyncJob.findUnique({ where: { id: jobId } })
  } catch (e) {
    const cancelled = controller.signal.aborted || (e instanceof Error && e.name === 'AbortError')
    await prisma.xSyncJob.update({
      where: { id: jobId },
      data: {
        status: cancelled ? 'cancelled' : 'error',
        errorMessage: cancelled ? null : e instanceof Error ? e.message : String(e),
        finishedAt: new Date(),
        found,
        created,
        duplicated,
        updated,
        errors,
      },
    })
    if (cancelled) return prisma.xSyncJob.findUnique({ where: { id: jobId } })
    throw e
  }
}

/** Hard limits for manual JSON import (honest rejection, no silent truncate of payload). */
export const MANUAL_IMPORT_MAX_BYTES = 5 * 1024 * 1024
export const MANUAL_IMPORT_MAX_ITEMS = 5_000
export const MANUAL_IMPORT_MAX_DEPTH = 8

function jsonDepth(value: unknown, depth = 0): number {
  if (depth > MANUAL_IMPORT_MAX_DEPTH) return depth
  if (value && typeof value === 'object') {
    if (Array.isArray(value)) {
      let max = depth
      for (const item of value.slice(0, 20)) {
        max = Math.max(max, jsonDepth(item, depth + 1))
      }
      return max
    }
    let max = depth
    for (const v of Object.values(value as Record<string, unknown>).slice(0, 40)) {
      max = Math.max(max, jsonDepth(v, depth + 1))
    }
    return max
  }
  return depth
}

export function parseManualImportPayload(raw: string): {
  tweets: XBookmarkTweet[]
  users: Map<string, XUser>
  media: Map<string, XMedia>
} {
  if (!raw || !raw.trim()) {
    throw new Error('Payload vacío')
  }
  if (Buffer.byteLength(raw, 'utf8') > MANUAL_IMPORT_MAX_BYTES) {
    throw new Error(`Payload demasiado grande (máx ${MANUAL_IMPORT_MAX_BYTES} bytes)`)
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    throw new Error('JSON corrupto o inválido')
  }
  if (jsonDepth(parsed) > MANUAL_IMPORT_MAX_DEPTH) {
    throw new Error(`JSON demasiado anidado (máx profundidad ${MANUAL_IMPORT_MAX_DEPTH})`)
  }

  const tweets = Array.isArray(parsed)
    ? (parsed as XBookmarkTweet[])
    : ((parsed as { data?: XBookmarkTweet[] }).data ?? [])

  if (!Array.isArray(tweets) || tweets.length === 0) {
    throw new Error('Payload sin tweets (data vacío)')
  }
  if (tweets.length > MANUAL_IMPORT_MAX_ITEMS) {
    throw new Error(`Demasiados items (máx ${MANUAL_IMPORT_MAX_ITEMS})`)
  }

  const users = new Map<string, XUser>()
  const media = new Map<string, XMedia>()
  if (!Array.isArray(parsed) && parsed && typeof parsed === 'object') {
    const inc = (parsed as { includes?: { users?: XUser[]; media?: XMedia[] } }).includes
    for (const u of inc?.users ?? []) {
      if (u?.id) users.set(u.id, u)
    }
    for (const m of inc?.media ?? []) {
      if (m?.media_key) media.set(m.media_key, m)
    }
  }
  return { tweets, users, media }
}

/**
 * Manual import from user-exported JSON (official archive or Midor fixture format).
 * Expected: { data: Tweet[], includes?: { users, media } } or array of tweets.
 */
export async function importFromManualFile(filePath: string, jobId?: string) {
  if (!fs.existsSync(filePath)) throw new Error('Archivo no encontrado')
  const st = fs.statSync(filePath)
  if (st.size > MANUAL_IMPORT_MAX_BYTES) {
    throw new Error(`Archivo demasiado grande (máx ${MANUAL_IMPORT_MAX_BYTES} bytes)`)
  }
  const raw = fs.readFileSync(filePath, 'utf8')
  return importFromManualPayload(raw, jobId)
}

/** Import a user-selected JSON payload without staging it in a predictable temp path. */
export async function importFromManualPayload(raw: string, jobId?: string) {
  const { tweets, users, media } = parseManualImportPayload(raw)

  const job = jobId
    ? await prisma.xSyncJob.findUnique({ where: { id: jobId } })
    : await createSyncJob('manual_file', 0)

  if (!job) throw new Error('No job')
  await prisma.xSyncJob.update({
    where: { id: job.id },
    data: { status: 'running', startedAt: new Date() },
  })

  let created = 0
  let duplicated = 0
  let updated = 0
  let errors = 0

  for (const t of tweets) {
    try {
      if (!t?.id) {
        errors++
        continue
      }
      const n = normalizeTweet(t, users, media)
      const r = await upsertNormalized(n)
      if (r === 'created') created++
      else if (r === 'duplicated') duplicated++
      else updated++
    } catch {
      errors++
    }
  }

  return prisma.xSyncJob.update({
    where: { id: job.id },
    data: {
      status: 'done',
      found: tweets.length,
      created,
      duplicated,
      updated,
      errors,
      finishedAt: new Date(),
    },
  })
}

export function previewImportCost(windowDays: number) {
  const estimatedRequests = windowDays >= 60 ? 25 : windowDays >= 7 ? 8 : 3
  return {
    windowDays,
    estimatedRequests,
    maxResultsPerRequest: 100,
    reads: null,
    usdEstimate: null,
    ownedReadUsdPerResource: estimateBookmarkCost(1).usdEstimate,
    disclaimer:
      'El costo depende de los recursos devueltos, no del número de solicitudes. Revisa el saldo y precio vigente en X Developer Console.',
    docsUrl: 'https://docs.x.com/x-api/getting-started/pricing',
    rateLimitNote: 'Límite documentado: 180 solicitudes / 15 minutos / usuario.',
  }
}
