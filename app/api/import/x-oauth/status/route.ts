import { NextResponse } from 'next/server'
import { disconnectX, getConnectionStatus } from '@/lib/x/oauth'
import { listJobs, previewImportCost } from '@/lib/x/import'
import { internalApiError } from '@/lib/api-error'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET() {
  try {
    const status = await getConnectionStatus()
    const jobs = await listJobs(5)
    return NextResponse.json({
      ...status,
      jobs,
      costEstimate7d: previewImportCost(7),
      costEstimate60d: previewImportCost(60),
    })
  } catch (e) {
    return internalApiError('x-oauth.status.get', e, 'No se pudo cargar el estado de X.')
  }
}

export async function DELETE() {
  try {
    await disconnectX()
    return NextResponse.json({ ok: true, status: 'disconnected' })
  } catch (e) {
    return internalApiError('x-oauth.status.delete', e, 'No se pudo desconectar X.')
  }
}
