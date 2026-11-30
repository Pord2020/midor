import { NextRequest, NextResponse } from 'next/server'
import { captureUrl, detectKind, type UrlKind } from '@/lib/url-ingest'
import { resolveAllowedVaultPath } from '@/lib/vault-paths'
import { internalApiError } from '@/lib/api-error'

/**
 * POST /api/ingest/url — capture and, where supported, enrich a URL in raw/.
 * X reads require an explicit cost confirmation and use only the official API.
 */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as {
    url?: string
    kind?: UrlKind
    note?: string
    confirmXConversation?: boolean
  }

  const url = body.url?.trim()
  if (!url) {
    return NextResponse.json({ error: 'URL válida requerida (http/https)' }, { status: 400 })
  }

  if (detectKind(url) === 'x' && body.confirmXConversation !== true) {
    return NextResponse.json(
      {
        error:
          'Confirma la lectura oficial de X: máximo 26 Post Reads (USD 0,130 bruto) más el consumo variable de tu proveedor IA.',
        requiresConfirmation: true,
        xApiMaximumResources: 26,
        xApiMaximumUsd: 0.13,
        aiCost: 'Depende del proveedor, modelo y tokens reales configurados por el usuario.',
      },
      { status: 409 },
    )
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
      signal: request.signal,
    })
    return NextResponse.json({
      success: true,
      ...result,
      needsSync: true,
    })
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      return NextResponse.json({ error: 'Captura cancelada' }, { status: 499 })
    }
    return internalApiError(
      'ingest-url',
      err,
      'No pudimos capturar esa URL. Verifica que sea pública y vuelve a intentar.',
      400,
    )
  }
}
