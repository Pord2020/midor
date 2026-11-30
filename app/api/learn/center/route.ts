import { NextRequest, NextResponse } from 'next/server'
import {
  buildPathFromSeeds,
  getPathDetail,
  listPaths,
  expireStaleGeneratingPaths,
  regeneratePath,
} from '@/lib/learning/path-builder'
import { applyProgress, getResumeState } from '@/lib/learning/progress'
import { getTodayQueue } from '@/lib/learning/today'
import { createGoal, listGoals, parseSeedIds, resolveSeedsFromQuery } from '@/lib/learning/goal'
import { applyPathEdits, type StepEdit } from '@/lib/learning/path-edit'
import { getUnitView } from '@/lib/learning/unit'
import { getTaxonomyStatus, listTaxonomyThreads } from '@/lib/os-taxonomy/adapter'
import prisma from '@/lib/db'
import { internalApiError } from '@/lib/api-error'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 120

/** GET hub state: today + paths + goals + taxonomy */
export async function GET(req: NextRequest) {
  try {
    await expireStaleGeneratingPaths()
    const pathId = req.nextUrl.searchParams.get('pathId')
    const stepId = req.nextUrl.searchParams.get('stepId')
    const view = req.nextUrl.searchParams.get('view')
    const q = req.nextUrl.searchParams.get('q')

    if (view === 'search_seeds' && q) {
      const ids = await resolveSeedsFromQuery(q, 12)
      const seeds = ids.length
        ? await prisma.bookmark.findMany({
            where: { id: { in: ids } },
            select: { id: true, title: true, area: true, text: true, sourceType: true },
          })
        : []
      return NextResponse.json({ seeds })
    }

    if (view === 'taxonomy_threads') {
      const threads = listTaxonomyThreads()
      return NextResponse.json({ threads, taxonomy: getTaxonomyStatus() })
    }

    if (pathId && stepId && view === 'unit') {
      const unit = await getUnitView({ pathId, stepId })
      return NextResponse.json({ unit })
    }

    if (pathId && view === 'resume') {
      const resume = await getResumeState(pathId)
      return NextResponse.json(resume)
    }
    if (pathId) {
      const path = await getPathDetail(pathId)
      return NextResponse.json({ path })
    }

    const minutes = req.nextUrl.searchParams.get('minutes')
    const [today, paths, goals, taxonomy] = await Promise.all([
      getTodayQueue({
        minutesBudget: minutes ? Number(minutes) : undefined,
      }),
      listPaths(),
      listGoals('active'),
      Promise.resolve(getTaxonomyStatus()),
    ])
    return NextResponse.json({ today, paths, goals, taxonomy })
  } catch (e) {
    return internalApiError('learn.center.get', e, 'No se pudo cargar el centro de aprendizaje.')
  }
}

/**
 * POST actions:
 * - create_goal_and_path
 * - build_path
 * - regenerate
 * - edit_path
 * - progress
 */
export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      action?: string
      goalId?: string
      seedIds?: string[]
      title?: string
      description?: string
      purpose?: string
      horizonDays?: number
      sourceMode?: 'free_text' | 'bookmarks' | 'taxonomy_thread'
      freeTextQuery?: string
      level?: string
      minutesBudget?: number
      minutesPerDay?: number
      familyKey?: string
      force?: boolean
      pathId?: string
      edits?: StepEdit[]
      progress?: {
        type: string
        stepId?: string
        stepOrder?: number
        tab?: string
        lessonsDone?: number
        lessonsTotal?: number
        targetId?: string
        correct?: boolean
        response?: string
        feedback?: string
        quizCorrect?: number
        quizTotal?: number
        difficulty?: string
        text?: string
      }
    }

    if (body.action === 'create_goal_and_path') {
      if (!body.title?.trim()) {
        return NextResponse.json({ error: 'title required' }, { status: 400 })
      }
      let seedIds = body.seedIds ?? []
      if (!seedIds.length && body.freeTextQuery) {
        seedIds = await resolveSeedsFromQuery(body.freeTextQuery)
      }
      const goal = await createGoal({
        title: body.title,
        description: body.description,
        purpose: body.purpose,
        horizonDays: body.horizonDays,
        sourceMode: body.sourceMode,
        freeTextQuery: body.freeTextQuery,
        level: body.level,
        minutesPerDay: body.minutesPerDay ?? body.minutesBudget,
        seedIds,
      })
      const seeds = parseSeedIds(goal)
      if (!seeds.length) {
        return NextResponse.json(
          {
            error:
              'Meta creada sin semillas resolubles. Añade bookmarks o reformula el texto libre.',
            goal,
          },
          { status: 400 },
        )
      }
      const path = await buildPathFromSeeds({
        goalId: goal.id,
        seedIds: seeds,
        title: body.title,
        level: body.level ?? goal.level,
        minutesBudget: body.minutesPerDay ?? body.minutesBudget ?? goal.minutesPerDay,
        force: body.force,
      })
      return NextResponse.json({ goal, path })
    }

    if (body.action === 'build_path') {
      if (!body.seedIds?.length) {
        return NextResponse.json(
          {
            error:
              'seedIds required — elige nodos del Second Brain o resuelve texto libre antes de generar la ruta',
          },
          { status: 400 },
        )
      }
      const path = await buildPathFromSeeds({
        goalId: body.goalId,
        seedIds: body.seedIds,
        title: body.title,
        level: body.level,
        minutesBudget: body.minutesBudget,
        familyKey: body.familyKey,
        force: body.force,
      })
      return NextResponse.json({ path })
    }

    if (body.action === 'regenerate' && body.pathId) {
      const path = await regeneratePath(body.pathId)
      return NextResponse.json({ path })
    }

    if (body.action === 'edit_path' && body.pathId && body.edits) {
      const path = await applyPathEdits(body.pathId, body.edits)
      return NextResponse.json({ path })
    }

    if (body.action === 'progress' && body.pathId && body.progress) {
      const p = body.progress
      let action
      switch (p.type) {
        case 'open_step':
          if (!p.stepId) {
            return NextResponse.json({ error: 'stepId required' }, { status: 400 })
          }
          action = { type: 'open_step' as const, stepId: p.stepId }
          break
        case 'lesson_complete':
          if (!p.stepId) {
            return NextResponse.json({ error: 'stepId required' }, { status: 400 })
          }
          action = {
            type: 'lesson_complete' as const,
            stepId: p.stepId,
            lessonsDone: p.lessonsDone ?? 1,
            lessonsTotal: p.lessonsTotal ?? 1,
          }
          break
        case 'quiz_attempt':
          if (!p.stepId || p.correct === undefined) {
            return NextResponse.json({ error: 'stepId+correct required' }, { status: 400 })
          }
          action = {
            type: 'quiz_attempt' as const,
            stepId: p.stepId,
            targetId: p.targetId,
            correct: p.correct,
            response: p.response,
            feedback: p.feedback,
            quizCorrect: p.quizCorrect,
            quizTotal: p.quizTotal,
            difficulty: p.difficulty,
          }
          break
        case 'exercise_attempt':
          if (!p.stepId) {
            return NextResponse.json({ error: 'stepId required' }, { status: 400 })
          }
          action = {
            type: 'exercise_attempt' as const,
            stepId: p.stepId,
            targetId: p.targetId,
            response: p.response,
            correct: p.correct,
          }
          break
        case 'application':
          if (!p.stepId || !p.response) {
            return NextResponse.json({ error: 'stepId+response required' }, { status: 400 })
          }
          action = { type: 'application' as const, stepId: p.stepId, response: p.response }
          break
        case 'reflection':
          if (!p.stepId || !p.text) {
            return NextResponse.json({ error: 'stepId+text required' }, { status: 400 })
          }
          action = { type: 'reflection' as const, stepId: p.stepId, text: p.text }
          break
        case 'set_difficulty':
          if (!p.stepId || !p.difficulty) {
            return NextResponse.json({ error: 'stepId+difficulty required' }, { status: 400 })
          }
          if (!['easy', 'medium', 'hard'].includes(p.difficulty)) {
            return NextResponse.json(
              { error: 'difficulty must be easy|medium|hard' },
              { status: 400 },
            )
          }
          action = {
            type: 'set_difficulty' as const,
            stepId: p.stepId,
            difficulty: p.difficulty as 'easy' | 'medium' | 'hard',
          }
          break
        case 'set_resume':
          action = {
            type: 'set_resume' as const,
            stepOrder: p.stepOrder ?? 1,
            tab: p.tab,
          }
          break
        default:
          return NextResponse.json({ error: 'Unknown progress type' }, { status: 400 })
      }
      const result = await applyProgress(body.pathId, action)
      return NextResponse.json(result)
    }

    return NextResponse.json({ error: 'Invalid action' }, { status: 400 })
  } catch (e) {
    return internalApiError('learn.center.post', e, 'No se pudo completar la operación de aprendizaje.')
  }
}
