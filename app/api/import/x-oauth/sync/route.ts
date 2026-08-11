import { NextRequest, NextResponse } from 'next/server'
import {
  createSyncJob,
  getJob,
  listJobs,
  previewImportCost,
  requestCancel,
  runOfficialImport,
  importFromManualFile,
} from '@/lib/x/import'
import { getConnectionStatus } from '@/lib/x/oauth'
import path from 'path'
import fs from 'fs'
import os from 'os'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 300

export async function GET(req: NextRequest) {
  const jobId = req.nextUrl.searchParams.get('jobId')
  if (jobId) {
    const job = await getJob(jobId)
    return NextResponse.json({ job })
  }
  const jobs = await listJobs()
  return NextResponse.json({ jobs })
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => ({}))) as {
      action?: 'start' | 'cancel' | 'estimate' | 'manual_json'
      windowDays?: number
      confirm?: boolean
      jobId?: string
      /** JSON string of official-like export — only for local/manual import */
      payloadJson?: string
      payload?: string
      fileName?: string
    }

    if (body.action === 'estimate') {
      const days = body.windowDays === 60 ? 60 : 7
      return NextResponse.json(previewImportCost(days))
    }

    if (body.action === 'cancel' && body.jobId) {
      const job = await requestCancel(body.jobId)
      return NextResponse.json({ job })
    }

    if (body.action === 'manual_json') {
      const raw = body.payloadJson ?? body.payload
      if (!raw?.trim()) {
        return NextResponse.json({ error: 'payload JSON requerido' }, { status: 400 })
      }
      // File upload from UI is already an explicit user action — confirm default true for payload body
      const tmp = path.join(os.tmpdir(), `midor-x-manual-${Date.now()}.json`)
      fs.writeFileSync(tmp, raw, { mode: 0o600 })
      try {
        const job = await importFromManualFile(tmp)
        return NextResponse.json({ job })
      } finally {
        try { fs.unlinkSync(tmp) } catch { /* */ }
      }
    }

    if (body.action === 'start') {
      const days = body.windowDays === 60 ? 60 : 7
      if (!body.confirm) {
        return NextResponse.json({
          requiresConfirm: true,
          estimate: previewImportCost(days),
          message: 'Confirma la importación (confirm: true). Estimación de costo no vinculante.',
        })
      }

      const status = await getConnectionStatus()
      if (status.status !== 'connected') {
        return NextResponse.json(
          {
            error:
              'Conecta X con OAuth 2.0 PKCE en Configuración. El sync por cookies está deprecado.',
            replacement: '/api/import/x-oauth/start',
          },
          { status: 401 },
        )
      }

      const kind = days >= 60 ? 'backfill_60d' : 'window_7d'
      const job = await createSyncJob(kind, days)
      // Run async-ish: await for local reliability
      const done = await runOfficialImport(job.id)
      return NextResponse.json({ job: done })
    }

    return NextResponse.json({ error: 'Invalid action' }, { status: 400 })
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : String(e) },
      { status: 500 },
    )
  }
}
