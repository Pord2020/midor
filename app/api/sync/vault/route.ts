import { NextRequest, NextResponse } from 'next/server'
import { indexVault, isIndexRunning } from '@/lib/vault-indexer'
import { resolveAllowedVaultPath } from '@/lib/vault-paths'

/**
 * POST /api/sync/vault — reconcile Second Brain vault → SQLite index.
 * Body vaultPath is ignored in production; only MIDOR_VAULT_PATH is used.
 */
export async function POST(request: NextRequest): Promise<Response> {
  if (isIndexRunning()) {
    return NextResponse.json(
      { error: 'Ya hay una sincronización en curso. Espera a que termine.' },
      { status: 409 },
    )
  }

  const body = (await request.json().catch(() => ({}))) as { vaultPath?: string }
  const resolved = resolveAllowedVaultPath(body.vaultPath)

  if (!resolved.ok) {
    return NextResponse.json({ error: resolved.error }, { status: 400 })
  }

  try {
    const stats = await indexVault(resolved.path)
    return NextResponse.json({ success: true, partial: stats.errors.length > 0, ...stats })
  } catch (err) {
    console.error('Vault index error:', err)
    return NextResponse.json(
      { error: `Index failed: ${err instanceof Error ? err.message : String(err)}` },
      { status: 500 },
    )
  }
}

export async function GET(): Promise<Response> {
  const { DEFAULT_VAULT_PATH } = await import('@/lib/vault-paths')
  return NextResponse.json({
    defaultVaultPath: process.env.MIDOR_VAULT_PATH || DEFAULT_VAULT_PATH,
    indexing: isIndexRunning(),
    hint: 'POST para reindexar el vault en la base local',
  })
}
