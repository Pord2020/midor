import { NextResponse } from 'next/server'
import prisma from '@/lib/db'

function deprecatedResponse() {
  return NextResponse.json(
    {
      error:
        'El sync programado con cookies auth_token/ct0 fue retirado. Usa OAuth 2.0 PKCE desde Ajustes.',
      code: 'X_COOKIE_SYNC_REMOVED',
      replacement: '/api/import/x-oauth/status',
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

/** Removes only obsolete cookie credentials/schedule. Imported bookmarks remain untouched. */
export async function DELETE() {
  await prisma.setting.deleteMany({
    where: { key: { in: ['x_auth_token', 'x_ct0', 'x_sync_interval'] } },
  })
  return NextResponse.json({ deleted: true, bookmarksPreserved: true })
}
