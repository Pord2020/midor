/**
 * @deprecated Siftly mindmap — use GET /api/graph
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
          'API mindmap archivada. Usa GET /api/graph y la UI /graph (wikilinks del vault).',
        replacement: '/api/graph',
      },
      { status: 410 },
    ),
  )
}
