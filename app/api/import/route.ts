import { NextRequest, NextResponse } from 'next/server'
import { redactDiagnostic } from '@/lib/redact-diagnostic'
import prisma from '@/lib/db'
import { parseBookmarksJson } from '@/lib/parser'

const MAX_IMPORT_BYTES = 5 * 1024 * 1024
const MAX_IMPORT_ITEMS = 5_000

export async function POST(request: NextRequest): Promise<NextResponse> {
  let formData: FormData
  try {
    formData = await request.formData()
  } catch {
    return NextResponse.json({ error: 'Failed to parse form data' }, { status: 400 })
  }

  const sourceParam = (formData.get('source') as string | null)?.trim()
  const file = formData.get('file')
  if (!file || !(file instanceof Blob)) {
    return NextResponse.json(
      { error: 'Missing required field: file' },
      { status: 400 }
    )
  }
  if (file.size > MAX_IMPORT_BYTES) {
    return NextResponse.json({ error: 'Archivo demasiado grande (máx. 5 MB).' }, { status: 413 })
  }

  const filename =
    file instanceof File ? file.name : 'bookmarks.json'

  let jsonString: string
  try {
    jsonString = await file.text()
  } catch {
    return NextResponse.json({ error: 'Failed to read file content' }, { status: 400 })
  }

  // Create an import job to track progress
  const importJob = await prisma.importJob.create({
    data: {
      filename,
      status: 'processing',
      totalCount: 0,
      processedCount: 0,
    },
  })

  let parsedBookmarks
  try {
    parsedBookmarks = parseBookmarksJson(jsonString)
    if (parsedBookmarks.length > MAX_IMPORT_ITEMS) throw new Error('El archivo supera 5.000 elementos')
  } catch (err) {
    await prisma.importJob.update({
      where: { id: importJob.id },
      data: {
        status: 'error',
        errorMessage: err instanceof Error ? err.message : String(err),
      },
    })
    return NextResponse.json(
      { error: 'El JSON no cumple el formato o los límites de importación.' },
      { status: 422 }
    )
  }

  // Determine source: formData param > JSON field > default "bookmark"
  let jsonSource: string | undefined
  try {
    const parsed = JSON.parse(jsonString)
    if (typeof parsed?.source === 'string') jsonSource = parsed.source
  } catch { /* already parsed above */ }
  const source = (sourceParam === 'like' || sourceParam === 'bookmark')
    ? sourceParam
    : (jsonSource === 'like' ? 'like' : 'bookmark')

  await prisma.importJob.update({
    where: { id: importJob.id },
    data: { totalCount: parsedBookmarks.length },
  })

  // ── GitHub repo detection ──────────────────────────────────────────────────
  const GITHUB_RE = /github\.com\/([a-zA-Z0-9_.-]+)\/([a-zA-Z0-9_.-]+)/i

  function extractGithubRepo(text: string, urls: string[]): string | null {
    const sources = [...urls, text]
    for (const src of sources) {
      const m = src.match(GITHUB_RE)
      if (m) {
        const owner = m[1], repo = m[2].replace(/[^a-zA-Z0-9_.-]/g, '')
        if (owner && repo && owner !== 'sponsors' && owner !== 'orgs') {
          return JSON.stringify({ fullName: `${owner}/${repo}`, stars: 0, language: null, isArchived: false })
        }
      }
    }
    return null
  }

  let importedCount = 0
  let skippedCount = 0

  for (const bookmark of parsedBookmarks) {
    try {
      const existing = await prisma.bookmark.findUnique({
        where: { sourceId: bookmark.tweetId },
        select: { id: true },
      })

      if (existing) {
        skippedCount++
        continue
      }

      const repoMeta = extractGithubRepo(bookmark.text, bookmark.urls)

      const created = await prisma.bookmark.create({
        data: {
          sourceId: bookmark.tweetId,
          sourceType: 'twitter',
          text: bookmark.text,
          authorHandle: bookmark.authorHandle,
          authorName: bookmark.authorName,
          tweetCreatedAt: bookmark.tweetCreatedAt,
          rawJson: bookmark.rawJson,
          source,
          ...(repoMeta ? { repoMeta } : {}),
        },
      })

      if (bookmark.media.length > 0) {
        await prisma.mediaItem.createMany({
          data: bookmark.media.map((m) => ({
            bookmarkId: created.id,
            type: m.type,
            url: m.url,
            thumbnailUrl: m.thumbnailUrl ?? null,
          })),
        })
      }

      importedCount++
    } catch (err) {
      console.error(`[legacy-import] tweet=${bookmark.tweetId} ${redactDiagnostic(err)}`)
      skippedCount++
    }
  }

  await prisma.importJob.update({
    where: { id: importJob.id },
    data: {
      status: 'done',
      processedCount: importedCount,
    },
  })

  return NextResponse.json({
    jobId: importJob.id,
    imported: importedCount,
    skipped: skippedCount,
    parsed: parsedBookmarks.length,
  })
}
