/**
 * Index the Midor Second Brain (Obsidian) vault into SQLite.
 * Vault remains SSOT; DB is a search/graph/learning cache.
 */
import fs from 'fs/promises'
import path from 'path'
import prisma from '@/lib/db'
import { DEFAULT_VAULT_PATH, vaultRelative } from '@/lib/vault-paths'
import { rebuildFts } from '@/lib/fts'
import { parseNote } from '@/lib/vault/parse-note'
import { ensureLinkedResourcesInMarkdown } from '@/lib/vault/ensure-linked-resources'

export interface IndexStats {
  vaultPath: string
  scanned: number
  upserted: number
  skipped: number
  purged: number
  links: number
  categories: number
  pendingProcess: number
  errors: string[]
}

/** Global mutex — only one vault index at a time */
let indexLock: Promise<void> = Promise.resolve()
let indexRunning = false

export function isIndexRunning(): boolean {
  return indexRunning
}

async function walkMarkdown(dir: string, acc: string[] = []): Promise<string[]> {
  let entries
  try {
    entries = await fs.readdir(dir, { withFileTypes: true })
  } catch (err) {
    throw new Error(`No se pudo leer ${dir}: ${err instanceof Error ? err.message : String(err)}`)
  }
  for (const e of entries) {
    if (e.name.startsWith('.') || e.name === 'node_modules' || e.name === '_archivo' || e.name === 'Templates') continue
    const full = path.join(dir, e.name)
    if (e.isDirectory()) {
      if (e.name === '.obsidian' || e.name === '.claude' || e.name === '.git') continue
      await walkMarkdown(full, acc)
    } else if (e.name.endsWith('.md')) {
      acc.push(full)
    }
  }
  return acc
}

function slugifyArea(area: string): string {
  return (
    area
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 64) || 'sin-area'
  )
}

const AREA_COLORS = [
  '#8b5cf6',
  '#6366f1',
  '#06b6d4',
  '#10b981',
  '#f59e0b',
  '#ef4444',
  '#ec4899',
  '#14b8a6',
  '#a855f7',
  '#3b82f6',
]

function colorForArea(area: string): string {
  let h = 0
  for (let i = 0; i < area.length; i++) h = (h * 31 + area.charCodeAt(i)) >>> 0
  return AREA_COLORS[h % AREA_COLORS.length]!
}

async function ensureCategory(area: string) {
  const slug = slugifyArea(area)
  return prisma.category.upsert({
    where: { slug },
    create: {
      name: area,
      slug,
      color: colorForArea(area),
      description: `Dominio del Second Brain: ${area}`,
      isAiGenerated: false,
    },
    update: { name: area },
  })
}

export async function indexVault(vaultPath = DEFAULT_VAULT_PATH): Promise<IndexStats> {
  // Serialize concurrent index runs
  let release!: () => void
  const prev = indexLock
  indexLock = new Promise<void>((r) => {
    release = r
  })
  await prev
  indexRunning = true

  try {
    return await indexVaultInner(vaultPath)
  } finally {
    indexRunning = false
    release()
  }
}

async function indexVaultInner(vaultPath: string): Promise<IndexStats> {
  const stats: IndexStats = {
    vaultPath,
    scanned: 0,
    upserted: 0,
    skipped: 0,
    purged: 0,
    links: 0,
    categories: 0,
    pendingProcess: 0,
    errors: [],
  }

  const files = await walkMarkdown(vaultPath)
  stats.scanned = files.length

  const areaSet = new Set<string>()
  const seenSourceIds = new Set<string>()
  const noteBySlug = new Map<string, string>() // slug -> bookmark id
  const pendingLinks: Array<{ fromId: string; toSlug: string }> = []
  const pendingPrereqs: Array<{ topicId: string; prereqSlug: string; strength: string; reason?: string }> = []

  for (const abs of files) {
    const rel = vaultRelative(abs, vaultPath)
    // Skip meta-only noise lightly
    if (rel === 'Home.md' || rel.endsWith('/inbox.md')) {
      // still index inbox/home as sources of truth for dashboard? skip home
      if (rel === 'Home.md') {
        stats.skipped++
        continue
      }
    }

    try {
      let raw = await fs.readFile(abs, 'utf8')
      const fileTitle = path.basename(abs, '.md')
      // Force structured "Recursos enlazados" on X/web sources (existing + future)
      if (rel.startsWith('raw/x/') || rel.startsWith('raw/web/')) {
        const ensured = ensureLinkedResourcesInMarkdown(raw, rel, fileTitle)
        if (ensured.changed) {
          await fs.writeFile(abs, ensured.md, 'utf8')
          raw = ensured.md
        }
      }
      const note = parseNote(raw, rel, fileTitle)
      if (note.area) areaSet.add(note.area)
      seenSourceIds.add(rel)
      // Count only capture stubs / unprocessed thin notes — not full "por ver" classes
      if (
        note.status === 'por procesar' ||
        note.tags.includes('captura-midor') ||
        note.tags.includes('pendiente') ||
        note.title.startsWith('Pendiente:')
      ) {
        stats.pendingProcess++
      }

      const semanticTags = JSON.stringify([
        ...note.tags,
        ...note.aliases,
        note.type,
        note.origin,
        ...(note.area ? [note.area] : []),
      ])

      const entities = JSON.stringify({
        aliases: note.aliases,
        wikilinks: note.wikilinks.slice(0, 40),
        type: note.type,
        origin: note.origin,
        sourceUrl: note.sourceUrl,
        videoId: note.videoId,
        speaker: note.authorName,
        // Linked GitHub/pages/etc. from body (name + url) for Recursos panel
        resources: note.resources.slice(0, 40),
      })

      const bookmark = await prisma.bookmark.upsert({
        where: { sourceId: rel },
        create: {
          sourceId: rel,
          sourceType: note.type,
          title: note.title,
          content: note.body,
          text: note.summary || note.title,
          authorHandle: note.authorHandle,
          authorName: note.authorName,
          source: 'vault',
          vaultPath: rel,
          frontmatter: JSON.stringify(note.frontmatter),
          status: note.status,
          area: note.area,
          semanticTags,
          entities,
          enrichedAt: new Date(),
        },
        update: {
          sourceType: note.type,
          title: note.title,
          content: note.body,
          text: note.summary || note.title,
          authorHandle: note.authorHandle,
          authorName: note.authorName,
          vaultPath: rel,
          frontmatter: JSON.stringify(note.frontmatter),
          status: note.status,
          area: note.area,
          semanticTags,
          entities,
          enrichedAt: new Date(),
          source: 'vault',
        },
      })

      const slug = fileTitle.toLowerCase().replace(/\s+/g, '-')
      noteBySlug.set(slug, bookmark.id)
      // also map path without extension segments
      noteBySlug.set(rel.replace(/\.md$/, '').split('/').pop()!.toLowerCase(), bookmark.id)

      if (note.area) {
        const cat = await ensureCategory(note.area)
        await prisma.bookmarkCategory.upsert({
          where: {
            bookmarkId_categoryId: { bookmarkId: bookmark.id, categoryId: cat.id },
          },
          create: { bookmarkId: bookmark.id, categoryId: cat.id, confidence: 1 },
          update: { confidence: 1 },
        })
      }

      for (const wl of note.wikilinks) {
        pendingLinks.push({ fromId: bookmark.id, toSlug: wl })
      }
      for (const p of note.prerequisites) {
        pendingPrereqs.push({
          topicId: bookmark.id,
          prereqSlug: p.slug,
          strength: p.strength === 'hard' ? 'hard' : 'soft',
          reason: p.reason,
        })
      }

      stats.upserted++
    } catch (err) {
      stats.errors.push(`${rel}: ${err instanceof Error ? err.message : String(err)}`)
    }
  }

  // A partial scan must never purge or rebuild graph edges: doing so would
  // delete valid data for files that were temporarily unreadable.
  const completeScan = stats.errors.length === 0

  if (completeScan) {
  // ── Purge vault nodes no longer on disk (reconciliación SSOT) ──
  const vaultNodes = await prisma.bookmark.findMany({
    where: { source: 'vault' },
    select: { id: true, sourceId: true },
  })
  const orphanIds = vaultNodes
    .filter((n) => !seenSourceIds.has(n.sourceId))
    .map((n) => n.id)

  if (orphanIds.length > 0) {
    // WikiLink has no FK cascade — clean explicitly
    await prisma.wikiLink.deleteMany({
      where: {
        OR: [
          { fromId: { in: orphanIds } },
          { toId: { in: orphanIds } },
        ],
      },
    })
    // LearningCard + PrerequisiteEdge cascade on bookmark delete
    await prisma.bookmark.deleteMany({ where: { id: { in: orphanIds } } })
    stats.purged = orphanIds.length
  }

  // Rebuild wiki links only for remaining/new vault nodes
  const vaultIds = (
    await prisma.bookmark.findMany({
      where: { source: 'vault' },
      select: { id: true },
    })
  ).map((b) => b.id)

  if (vaultIds.length > 0) {
    await prisma.wikiLink.deleteMany({ where: { fromId: { in: vaultIds } } })
  } else {
    await prisma.wikiLink.deleteMany({})
  }

  for (const link of pendingLinks) {
    const toId = noteBySlug.get(link.toSlug) ?? null
    try {
      await prisma.wikiLink.create({
        data: {
          fromId: link.fromId,
          toSlug: link.toSlug,
          toId,
        },
      })
      stats.links++
    } catch {
      // unique race — ignore
    }
  }

  // Vault-declared prerequisites (manual / frontmatter)
  for (const p of pendingPrereqs) {
    const prereqId = noteBySlug.get(p.prereqSlug)
    if (!prereqId || prereqId === p.topicId) continue
    await prisma.prerequisiteEdge.upsert({
      where: {
        topicId_prerequisiteId: { topicId: p.topicId, prerequisiteId: prereqId },
      },
      create: {
        topicId: p.topicId,
        prerequisiteId: prereqId,
        strength: p.strength,
        reason: p.reason ?? 'Declarado en frontmatter del vault',
        source: 'vault',
      },
      update: {
        // Don't overwrite manual edges with vault soft updates if strength was manual
        strength: p.strength,
        reason: p.reason ?? undefined,
        source: 'vault',
      },
    })
  }
  }

  stats.categories = areaSet.size

  try {
    await rebuildFts()
  } catch (err) {
    stats.errors.push(`FTS rebuild: ${err instanceof Error ? err.message : String(err)}`)
  }

  // Persist vault path + sync metadata
  await prisma.setting.upsert({
    where: { key: 'vaultPath' },
    create: { key: 'vaultPath', value: vaultPath },
    update: { value: vaultPath },
  })
  if (stats.errors.length === 0) {
    await prisma.setting.upsert({
      where: { key: 'lastVaultSync' },
      create: { key: 'lastVaultSync', value: new Date().toISOString() },
      update: { value: new Date().toISOString() },
    })
  }
  await prisma.setting.upsert({
    where: { key: 'needsSync' },
    create: { key: 'needsSync', value: stats.errors.length > 0 ? '1' : '0' },
    update: { value: stats.errors.length > 0 ? '1' : '0' },
  })
  await prisma.setting.upsert({
    where: { key: 'pendingProcessCount' },
    create: { key: 'pendingProcessCount', value: String(stats.pendingProcess) },
    update: { value: String(stats.pendingProcess) },
  })

  try {
    const { incrMetric } = await import('@/lib/metrics')
    void incrMetric('sync_count')
  } catch {
    /* non-blocking */
  }

  return stats
}

/** Mark index as stale (e.g. after URL capture writes to vault). */
export async function markNeedsSync(): Promise<void> {
  await prisma.setting.upsert({
    where: { key: 'needsSync' },
    create: { key: 'needsSync', value: '1' },
    update: { value: '1' },
  })
}
