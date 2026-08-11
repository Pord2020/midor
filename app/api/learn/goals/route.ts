import { NextRequest, NextResponse } from 'next/server'
import { createGoal, listGoals, getGoal } from '@/lib/learning/goal'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  try {
    const id = req.nextUrl.searchParams.get('id')
    if (id) {
      const goal = await getGoal(id)
      return NextResponse.json({ goal })
    }
    const status = req.nextUrl.searchParams.get('status') ?? undefined
    const goals = await listGoals(status ?? undefined)
    return NextResponse.json({ goals })
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : String(e) },
      { status: 500 },
    )
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      title?: string
      description?: string
      purpose?: string
      horizonDays?: number
      sourceMode?: 'free_text' | 'bookmarks' | 'taxonomy_thread'
      freeTextQuery?: string
      level?: string
      minutesPerDay?: number
      seedIds?: string[]
    }
    if (!body.title?.trim()) {
      return NextResponse.json({ error: 'title required' }, { status: 400 })
    }
    const goal = await createGoal({
      title: body.title,
      description: body.description,
      purpose: body.purpose,
      horizonDays: body.horizonDays,
      sourceMode: body.sourceMode,
      freeTextQuery: body.freeTextQuery,
      level: body.level,
      minutesPerDay: body.minutesPerDay,
      seedIds: body.seedIds,
    })
    return NextResponse.json({ goal })
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : String(e) },
      { status: 400 },
    )
  }
}
