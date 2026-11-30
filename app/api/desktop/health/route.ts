import { NextResponse } from 'next/server'
import { createHash } from 'node:crypto'

export const dynamic = 'force-dynamic'

export async function GET(): Promise<NextResponse> {
  const token = process.env.MIDOR_DESKTOP_SESSION_TOKEN?.trim()
  if (!token) {
    return NextResponse.json({ error: 'Unavailable' }, { status: 503 })
  }
  return NextResponse.json(
    { ok: true },
    {
      headers: {
        'Cache-Control': 'no-store',
        'X-Midor-Session-Proof': createHash('sha256').update(token).digest('hex'),
      },
    },
  )
}
