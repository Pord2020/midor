import { NextResponse } from 'next/server'

const RETIRED = {
  error: 'La importación por bookmarklet fue retirada. Usa X OAuth oficial o la importación manual desde Midor.',
  code: 'bookmarklet_retired',
}

/**
 * The legacy endpoint accepted account data pushed from x.com. Keeping a CORS
 * exception would re-open the local-app CSRF boundary, while embedding a
 * reusable token in a bookmarklet would only move the secret into page-visible
 * JavaScript. The supported replacements are OAuth PKCE and bounded manual
 * import, both initiated inside Midor.
 */
export async function POST() {
  return NextResponse.json(RETIRED, { status: 410, headers: { 'Cache-Control': 'no-store' } })
}

export async function OPTIONS() {
  return NextResponse.json(RETIRED, { status: 410, headers: { 'Cache-Control': 'no-store' } })
}
