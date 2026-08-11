import { NextResponse } from 'next/server'

/**
 * Legacy cookie-based X GraphQL sync — deprecated.
 * Use OAuth 2.0 PKCE: /api/import/x-oauth/*
 * Existing imported bookmarks remain intact.
 */
export async function POST() {
  return NextResponse.json(
    {
      error:
        'El sync por cookies (auth_token/ct0) está deprecado. Conecta X con OAuth 2.0 PKCE en Configuración.',
      code: 'X_COOKIE_SYNC_DEPRECATED',
      replacement: {
        connect: '/api/import/x-oauth/start',
        status: '/api/import/x-oauth/status',
        sync: '/api/import/x-oauth/sync',
        docs: 'docs/ops/X-INTEGRATION.md',
      },
    },
    { status: 410 },
  )
}

export async function GET() {
  return POST()
}
