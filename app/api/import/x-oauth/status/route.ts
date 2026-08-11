import { NextResponse } from 'next/server'
import { disconnectX, getConnectionStatus } from '@/lib/x/oauth'
import { listJobs, previewImportCost } from '@/lib/x/import'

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
    return NextResponse.json(
      { error: e instanceof Error ? e.message : String(e) },
      { status: 500 },
    )
  }
}

export async function DELETE() {
  try {
    await disconnectX()
    return NextResponse.json({ ok: true, status: 'disconnected' })
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : String(e) },
      { status: 500 },
    )
  }
}
