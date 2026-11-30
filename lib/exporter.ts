import JSZip from 'jszip'
import prisma from '@/lib/db'
import { fetchPublicBuffer } from '@/lib/safe-fetch'

interface BookmarkRow {
  id: string
  sourceId: string
  sourceType: string
  title?: string | null
  content?: string | null
  text: string
  authorHandle?: string | null
  authorName?: string | null
  source: string
  tweetCreatedAt: Date | null
  importedAt: Date
  mediaItems: MediaItemRow[]
  categories: CategoryJoin[]
}

interface MediaItemRow {
  id: string
  type: string
  url: string
  thumbnailUrl: string | null
  localPath: string | null
}

interface CategoryJoin {
  category: {
    name: string
    slug: string
    color: string
  }
}

const MAX_EXPORT_BOOKMARKS = 10_000
const MAX_EXPORT_MEDIA_ITEMS = 500
const MAX_EXPORT_MEDIA_BYTES = 250 * 1024 * 1024
const MAX_EXPORT_TEXT_BYTES = 50 * 1024 * 1024

async function fetchBookmarksFull(where?: object): Promise<BookmarkRow[]> {
  const rows = await prisma.bookmark.findMany({
    where,
    include: {
      mediaItems: true,
      categories: {
        include: { category: true },
      },
    },
    orderBy: { importedAt: 'desc' },
    take: MAX_EXPORT_BOOKMARKS + 1,
  }) as unknown as BookmarkRow[]
  if (rows.length > MAX_EXPORT_BOOKMARKS) {
    throw new Error('La exportación supera 10.000 fuentes; exporta por categoría')
  }
  return rows
}

function formatCsvField(value: string): string {
  const escaped = value.replace(/"/g, '""')
  return `"${escaped}"`
}

function buildCsvRow(fields: string[]): string {
  return fields.map(formatCsvField).join(',')
}

async function downloadFile(url: string): Promise<Buffer | null> {
  try {
    return (await fetchPublicBuffer(url, {
      maxBytes: 25 * 1024 * 1024,
      timeoutMs: 15_000,
    })).body
  } catch {
    return null
  }
}

function urlToFilename(url: string, index: number, ext: string): string {
  try {
    const parsed = new URL(url)
    const segments = parsed.pathname.split('/')
    const last = segments[segments.length - 1]
    if (last && last.includes('.')) return last
  } catch {
    // fall through
  }
  return `media_${index}${ext}`
}

function mediaExtension(type: string, url: string): string {
  if (type === 'video') return '.mp4'
  if (type === 'gif') return '.mp4'
  if (url.endsWith('.jpg') || url.endsWith('.jpeg')) return '.jpg'
  if (url.endsWith('.png')) return '.png'
  if (url.endsWith('.webp')) return '.webp'
  return '.jpg'
}

export async function exportCategoryAsZip(categorySlug: string): Promise<Buffer> {
  const category = await prisma.category.findUnique({
    where: { slug: categorySlug },
  })

  if (!category) {
    throw new Error(`Category not found: ${categorySlug}`)
  }

  const bookmarks = await fetchBookmarksFull({
    categories: {
      some: { category: { slug: categorySlug } },
    },
  })

  const zip = new JSZip()
  const mediaFolder = zip.folder('media')

  const manifestRows: string[] = [
    buildCsvRow(['sourceId', 'sourceType', 'title', 'text', 'author', 'url', 'categories', 'date']),
  ]

  let mediaIndex = 0
  let mediaBytes = 0
  for (const bookmark of bookmarks) {
    let externalUrl: string
    if (bookmark.sourceType === 'youtube') {
      externalUrl = `https://www.youtube.com/watch?v=${bookmark.sourceId}`
    } else if (bookmark.sourceType === 'webpage') {
      externalUrl = bookmark.content || ''
    } else {
      externalUrl = bookmark.authorHandle
        ? `https://twitter.com/${bookmark.authorHandle}/status/${bookmark.sourceId}`
        : `https://twitter.com/i/web/status/${bookmark.sourceId}`
    }
    const categoryNames = bookmark.categories.map((c) => c.category.name).join('; ')
    const dateStr = bookmark.tweetCreatedAt?.toISOString() ?? ''

    manifestRows.push(
      buildCsvRow([
        bookmark.sourceId,
        bookmark.sourceType,
        bookmark.title || '',
        bookmark.text,
        bookmark.authorHandle || '',
        externalUrl,
        categoryNames,
        dateStr,
      ])
    )

    for (const item of bookmark.mediaItems) {
      if (mediaIndex >= MAX_EXPORT_MEDIA_ITEMS) throw new Error('La exportación supera 500 archivos multimedia')
      const ext = mediaExtension(item.type, item.url)
      const filename = urlToFilename(item.url, mediaIndex, ext)
      mediaIndex++

      const fileData = await downloadFile(item.url)
      if (fileData && mediaFolder) {
        mediaBytes += fileData.length
        if (mediaBytes > MAX_EXPORT_MEDIA_BYTES) throw new Error('La exportación multimedia supera 250 MB')
        mediaFolder.file(filename, fileData)
      }
    }
  }

  zip.file('manifest.csv', manifestRows.join('\n'))

  const buffer = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' })
  return buffer
}

export async function exportAllBookmarksCsv(): Promise<string> {
  const bookmarks = await fetchBookmarksFull()

  const headers = buildCsvRow([
    'sourceId',
    'sourceType',
    'title',
    'text',
    'authorHandle',
    'authorName',
    'source',
    'categories',
    'tweetCreatedAt',
    'mediaUrls',
  ])

  const rows = bookmarks.map((bookmark) => {
    const categories = bookmark.categories.map((c) => c.category.name).join('; ')
    const mediaUrls = bookmark.mediaItems.map((m) => m.url).join('; ')
    const dateStr = bookmark.tweetCreatedAt?.toISOString() ?? ''

    return buildCsvRow([
      bookmark.sourceId,
      bookmark.sourceType,
      bookmark.title || '',
      bookmark.text,
      bookmark.authorHandle || '',
      bookmark.authorName || '',
      bookmark.source,
      categories,
      dateStr,
      mediaUrls,
    ])
  })

  const output = [headers, ...rows].join('\n')
  if (Buffer.byteLength(output) > MAX_EXPORT_TEXT_BYTES) throw new Error('El CSV supera 50 MB')
  return output
}

export async function exportBookmarksJson(bookmarkIds?: string[]): Promise<string> {
  const where = bookmarkIds && bookmarkIds.length > 0
    ? { id: { in: bookmarkIds } }
    : undefined

  const bookmarks = await fetchBookmarksFull(where)

  const output = bookmarks.map((bookmark) => ({
    sourceId: bookmark.sourceId,
    sourceType: bookmark.sourceType,
    title: bookmark.title,
    content: bookmark.content,
    text: bookmark.text,
    authorHandle: bookmark.authorHandle,
    authorName: bookmark.authorName,
    source: bookmark.source,
    tweetCreatedAt: bookmark.tweetCreatedAt?.toISOString() ?? null,
    importedAt: bookmark.importedAt.toISOString(),
    categories: bookmark.categories.map((c) => ({
      name: c.category.name,
      slug: c.category.slug,
      color: c.category.color,
    })),
    mediaItems: bookmark.mediaItems.map((m) => ({
      type: m.type,
      url: m.url,
      thumbnailUrl: m.thumbnailUrl,
    })),
  }))

  const json = JSON.stringify(output, null, 2)
  if (Buffer.byteLength(json) > MAX_EXPORT_TEXT_BYTES) throw new Error('El JSON supera 50 MB')
  return json
}
