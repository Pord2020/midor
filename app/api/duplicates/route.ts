/**
 * @deprecated Siftly tweet similarity — no Midor equivalent yet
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
          'API duplicates archivada (pipeline X). El vault no usa dedupe de tweets.',
      },
      { status: 410 },
    ),
  )
}
