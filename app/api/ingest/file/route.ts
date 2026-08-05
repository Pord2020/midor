import { NextRequest, NextResponse } from 'next/server'
import path from 'path'
import prisma from '@/lib/db'
import { extractTextFromBuffer } from '@/lib/document-extract'
import { writeVaultNote } from '@/lib/document-extract'
import { resolveAllowedVaultPath } from '@/lib/vault-paths'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const MAX_BYTES = 25 * 1024 * 1024 // 25 MB

async function resolveVaultPath(): Promise<string> {
  const row = await prisma.setting.findUnique({ where: { key: 'vaultPath' } })
  const resolved = resolveAllowedVaultPath(row?.value ?? process.env.MIDOR_VAULT_PATH)
  if (!resolved.ok) throw new Error(resolved.error)
  return resolved.path
}

export async function POST(req: NextRequest) {
  try {
    const form = await req.formData()
    const file = form.get('file')
    if (!file || !(file instanceof File)) {
      return NextResponse.json({ error: 'Falta el archivo (campo file)' }, { status: 400 })
    }
    if (file.size > MAX_BYTES) {
      return NextResponse.json({ error: 'Archivo demasiado grande (máx 25 MB)' }, { status: 400 })
    }

    const buf = Buffer.from(await file.arrayBuffer())
    const { kind, text, title, converter, asMarkdown } = await extractTextFromBuffer(
      buf,
      file.name,
      file.type,
    )

    if (!text.trim()) {
      return NextResponse.json(
        {
          error:
            'No se pudo extraer texto del archivo (¿PDF escaneado / sin texto?). Probá con markitdown instalado o un PDF con texto seleccionable.',
        },
        { status: 422 },
      )
    }

    const vaultPath = await resolveVaultPath()
    // Always land as Markdown in the vault (token-friendly for Ask / LLM later)
    const abs = writeVaultNote({
      vaultPath,
      relDir: path.join('raw', 'documents'),
      title,
      text: text.slice(0, 500_000),
      sourceFile: file.name,
      kind,
      converter,
    })

    // Index: short summary for cards; keep a moderate content slice (full text lives in .md)
    const rel = path.relative(vaultPath, abs)
    const sourceId = rel.split(path.sep).join('/')
    const summary = text.replace(/\s+/g, ' ').trim().slice(0, 500)
    // Smaller payload in SQLite for PDFs → less token pressure when RAG pulls content
    const contentCap = kind === 'pdf' ? 40_000 : 80_000

    const bookmark = await prisma.bookmark.upsert({
      where: { sourceId },
      create: {
        sourceId,
        sourceType: 'fuente',
        source: 'import',
        title,
        text: summary,
        content: text.slice(0, contentCap),
        vaultPath: abs,
        frontmatter: JSON.stringify({
          source: 'capture',
          sourceFile: file.name,
          kind,
          converter,
          asMarkdown,
        }),
      },
      update: {
        title,
        text: summary,
        content: text.slice(0, contentCap),
        vaultPath: abs,
        frontmatter: JSON.stringify({
          source: 'capture',
          sourceFile: file.name,
          kind,
          converter,
          asMarkdown,
        }),
        updatedAt: new Date(),
      },
    })

    // Mark vault dirty for next sync
    await prisma.setting.upsert({
      where: { key: 'needsSync' },
      update: { value: '1' },
      create: { key: 'needsSync', value: '1' },
    })

    return NextResponse.json({
      ok: true,
      path: abs,
      sourceId,
      bookmarkId: bookmark.id,
      kind,
      converter,
      asMarkdown,
      chars: text.length,
    })
  } catch (e) {
    console.error('[ingest/file]', e)
    return NextResponse.json(
      { error: e instanceof Error ? e.message : String(e) },
      { status: 500 },
    )
  }
}
