import { NextResponse } from 'next/server'
import { getProductPulse, incrMetric } from '@/lib/metrics'

export async function GET() {
  const pulse = await getProductPulse()
  return NextResponse.json(pulse)
}

/** POST { event: MetricName } — optional client-side counters (e.g. universe_views) */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as { event?: string }
  const allowed = new Set([
    'ask_count',
    'sync_count',
    'ingest_count',
    'feed_deepen_count',
    'feed_pass_count',
    'path_infer_count',
    'universe_views',
  ])
  if (!body.event || !allowed.has(body.event)) {
    return NextResponse.json({ error: 'invalid event' }, { status: 400 })
  }
  const n = await incrMetric(body.event as 'universe_views')
  return NextResponse.json({ ok: true, value: n })
}
