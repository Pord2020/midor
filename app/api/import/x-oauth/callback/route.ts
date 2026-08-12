import { NextRequest, NextResponse } from 'next/server'
import {
  consumeOauthSession,
  exchangeCode,
  fetchMe,
  storeTokens,
} from '@/lib/x/oauth'
import prisma from '@/lib/db'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  const code = req.nextUrl.searchParams.get('code')
  const state = req.nextUrl.searchParams.get('state')
  const err = req.nextUrl.searchParams.get('error')

  if (err) {
    await prisma.setting.upsert({
      where: { key: 'x_connection_status' },
      create: { key: 'x_connection_status', value: 'error' },
      update: { value: 'error' },
    })
    return NextResponse.redirect(new URL(`/settings?x_oauth=error&msg=${encodeURIComponent(err)}`, req.url))
  }

  if (!code || !state) {
    return NextResponse.redirect(new URL('/settings?x_oauth=error&msg=missing_code', req.url))
  }

  try {
    const session = await consumeOauthSession(state)
    if (!session) {
      return NextResponse.redirect(new URL('/settings?x_oauth=error&msg=invalid_state', req.url))
    }

    const tokens = await exchangeCode({
      code,
      redirectUri: session.redirectUri,
      verifier: session.verifier,
    })

    const me = await fetchMe(tokens.access_token)
    storeTokens({
      access_token: tokens.access_token,
      refresh_token: tokens.refresh_token,
      expires_in: tokens.expires_in,
      userId: me.id,
      username: me.username,
      name: me.name,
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
    const msg = e instanceof Error ? e.message : 'oauth_failed'
    return NextResponse.redirect(
      new URL(`/settings?x_oauth=error&msg=${encodeURIComponent(msg.slice(0, 120))}`, req.url),
    )
  }
}
