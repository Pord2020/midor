/**
 * @deprecated Siftly reading queue — use /feed + /api/feed/state
 * Archived 2026-07-09 (ADR-003)
 */
import { NextResponse } from 'next/server'
import { withLegacyDeprecation } from '@/lib/legacy-api'

export async function GET() {
  return withLegacyDeprecation(
    NextResponse.json(
      {
        error: 'gone',
        message:
          'API queue archivada. Usa el Feed de estudio (/feed) y POST /api/feed/state.',
        replacement: '/api/feed/state',
      },
      { status: 410 },
    ),
  )
}

export async function PATCH() {
  return GET()
}

export async function POST() {
  return GET()
}
