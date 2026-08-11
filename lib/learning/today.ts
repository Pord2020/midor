/**
 * "Para hoy" queue: due SRS cards + active path continuations,
 * budgeted by minutes available (from goals).
 */
import prisma from '@/lib/db'
import { expireStaleGeneratingPaths } from '@/lib/learning/path-builder'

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

  const minutesBudget = Math.max(5, Math.min(240, defaultBudget))

  // Overdue cards first (estimate 3 min each), then path steps
  const CARD_MIN = 3
  let remaining = minutesBudget
  const plannedCards: typeof dueCards = []
  const overdueCards = dueCards.filter((c) => c.dueAt.getTime() < now.getTime() - 86400000)
  const freshDue = dueCards.filter((c) => !overdueCards.includes(c))

  for (const c of [...overdueCards, ...freshDue]) {
    if (remaining < CARD_MIN) break
    plannedCards.push(c)
    remaining -= CARD_MIN
  }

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
        estimatedMin: step?.estimatedMin ?? 15,
        needsReinforcement,
      }
    })

  const plannedSteps: typeof continuePaths = []
  for (const p of continuePaths) {
    const cost = p.estimatedMin
    if (remaining < Math.min(10, cost)) break
    plannedSteps.push(p)
    remaining -= cost
  }

  const totalPlannedMin = minutesBudget - remaining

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
