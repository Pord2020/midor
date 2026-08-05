import { NextResponse } from 'next/server'
import prisma from '@/lib/db'

/**
 * True "stubs" still waiting for ytvault / cerebro-x / /ingest.
 * Complete class notes with status "por ver" are NOT pending — they are ready to study.
 */
function isCaptureStub(b: {
  title: string | null
  vaultPath: string | null
  status: string | null
  semanticTags: string | null
  text: string
}): boolean {
  if (b.status === 'procesada' || b.status === 'done') return false
  const title = (b.title ?? '').toLowerCase()
  const path = (b.vaultPath ?? '').toLowerCase()
  if (title.startsWith('pendiente:')) return true
  if (path.includes('pendiente-') || path.includes('/web-https-')) return true
  if (b.semanticTags?.includes('captura-midor') || b.semanticTags?.includes('pendiente')) {
    return true
  }
  if (b.text?.includes('Capturado desde Midor Studio')) return true
  // "por procesar" without full note body
  if (b.status === 'por procesar' && (b.text?.length ?? 0) < 400) return true
  return false
}

export async function GET() {
  const [candidates, needsSyncRow, lastSyncRow, total, porVerCount] = await Promise.all([
    prisma.bookmark.findMany({
      where: {
        source: 'vault',
        OR: [{ status: 'por procesar' }, { status: 'por ver' }],
      },
      select: {
        id: true,
        title: true,
        vaultPath: true,
        sourceId: true,
        area: true,
        sourceType: true,
        status: true,
        importedAt: true,
        semanticTags: true,
        text: true,
      },
      orderBy: { importedAt: 'desc' },
      take: 200,
    }),
    prisma.setting.findUnique({ where: { key: 'needsSync' } }),
    prisma.setting.findUnique({ where: { key: 'lastVaultSync' } }),
    prisma.bookmark.count({ where: { source: 'vault' } }),
    prisma.bookmark.count({
      where: { source: 'vault', status: 'por ver' },
    }),
  ])

  const pending = candidates.filter(isCaptureStub).slice(0, 50)

  return NextResponse.json({
    pending,
    pendingCount: pending.length,
    /** Notes ready but marked "por ver" (study queue) — not stubs */
    toStudyCount: porVerCount,
    needsSync: needsSyncRow?.value === '1',
    lastVaultSync: lastSyncRow?.value ?? null,
    totalNodes: total,
  })
}
