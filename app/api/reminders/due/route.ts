import { NextResponse } from 'next/server'
import prisma from '@/lib/db'
import { internalApiError } from '@/lib/api-error'

export async function GET(): Promise<NextResponse> {
  try {
    const reminders = await prisma.bookmark.findMany({
      where: {
        reminderAt: {
          lte: new Date(),
          not: null,
        },
      },
      select: {
        id: true,
        sourceId: true,
        sourceType: true,
        title: true,
        content: true,
        text: true,
        authorHandle: true,
        authorName: true,
        tweetCreatedAt: true,
        reminderAt: true,
        reminderNote: true,
        categories: {
          include: {
            category: {
              select: { id: true, name: true, slug: true, color: true },
            },
          },
        },
      },
      orderBy: { reminderAt: 'asc' },
    })

    const formatted = reminders.map((b) => ({
      id: b.id,
      sourceId: b.sourceId,
      sourceType: b.sourceType,
      title: b.title,
      content: b.content,
      text: b.text,
      authorHandle: b.authorHandle,
      authorName: b.authorName,
      tweetCreatedAt: b.tweetCreatedAt?.toISOString() ?? null,
      reminderAt: b.reminderAt?.toISOString() ?? null,
      reminderNote: b.reminderNote,
      categories: b.categories.map((bc) => ({
        id: bc.category.id,
        name: bc.category.name,
        slug: bc.category.slug,
        color: bc.category.color,
        confidence: bc.confidence,
      })),
    }))

    return NextResponse.json({ reminders: formatted })
  } catch (err) {
    return internalApiError('reminders.due.get', err, 'No se pudieron cargar los recordatorios pendientes.')
  }
}
