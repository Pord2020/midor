import { NextRequest, NextResponse } from 'next/server'
import {
  buildAuthorizeUrl,
  generatePkce,
  generateState,
  getClientCredentials,
  saveOauthSession,
} from '@/lib/x/oauth'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  try {
    const { clientId } = await getClientCredentials()
    if (!clientId) {
      return NextResponse.json(
        {
          error:
            'Configura el Client ID de X en Ajustes (Portal de Desarrolladores). No se usa scraping ni cookies.',
        },
        { status: 400 },
      )
    }

    const redirectUri =
      req.nextUrl.searchParams.get('redirect_uri') ||
      `${req.nextUrl.origin}/api/import/x-oauth/callback`

    const { verifier, challenge } = generatePkce()
    const state = generateState()
    await saveOauthSession({ state, verifier, redirectUri })

    const url = buildAuthorizeUrl({
      clientId,
      redirectUri,
      state,
      challenge,
    })

    // Browser navigation preferred
    if (req.headers.get('accept')?.includes('text/html')) {
      return NextResponse.redirect(url)
    }
    return NextResponse.json({ url, redirectUri, scopes: ['bookmark.read', 'tweet.read', 'users.read', 'offline.access'] })
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : String(e) },
      { status: 500 },
    )
  }
}
