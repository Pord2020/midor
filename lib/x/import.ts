/**
 * Import X bookmarks into SQLite (needsSync) using official API or manual file.
 * Never overwrites user-edited vault notes; writing to vault uses existing pipeline later.
 */
import fs from 'fs'
import prisma from '@/lib/db'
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

export async function createSyncJob(kind: 'window_7d' | 'backfill_60d' | 'manual_file', windowDays: number) {
  const cutoffAt = new Date(Date.now() - windowDays * 86400000)
  // Rough estimate: ~1 page per 100 bookmarks; unknown count → estimate pages for window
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
}

export async function getJob(id: string) {
  return prisma.xSyncJob.findUnique({ where: { id } })
}

export async function listJobs(limit = 10) {
  return prisma.xSyncJob.findMany({ orderBy: { createdAt: 'desc' }, take: limit })
}

export async function requestCancel(jobId: string) {
  return prisma.xSyncJob.update({
    where: { id: jobId },
    data: { cancelRequested: true },
  })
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

export async function runOfficialImport(jobId: string, opts?: {
  fetchImpl?: typeof fetch
  baseUrl?: string
  accessToken?: string
  userId?: string
}) {
  const job = await prisma.xSyncJob.findUnique({ where: { id: jobId } })
  if (!job) throw new Error('Job no encontrado')
  if (job.status === 'cancelled') return job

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
    await prisma.xSyncJob.update({
      where: { id: jobId },
      data: {
        status: cancelled ? 'cancelled' : 'done',
        found: result.counters.found || found,
        created,
        duplicated,
        updated,
        errors,
        cursor: result.lastCursor,
        finishedAt: new Date(),
      },
    })

    await prisma.setting.upsert({
      where: { key: 'x_last_sync' },
      create: { key: 'x_last_sync', value: new Date().toISOString() },
      update: { value: new Date().toISOString() },
    })

    return prisma.xSyncJob.findUnique({ where: { id: jobId } })
  } catch (e) {
    await prisma.xSyncJob.update({
      where: { id: jobId },
      data: {
        status: 'error',
        errorMessage: e instanceof Error ? e.message : String(e),
        finishedAt: new Date(),
        found,
        created,
        duplicated,
        updated,
        errors,
      },
    })
    throw e
  }
}

/**
 * Manual import from user-exported JSON (official archive or Midor fixture format).
 * Expected: { data: Tweet[], includes?: { users, media } } or array of tweets.
 */
export async function importFromManualFile(filePath: string, jobId?: string) {
  const raw = fs.readFileSync(filePath, 'utf8')
  const parsed = JSON.parse(raw) as
    | { data?: XBookmarkTweet[]; includes?: { users?: XUser[]; media?: XMedia[] } }
    | XBookmarkTweet[]

  const tweets = Array.isArray(parsed) ? parsed : parsed.data ?? []
  const users = new Map<string, XUser>()
  const media = new Map<string, XMedia>()
  if (!Array.isArray(parsed)) {
    for (const u of parsed.includes?.users ?? []) users.set(u.id, u)
    for (const m of parsed.includes?.media ?? []) media.set(m.media_key, m)
  }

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
  const estimateReads = windowDays >= 60 ? 25 : windowDays >= 7 ? 8 : 3
  return {
    windowDays,
    ...estimateBookmarkCost(estimateReads),
    rateLimitNote: 'Límite documentado: 180 solicitudes / 15 minutos / usuario.',
  }
}
