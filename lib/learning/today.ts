/**
 * "Para hoy" queue: due SRS cards + active path continuations,
 * budgeted by minutes available (from goals).
 */
import prisma from '@/lib/db'
import { expireStaleGeneratingPaths } from '@/lib/learning/path-builder'

export const DEFAULT_CARD_MINUTES = 3

/**
 * Pure daily plan: never schedule more minutes than the budget.
 * Mirrors getTodayQueue card-then-step greedy packing.
 *
 * Policy for oversized blocks: skip (do not include) without making remaining negative.
 * Never `break` on a too-large step so later smaller steps can still fit.
 */
export function planDailyQueue(opts: {
  minutesBudget: number
  cardCount: number
  cardMinutes?: number
  stepCosts: number[]
}): {
  minutesBudget: number
  plannedCards: number
  plannedSteps: number
  minutesPlanned: number
  minutesRemaining: number
} {
  const minutesBudget = Math.max(5, Math.min(240, Math.floor(Number(opts.minutesBudget) || 25)))
  const CARD_MIN = opts.cardMinutes ?? DEFAULT_CARD_MINUTES
  let remaining = minutesBudget
  let plannedCards = 0
  for (let i = 0; i < opts.cardCount; i++) {
    if (remaining < CARD_MIN) break
    plannedCards++
    remaining -= CARD_MIN
  }
  remaining = Math.max(0, remaining)
  let plannedSteps = 0
  for (const raw of opts.stepCosts) {
    const cost = Math.max(0, raw)
    if (cost <= 0) continue
    // Full cost must fit; oversized blocks are skipped (not included), remaining stays ≥ 0.
    if (cost > remaining) continue
    plannedSteps++
    remaining -= cost
  }
  remaining = Math.max(0, remaining)
  return {
    minutesBudget,
    plannedCards,
    plannedSteps,
    minutesPlanned: minutesBudget - remaining,
    minutesRemaining: remaining,
  }
}

export async function getTodayQueue(opts?: { minutesBudget?: number }) {
  await expireStaleGeneratingPaths()
  const now = new Date()

  const [dueCards, enrollments, goals] = await Promise.all([
    prisma.learningCard.findMany({
      where: { dueAt: { lte: now } },
      include: {
        bookmark: {
          select: { id: true, title: true, area: true, sourceType: true },
        },
      },
      orderBy: { dueAt: 'asc' },
      take: 50,
    }),
    prisma.learningEnrollment.findMany({
      where: { status: 'active' },
      include: {
        path: {
          select: {
            id: true,
            title: true,
            status: true,
            level: true,
            minutesBudget: true,
            goal: { select: { minutesPerDay: true } },
            steps: {
              orderBy: { order: 'asc' },
              select: {
                id: true,
                order: true,
                title: true,
                phase: true,
                bookmarkId: true,
                estimatedMin: true,
              },
            },
          },
        },
        stepProgress: true,
      },
      orderBy: { updatedAt: 'desc' },
      take: 10,
    }),
    prisma.learningGoal.findMany({
      where: { status: 'active' },
      orderBy: { updatedAt: 'desc' },
      take: 5,
    }),
  ])

  const defaultBudget =
    opts?.minutesBudget ??
    goals[0]?.minutesPerDay ??
    enrollments[0]?.path.goal?.minutesPerDay ??
    enrollments[0]?.path.minutesBudget ??
    25

  const minutesBudget = Math.max(5, Math.min(240, Math.floor(Number(defaultBudget) || 25)))

  // Overdue cards first (estimate 3 min each), then path steps.
  // Policy: only include an item if its full cost fits in remaining.
  // A single block larger than the budget is skipped — never drives remaining < 0.
  const CARD_MIN = DEFAULT_CARD_MINUTES
  let remaining = minutesBudget
  const plannedCards: typeof dueCards = []
  const overdueCards = dueCards.filter((c) => c.dueAt.getTime() < now.getTime() - 86400000)
  const freshDue = dueCards.filter((c) => !overdueCards.includes(c))

  for (const c of [...overdueCards, ...freshDue]) {
    if (remaining < CARD_MIN) break
    plannedCards.push(c)
    remaining -= CARD_MIN
  }
  remaining = Math.max(0, remaining)

  const continuePaths = enrollments
    .filter((e) => e.path.status === 'ready')
    .map((e) => {
      const step =
        e.path.steps.find((s) => s.order === e.resumeStepOrder) ?? e.path.steps[0] ?? null
      const progressByStep = new Map(e.stepProgress.map((p) => [p.stepId, p]))
      const done = e.stepProgress.filter((p) => p.evidenceScore >= 0.5).length
      const needsReinforcement = e.stepProgress.some((p) => p.errorStreak >= 2)
      return {
        enrollmentId: e.id,
        pathId: e.path.id,
        pathTitle: e.path.title,
        level: e.path.level,
        resumeStepOrder: e.resumeStepOrder,
        resumeStep: step,
        masteryScore: e.masteryScore,
        stepsDone: done,
        stepsTotal: e.path.steps.length,
        lastUnitTab: e.lastUnitTab,
        stepStatus: step ? progressByStep.get(step.id)?.status ?? 'not_started' : null,
        estimatedMin: Math.max(0, step?.estimatedMin ?? 15),
        needsReinforcement,
      }
    })

  const plannedSteps: typeof continuePaths = []
  for (const p of continuePaths) {
    const cost = Math.max(0, p.estimatedMin)
    if (cost <= 0) continue
    if (cost > remaining) continue
    plannedSteps.push(p)
    remaining -= cost
  }
  remaining = Math.max(0, Math.min(minutesBudget, remaining))
  const totalPlannedMin = Math.max(0, minutesBudget - remaining)

  return {
    date: now.toISOString().slice(0, 10),
    minutesBudget,
    minutesPlanned: totalPlannedMin,
    minutesRemaining: remaining,
    dueCards: plannedCards.map((c) => ({
      id: c.id,
      front: c.front,
      back: c.back,
      cardType: c.cardType,
      dueAt: c.dueAt,
      overdue: c.dueAt.getTime() < now.getTime() - 86400000,
      bookmark: c.bookmark,
    })),
    /** All due (for badge), not just planned */
    dueCardsTotal: dueCards.length,
    overdueCount: overdueCards.length,
    continuePaths: plannedSteps,
    continuePathsTotal: continuePaths.length,
    activeGoals: goals,
    summary: {
      dueCount: dueCards.length,
      plannedCards: plannedCards.length,
      pathCount: plannedSteps.length,
      goalCount: goals.length,
      minutesBudget,
      minutesPlanned: totalPlannedMin,
    },
    emptyGuidance:
      !plannedCards.length && !plannedSteps.length
        ? goals.length
          ? 'Tienes metas activas pero nada en cola. Abre una ruta y continúa el paso pendiente, o genera una si aún no existe.'
          : 'Sin actividad para hoy. Crea una meta de aprendizaje o importa material al Second Brain.'
        : null,
  }
}
