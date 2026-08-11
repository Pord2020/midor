import { NextRequest, NextResponse } from 'next/server'
import {
  buildPathFromSeeds,
  getPathDetail,
  listPaths,
  expireStaleGeneratingPaths,
} from '@/lib/learning/path-builder'
import { applyProgress, getResumeState } from '@/lib/learning/progress'
import { getTodayQueue } from '@/lib/learning/today'
import { listGoals } from '@/lib/learning/goal'
import { getTaxonomyStatus } from '@/lib/os-taxonomy/adapter'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 120

/** GET hub state: today + paths + goals + taxonomy */
export async function GET(req: NextRequest) {
  try {
    await expireStaleGeneratingPaths()
    const pathId = req.nextUrl.searchParams.get('pathId')
    const view = req.nextUrl.searchParams.get('view')

    if (pathId && view === 'resume') {
      const resume = await getResumeState(pathId)
      return NextResponse.json(resume)
    }
    if (pathId) {
      const path = await getPathDetail(pathId)
      return NextResponse.json({ path })
    }

    const [today, paths, goals, taxonomy] = await Promise.all([
      getTodayQueue(),
      listPaths(),
      listGoals('active'),
      Promise.resolve(getTaxonomyStatus()),
    ])
    return NextResponse.json({ today, paths, goals, taxonomy })
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : String(e) },
      { status: 500 },
    )
  }
}

/**
 * POST actions:
 * - build path
 * - progress
 */
export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      action?: string
      goalId?: string
      seedIds?: string[]
      title?: string
      level?: string
      minutesBudget?: number
      familyKey?: string
      force?: boolean
      pathId?: string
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
      }
    }

    if (body.action === 'build_path') {
      if (!body.seedIds?.length) {
        return NextResponse.json({ error: 'seedIds required' }, { status: 400 })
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

    if (body.action === 'progress' && body.pathId && body.progress) {
      const p = body.progress
      let action
      switch (p.type) {
        case 'open_step':
          if (!p.stepId) throw new Error('stepId required')
          action = { type: 'open_step' as const, stepId: p.stepId }
          break
        case 'lesson_complete':
          if (!p.stepId) throw new Error('stepId required')
          action = {
            type: 'lesson_complete' as const,
            stepId: p.stepId,
            lessonsDone: p.lessonsDone ?? 1,
            lessonsTotal: p.lessonsTotal ?? 1,
          }
          break
        case 'quiz_attempt':
          if (!p.stepId || p.correct === undefined) throw new Error('stepId+correct required')
          action = {
            type: 'quiz_attempt' as const,
            stepId: p.stepId,
            targetId: p.targetId,
            correct: p.correct,
            response: p.response,
            feedback: p.feedback,
            quizCorrect: p.quizCorrect,
            quizTotal: p.quizTotal,
          }
          break
        case 'set_resume':
          action = {
            type: 'set_resume' as const,
            stepOrder: p.stepOrder ?? 1,
            tab: p.tab,
          }
          break
        case 'master_step':
          if (!p.stepId) throw new Error('stepId required')
          action = { type: 'master_step' as const, stepId: p.stepId }
          break
        default:
          return NextResponse.json({ error: 'Unknown progress type' }, { status: 400 })
      }
      const result = await applyProgress(body.pathId, action)
      return NextResponse.json(result)
    }

    return NextResponse.json({ error: 'Invalid action' }, { status: 400 })
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : String(e) },
      { status: 400 },
    )
  }
}
