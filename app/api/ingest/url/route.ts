import { NextRequest, NextResponse } from 'next/server'
import { captureUrl, type UrlKind } from '@/lib/url-ingest'
import { resolveAllowedVaultPath } from '@/lib/vault-paths'

/**
 * POST /api/ingest/url — capture URL into vault raw/ as por-procesar stub.
 * Marks needsSync=1 so the UI prompts for reindex.
 */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as {
    url?: string
    kind?: UrlKind
    note?: string
  }

  const url = body.url?.trim()
  if (!url) {
    return NextResponse.json({ error: 'URL válida requerida (http/https)' }, { status: 400 })
  }

  const vault = resolveAllowedVaultPath(null)
  if (!vault.ok) {
    return NextResponse.json({ error: vault.error }, { status: 400 })
  }

  try {
    const result = await captureUrl({
      url,
      kind: body.kind,
      note: body.note,
      vaultPath: vault.path,
    })
    return NextResponse.json({
      success: true,
      ...result,
      needsSync: true,
    })
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : String(err) },
      { status: 400 },
    )
  }
}
