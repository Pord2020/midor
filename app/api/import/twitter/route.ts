import { NextResponse } from 'next/server'

/**
 * Legacy cookie/GraphQL import is intentionally disabled.
 * Existing bookmarks are preserved; use the official OAuth 2.0 flow or manual JSON import.
 */
function deprecatedResponse() {
  return NextResponse.json(
    {
      error:
        'La importación con cookies auth_token/ct0 y GraphQL interno de X fue retirada. Usa OAuth 2.0 PKCE o un JSON manual.',
      code: 'X_COOKIE_IMPORT_REMOVED',
      replacement: {
        connect: '/api/import/x-oauth/start',
        sync: '/api/import/x-oauth/sync',
        docs: 'docs/ops/X-INTEGRATION.md',
      },
    },
    { status: 410 },
  )
}

export async function GET() {
  return deprecatedResponse()
}

export async function POST() {
  return deprecatedResponse()
}
