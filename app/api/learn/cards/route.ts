import { NextRequest, NextResponse } from 'next/server'
import { redactDiagnostic } from '@/lib/redact-diagnostic'
import prisma from '@/lib/db'
import { generateCardsForBookmark, reviewCard } from '@/lib/learning'

export async function GET(request: NextRequest) {
  const due = request.nextUrl.searchParams.get('due') === '1'
  const bookmarkId = request.nextUrl.searchParams.get('bookmarkId')

  const cards = await prisma.learningCard.findMany({
    where: {
      ...(due ? { dueAt: { lte: new Date() } } : {}),
      ...(bookmarkId ? { bookmarkId } : {}),
    },
    include: {
      bookmark: {
        select: { id: true, title: true, area: true, sourceType: true, vaultPath: true },
      },
    },
    orderBy: { dueAt: 'asc' },
    take: 50,
  })

  return NextResponse.json({ cards })
}

export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as {
    action?: 'generate' | 'review' | 'generate-batch'
    bookmarkId?: string
    cardId?: string
    quality?: number
    count?: number
  }

  if (body.action === 'review' && body.cardId != null && body.quality != null) {
    const card = await reviewCard(body.cardId, body.quality)
    return NextResponse.json({ card })
  }

  if (body.action === 'generate' && body.bookmarkId) {
    const cards = await generateCardsForBookmark(body.bookmarkId, body.count ?? 3)
    return NextResponse.json({ cards })
  }

  // Auto-generate for concepts without cards
  if (body.action === 'generate-batch') {
    const concepts = await prisma.bookmark.findMany({
      where: {
        sourceType: 'concepto',
        cards: { none: {} },
      },
      take: 8,
      orderBy: { updatedAt: 'desc' },
    })
    const all = []
    for (const c of concepts) {
      try {
        const cards = await generateCardsForBookmark(c.id, 2)
        all.push(...cards)
      } catch (e) {
        console.error(`[learn.cards] card=${c.id} ${redactDiagnostic(e)}`)
      }
    }
    return NextResponse.json({ cards: all, concepts: concepts.length })
  }

  return NextResponse.json({ error: 'Invalid action' }, { status: 400 })
}
