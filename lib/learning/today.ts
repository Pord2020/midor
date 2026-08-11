/**
 * "Para hoy" queue: due SRS cards + active path continuations.
 */
import prisma from '@/lib/db'
import { expireStaleGeneratingPaths } from '@/lib/learning/path-builder'

export async function getTodayQueue() {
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
      take: 30,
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
            steps: {
              orderBy: { order: 'asc' },
              select: { id: true, order: true, title: true, phase: true, bookmarkId: true },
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

  const continuePaths = enrollments
    .filter((e) => e.path.status === 'ready')
    .map((e) => {
      const step =
        e.path.steps.find((s) => s.order === e.resumeStepOrder) ?? e.path.steps[0] ?? null
      const progressByStep = new Map(e.stepProgress.map((p) => [p.stepId, p]))
      const done = e.stepProgress.filter((p) => p.evidenceScore >= 0.5).length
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
      }
    })

  return {
    date: now.toISOString().slice(0, 10),
    dueCards: dueCards.map((c) => ({
      id: c.id,
      front: c.front,
      back: c.back,
      cardType: c.cardType,
      dueAt: c.dueAt,
      bookmark: c.bookmark,
    })),
    continuePaths,
    activeGoals: goals,
    summary: {
      dueCount: dueCards.length,
      pathCount: continuePaths.length,
      goalCount: goals.length,
    },
  }
}
