/**
 * @deprecated Siftly AI categorize pipeline — domains come from vault frontmatter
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
          'API categorize archivada. Los dominios salen del vault (área/frontmatter) vía sync.',
        replacement: '/api/sync/vault o POST indexación',
      },
      { status: 410 },
    ),
  )
}

export async function POST() {
  return GET()
}

export async function DELETE() {
  return GET()
}
