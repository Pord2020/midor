import { NextRequest, NextResponse } from 'next/server'
import {
  consumeOauthSession,
  completeOauthConnection,
} from '@/lib/x/oauth'
import prisma from '@/lib/db'
import { redactDiagnostic } from '@/lib/api-error'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  const code = req.nextUrl.searchParams.get('code')
  const state = req.nextUrl.searchParams.get('state')
  const err = req.nextUrl.searchParams.get('error')

  if (!state) {
    return NextResponse.redirect(new URL('/settings?x_oauth=error&msg=missing_code', req.url))
  }

  try {
    const session = await consumeOauthSession(state)
    if (!session) {
      return NextResponse.redirect(new URL('/settings?x_oauth=error&msg=invalid_state', req.url))
    }

    if (err) {
      await prisma.setting.upsert({
        where: { key: 'x_connection_status' },
        create: { key: 'x_connection_status', value: 'error' },
        update: { value: 'error' },
      })
      return NextResponse.redirect(new URL('/settings?x_oauth=error&msg=provider_denied', req.url))
    }

    if (!code) {
      return NextResponse.redirect(new URL('/settings?x_oauth=error&msg=missing_code', req.url))
    }

    await completeOauthConnection({
      code,
      redirectUri: session.redirectUri,
      verifier: session.verifier,
    })

    await prisma.setting.upsert({
      where: { key: 'x_connection_status' },
      create: { key: 'x_connection_status', value: 'connected' },
      update: { value: 'connected' },
    })

    return NextResponse.redirect(new URL('/settings?x_oauth=connected', req.url))
  } catch (e) {
    await prisma.setting.upsert({
      where: { key: 'x_connection_status' },
      create: { key: 'x_connection_status', value: 'error' },
      update: { value: 'error' },
    })
    console.error(`[x-oauth.callback] ${redactDiagnostic(e)}`)
    return NextResponse.redirect(
      new URL('/settings?x_oauth=error&msg=oauth_failed', req.url),
    )
  }
}
