/**
 * Evidence-based learning progress (not mere page views).
 */
import prisma from '@/lib/db'

export type ProgressAction =
  | { type: 'open_step'; stepId: string }
  | { type: 'lesson_complete'; stepId: string; lessonsDone: number; lessonsTotal: number }
  | { type: 'quiz_attempt'; stepId: string; targetId?: string; correct: boolean; response?: string; feedback?: string; quizCorrect?: number; quizTotal?: number }
  | { type: 'exercise_attempt'; stepId: string; targetId?: string; response?: string }
  | { type: 'set_resume'; stepOrder: number; tab?: string }
  | { type: 'master_step'; stepId: string }

function evidenceScore(p: {
  lessonsDone: number
  lessonsTotal: number
  quizCorrect: number
  quizTotal: number
  status: string
}): number {
  const lessonPart =
    p.lessonsTotal > 0 ? Math.min(1, p.lessonsDone / p.lessonsTotal) * 0.45 : p.status !== 'not_started' ? 0.15 : 0
  const quizPart =
    p.quizTotal > 0 ? Math.min(1, p.quizCorrect / p.quizTotal) * 0.55 : 0
  return Math.min(1, lessonPart + quizPart)
}

function deriveStatus(score: number, lessonsDone: number, quizCorrect: number): string {
  if (score >= 0.85 && quizCorrect > 0) return 'mastered'
  if (quizCorrect > 0) return 'quiz_passed'
  if (lessonsDone > 0) return 'lesson_done'
  if (score > 0) return 'in_progress'
  return 'not_started'
}

export async function getOrCreateEnrollment(pathId: string) {
  let enr = await prisma.learningEnrollment.findFirst({
    where: { pathId, status: 'active' },
  })
  if (enr) return enr
  enr = await prisma.learningEnrollment.create({
    data: { pathId, status: 'active', resumeStepOrder: 1 },
  })
  const steps = await prisma.learningPathStep.findMany({ where: { pathId } })
  if (steps.length) {
    await prisma.learningStepProgress.createMany({
      data: steps.map((s) => ({
        enrollmentId: enr!.id,
        stepId: s.id,
        status: 'not_started',
      })),
    })
  }
  return enr
}

async function upsertStepProgress(
  enrollmentId: string,
  stepId: string,
  patch: Partial<{
    status: string
    lessonsDone: number
    lessonsTotal: number
    quizCorrect: number
    quizTotal: number
  }>,
) {
  const existing = await prisma.learningStepProgress.findUnique({
    where: { enrollmentId_stepId: { enrollmentId, stepId } },
  })
  const base = existing ?? {
    lessonsDone: 0,
    lessonsTotal: 0,
    quizCorrect: 0,
    quizTotal: 0,
    status: 'not_started',
    evidenceScore: 0,
  }
  const next = {
    lessonsDone: patch.lessonsDone ?? base.lessonsDone,
    lessonsTotal: patch.lessonsTotal ?? base.lessonsTotal,
    quizCorrect: patch.quizCorrect ?? base.quizCorrect,
    quizTotal: patch.quizTotal ?? base.quizTotal,
    status: patch.status ?? base.status,
  }
  const score = evidenceScore(next)
  const status = patch.status ?? deriveStatus(score, next.lessonsDone, next.quizCorrect)

  if (existing) {
    return prisma.learningStepProgress.update({
      where: { id: existing.id },
      data: { ...next, evidenceScore: score, status, lastActivityAt: new Date() },
    })
  }
  return prisma.learningStepProgress.create({
    data: {
      enrollmentId,
      stepId,
      ...next,
      evidenceScore: score,
      status,
    },
  })
}

async function refreshMastery(enrollmentId: string) {
  const rows = await prisma.learningStepProgress.findMany({ where: { enrollmentId } })
  if (!rows.length) return 0
  const mastery = rows.reduce((a, r) => a + r.evidenceScore, 0) / rows.length
  await prisma.learningEnrollment.update({
    where: { id: enrollmentId },
    data: {
      masteryScore: mastery,
      status: mastery >= 0.9 ? 'completed' : 'active',
      completedAt: mastery >= 0.9 ? new Date() : null,
      updatedAt: new Date(),
    },
  })
  return mastery
}

export async function applyProgress(pathId: string, action: ProgressAction) {
  const enrollment = await getOrCreateEnrollment(pathId)
  const path = await prisma.learningPath.findUnique({ where: { id: pathId } })

  switch (action.type) {
    case 'open_step': {
      const step = await prisma.learningPathStep.findUnique({ where: { id: action.stepId } })
      if (step) {
        await prisma.learningEnrollment.update({
          where: { id: enrollment.id },
          data: { resumeStepOrder: step.order, updatedAt: new Date() },
        })
        await upsertStepProgress(enrollment.id, action.stepId, { status: 'in_progress' })
      }
      break
    }
    case 'lesson_complete': {
      await upsertStepProgress(enrollment.id, action.stepId, {
        lessonsDone: action.lessonsDone,
        lessonsTotal: action.lessonsTotal,
        status: 'lesson_done',
      })
      await prisma.learningEvent.create({
        data: {
          pathId,
          kind: 'lesson_complete',
          payload: JSON.stringify(action),
        },
      })
      break
    }
    case 'quiz_attempt': {
      await prisma.learningAttempt.create({
        data: {
          enrollmentId: enrollment.id,
          stepId: action.stepId,
          kind: 'quiz',
          targetId: action.targetId ?? null,
          correct: action.correct,
          response: action.response ?? null,
          feedback: action.feedback ?? null,
        },
      })
      const prog = await prisma.learningStepProgress.findUnique({
        where: {
          enrollmentId_stepId: { enrollmentId: enrollment.id, stepId: action.stepId },
        },
      })
      const quizCorrect = action.quizCorrect ?? (prog?.quizCorrect ?? 0) + (action.correct ? 1 : 0)
      const quizTotal = action.quizTotal ?? (prog?.quizTotal ?? 0) + 1
      await upsertStepProgress(enrollment.id, action.stepId, {
        quizCorrect,
        quizTotal,
      })
      await prisma.learningEvent.create({
        data: {
          pathId,
          kind: 'quiz_attempt',
          payload: JSON.stringify({ correct: action.correct, stepId: action.stepId }),
        },
      })
      break
    }
    case 'exercise_attempt': {
      await prisma.learningAttempt.create({
        data: {
          enrollmentId: enrollment.id,
          stepId: action.stepId,
          kind: 'exercise',
          targetId: action.targetId ?? null,
          response: action.response ?? null,
        },
      })
      await upsertStepProgress(enrollment.id, action.stepId, { status: 'in_progress' })
      break
    }
    case 'set_resume': {
      await prisma.learningEnrollment.update({
        where: { id: enrollment.id },
        data: {
          resumeStepOrder: action.stepOrder,
          lastUnitTab: action.tab ?? undefined,
          updatedAt: new Date(),
        },
      })
      await prisma.learningEvent.create({
        data: {
          pathId,
          kind: 'resume',
          payload: JSON.stringify(action),
        },
      })
      break
    }
    case 'master_step': {
      await upsertStepProgress(enrollment.id, action.stepId, {
        lessonsDone: 1,
        lessonsTotal: 1,
        quizCorrect: 1,
        quizTotal: 1,
        status: 'mastered',
      })
      break
    }
  }

  const mastery = await refreshMastery(enrollment.id)
  return {
    enrollment: await prisma.learningEnrollment.findUnique({
      where: { id: enrollment.id },
      include: { stepProgress: true },
    }),
    mastery,
    pathStatus: path?.status,
  }
}

export async function getResumeState(pathId: string) {
  const enrollment = await getOrCreateEnrollment(pathId)
  const step = await prisma.learningPathStep.findFirst({
    where: { pathId, order: enrollment.resumeStepOrder },
    include: {
      bookmark: {
        select: { id: true, title: true, vaultPath: true, sourceType: true },
      },
    },
  })
  return { enrollment, resumeStep: step }
}
