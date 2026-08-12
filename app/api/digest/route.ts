import { NextRequest, NextResponse } from 'next/server'
import prisma from '@/lib/db'
import { generateDigest } from '@/lib/digest'
import {
  generateWeeklyEdition,
  getEdition,
  listEditions,
  setReadingState,
} from '@/lib/weekly/generate'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 120

export async function GET(req: NextRequest): Promise<NextResponse> {
  try {
    const id = req.nextUrl.searchParams.get('id')
    const list = req.nextUrl.searchParams.get('list') === '1'
    const legacy = req.nextUrl.searchParams.get('legacy') === '1'

    if (id) {
      const edition = await getEdition(id)
      return NextResponse.json({ edition })
    }

    if (list) {
      const q = req.nextUrl.searchParams.get('q') ?? undefined
      const editions = await listEditions({ q })
      return NextResponse.json({ editions })
    }

    // Prefer new WeeklyEdition archive
    const latestWeekly = await prisma.weeklyEdition.findFirst({
      where: { status: 'ready' },
      orderBy: { generatedAt: 'desc' },
      include: {
        articles: { orderBy: { order: 'asc' }, take: 8 },
        readingState: true,
        _count: { select: { articles: true } },
      },
    })

    if (latestWeekly && !legacy) {
      return NextResponse.json({
        edition: latestWeekly,
        digest: {
          id: latestWeekly.id,
          generatedAt: latestWeekly.generatedAt.toISOString(),
          periodStart: latestWeekly.periodStart.toISOString(),
          periodEnd: latestWeekly.periodEnd.toISOString(),
          content: {
            period: {
              start: latestWeekly.periodStart.toISOString(),
              end: latestWeekly.periodEnd.toISOString(),
              nodeCount: latestWeekly.articles.length,
            },
            headline: latestWeekly.headline,
            lede: latestWeekly.lede,
            features: latestWeekly.articles.map((a) => ({
              id: a.id,
              title: a.title,
              area: a.section,
              sourceType: a.section,
              summary: a.dek ?? a.bodyMd.slice(0, 200),
              sourceUrl: null,
              author: null,
              why: a.whyItMatters ?? '',
            })),
            aiSummary: latestWeekly.lede,
            bookmarkIds: [],
          },
        },
      })
    }

    // Legacy Digest table fallback
    const digest = await prisma.digest.findFirst({
      orderBy: { generatedAt: 'desc' },
    })

    if (!digest) {
      return NextResponse.json({ digest: null, edition: null })
    }

    return NextResponse.json({
      digest: {
        id: digest.id,
        generatedAt: digest.generatedAt.toISOString(),
        periodStart: digest.periodStart.toISOString(),
        periodEnd: digest.periodEnd.toISOString(),
        content: JSON.parse(digest.content),
      },
      edition: null,
    })
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to fetch digest' },
      { status: 500 },
    )
  }
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  let body: {
    days?: number
    forceNewVersion?: boolean
    weekKey?: string
    mode?: 'weekly' | 'legacy'
    reading?: { editionId: string; read?: boolean; savedForLater?: boolean; scrollPct?: number }
  } = {}
  try {
    body = await request.json()
  } catch {
    // optional
  }

  try {
    if (body.reading?.editionId) {
      const state = await setReadingState(body.reading.editionId, body.reading)
      return NextResponse.json({ readingState: state })
    }

    if (body.mode === 'legacy') {
      const days = typeof body.days === 'number' && body.days > 0 ? body.days : 7
      const data = await generateDigest(days)
      const digest = await prisma.digest.create({
        data: {
          content: JSON.stringify(data),
          periodStart: new Date(data.period.start),
          periodEnd: new Date(data.period.end),
        },
      })
      return NextResponse.json({
        digest: {
          id: digest.id,
          generatedAt: digest.generatedAt.toISOString(),
          content: data,
        },
      })
    }

    const edition = await generateWeeklyEdition({
      days: body.days,
      forceNewVersion: body.forceNewVersion,
      weekKey: body.weekKey,
    })

    return NextResponse.json({
      edition,
      digest: edition
        ? {
            id: edition.id,
            generatedAt: edition.generatedAt.toISOString(),
            content: {
              period: {
                start: edition.periodStart.toISOString(),
                end: edition.periodEnd.toISOString(),
                nodeCount: edition.articles?.length ?? 0,
              },
              headline: edition.headline,
              lede: edition.lede,
              features: (edition.articles ?? []).map((a) => ({
                id: a.id,
                title: a.title,
                area: a.section,
                sourceType: a.section,
                summary: a.dek ?? a.bodyMd.slice(0, 200),
                sourceUrl: null,
                author: null,
                why: a.whyItMatters ?? '',
              })),
              aiSummary: edition.lede,
              bookmarkIds: [],
            },
          }
        : null,
    })
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to generate digest' },
      { status: 500 },
    )
  }
}
