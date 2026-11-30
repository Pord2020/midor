import { NextRequest, NextResponse } from 'next/server'
import { createGoal, listGoals, getGoal } from '@/lib/learning/goal'
import { internalApiError } from '@/lib/api-error'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const SAFE_GOAL_ERRORS = new Map([
  ['El título de la meta es obligatorio', 'El título de la meta es obligatorio'],
  ['Uno o más nodos semilla no existen', 'Uno o más nodos semilla no existen'],
  [
    'No hay nodos semilla. Escribe un tema más específico, elige bookmarks del Second Brain, o una hebra de Taxonomy.',
    'No hay nodos semilla. Escribe un tema más específico, elige bookmarks del Second Brain, o una hebra de Taxonomy.',
  ],
])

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
    return internalApiError('learn.goals.get', e, 'No se pudieron cargar las metas.')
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
    const safeMessage = e instanceof Error ? SAFE_GOAL_ERRORS.get(e.message) : undefined
    if (safeMessage) {
      return NextResponse.json({ error: safeMessage }, { status: 400 })
    }
    return internalApiError('learn.goals.post', e, 'No se pudo crear la meta.')
  }
}
