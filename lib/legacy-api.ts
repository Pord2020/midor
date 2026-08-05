/**
 * Helpers for legacy Siftly surface APIs (ADR-003).
 * Pages already redirect; these APIs remain callable but marked deprecated.
 */
import { NextResponse } from 'next/server'

// HTTP headers must be ASCII ByteString (no em-dash / unicode)
const DEPRECATION =
  'Legacy Siftly API - use Midor vault endpoints (graph, feed, bookmarks, learn/paths). See docs/adr/003-legacy-siftly.md'

export function withLegacyDeprecation(res: NextResponse): NextResponse {
  res.headers.set('Deprecation', 'true')
  res.headers.set('Sunset', 'Sat, 01 Jan 2027 00:00:00 GMT')
  res.headers.set('X-Midor-Legacy', DEPRECATION)
  return res
}

/** Optional hard-block for write-heavy legacy endpoints in production. */
export function legacyGone(feature: string) {
  return withLegacyDeprecation(
    NextResponse.json(
      {
        error: 'gone',
        message: `${feature} is archived (Siftly legacy). Use Midor Studio vault flows instead.`,
        docs: '/docs/adr/003-legacy-siftly.md',
      },
      { status: 410 },
    ),
  )
}
