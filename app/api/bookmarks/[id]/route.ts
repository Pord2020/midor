import { NextRequest, NextResponse } from 'next/server'
import fs from 'fs'
import path from 'path'
import prisma from '@/lib/db'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ id: string }> }

/**
 * DELETE /api/bookmarks/[id]
 * Removes the index row (+ joins). Optionally deletes the vault .md when it
 * lives under the configured vault (capture / import notes).
 *
 * Query: ?deleteFile=0 — only drop the index entry, keep the Obsidian file.
 */
export async function DELETE(req: NextRequest, ctx: Ctx) {
  try {
    const { id } = await ctx.params
    if (!id) {
      return NextResponse.json({ error: 'Falta id' }, { status: 400 })
    }

    const bookmark = await prisma.bookmark.findUnique({ where: { id } })
    if (!bookmark) {
      return NextResponse.json({ error: 'No encontrado' }, { status: 404 })
    }

    const deleteFile = req.nextUrl.searchParams.get('deleteFile') !== '0'

    // Joins / edges without guaranteed cascade on all envs
    await prisma.bookmarkCategory.deleteMany({ where: { bookmarkId: id } })
    await prisma.mediaItem.deleteMany({ where: { bookmarkId: id } })
    await prisma.prerequisiteEdge.deleteMany({
      where: { OR: [{ topicId: id }, { prerequisiteId: id }] },
    })
    await prisma.learningCard.deleteMany({ where: { bookmarkId: id } })
    try {
      await prisma.bookmarkCollection.deleteMany({ where: { bookmarkId: id } })
    } catch {
      /* ignore */
    }

    await prisma.bookmark.delete({ where: { id } })

    let fileDeleted = false
    let filePath: string | null = null

    if (deleteFile) {
      const vaultRow = await prisma.setting.findUnique({ where: { key: 'vaultPath' } })
      const vaultRoot =
        vaultRow?.value ||
        process.env.MIDOR_VAULT_PATH ||
        path.join(process.env.HOME || '', 'Documents', 'Midor', 'Second Brain')

      const candidates = [bookmark.vaultPath, bookmark.sourceId]
        .filter(Boolean)
        .map((p) => {
          const s = String(p)
          return path.isAbsolute(s) ? s : path.join(vaultRoot, s)
        })

      const root = path.resolve(vaultRoot)
      for (const abs of candidates) {
        try {
          const resolved = path.resolve(abs)
          if (!resolved.startsWith(root + path.sep) && resolved !== root) continue
          if (!resolved.endsWith('.md')) continue
          if (fs.existsSync(resolved) && fs.statSync(resolved).isFile()) {
            fs.unlinkSync(resolved)
            fileDeleted = true
            filePath = resolved
            break
          }
        } catch {
          /* ignore single path */
        }
      }
    }

    return NextResponse.json({
      ok: true,
      id,
      fileDeleted,
      filePath,
    })
  } catch (e) {
    console.error('[bookmarks/id DELETE]', e)
    return NextResponse.json(
      { error: e instanceof Error ? e.message : String(e) },
      { status: 500 },
    )
  }
}

export async function GET(_req: NextRequest, ctx: Ctx) {
  try {
    const { id } = await ctx.params
    const bookmark = await prisma.bookmark.findUnique({
      where: { id },
      include: {
        mediaItems: true,
        categories: { include: { category: true } },
      },
    })
    if (!bookmark) {
      return NextResponse.json({ error: 'No encontrado' }, { status: 404 })
    }
    return NextResponse.json(bookmark)
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : String(e) },
      { status: 500 },
    )
  }
}
