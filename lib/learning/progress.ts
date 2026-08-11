/**
 * Evidence-based learning progress (not mere page views).
 */
import prisma from '@/lib/db'

export type ProgressAction =
  | { type: 'open_step'; stepId: string }
  | { type: 'lesson_complete'; stepId: string; lessonsDone: number; lessonsTotal: number }
  | {
      type: 'quiz_attempt'
      stepId: string
      targetId?: string
      correct: boolean
      response?: string
      feedback?: string
      quizCorrect?: number
      quizTotal?: number
      difficulty?: string
    }
  | { type: 'exercise_attempt'; stepId: string; targetId?: string; response?: string; correct?: boolean }
  | { type: 'set_resume'; stepOrder: number; tab?: string }
  | { type: 'master_step'; stepId: string }
  | { type: 'reflection'; stepId: string; text: string }
  | { type: 'set_difficulty'; stepId: string; difficulty: 'easy' | 'medium' | 'hard' }
  | { type: 'application'; stepId: string; response: string }

function evidenceScore(p: {
  lessonsDone: number
  lessonsTotal: number
  quizCorrect: number
  quizTotal: number
  status: string
  hasReflection?: boolean
  hasApplication?: boolean
}): number {
  const lessonPart =
    p.lessonsTotal > 0 ? Math.min(1, p.lessonsDone / p.lessonsTotal) * 0.35 : p.status !== 'not_started' ? 0.1 : 0
  const quizPart =
    p.quizTotal > 0 ? Math.min(1, p.quizCorrect / p.quizTotal) * 0.4 : 0
  const reflectPart = p.hasReflection ? 0.15 : 0
  const appPart = p.hasApplication ? 0.1 : 0
  return Math.min(1, lessonPart + quizPart + reflectPart + appPart)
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
    reflectionText: string
    lastDifficulty: string
    errorStreak: number
    hasApplication: boolean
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
    reflectionText: null as string | null,
    lastDifficulty: null as string | null,
    errorStreak: 0,
  }
  const next = {
    lessonsDone: patch.lessonsDone ?? base.lessonsDone,
    lessonsTotal: patch.lessonsTotal ?? base.lessonsTotal,
    quizCorrect: patch.quizCorrect ?? base.quizCorrect,
    quizTotal: patch.quizTotal ?? base.quizTotal,
    status: patch.status ?? base.status,
    reflectionText: patch.reflectionText ?? base.reflectionText,
    lastDifficulty: patch.lastDifficulty ?? base.lastDifficulty,
    errorStreak: patch.errorStreak ?? base.errorStreak,
  }
  const score = evidenceScore({
    ...next,
    hasReflection: Boolean(next.reflectionText),
    hasApplication: patch.hasApplication || next.status === 'mastered',
  })
  const status = patch.status ?? deriveStatus(score, next.lessonsDone, next.quizCorrect)

  if (existing) {
    return prisma.learningStepProgress.update({
      where: { id: existing.id },
      data: {
        lessonsDone: next.lessonsDone,
        lessonsTotal: next.lessonsTotal,
        quizCorrect: next.quizCorrect,
        quizTotal: next.quizTotal,
        reflectionText: next.reflectionText,
        lastDifficulty: next.lastDifficulty,
        errorStreak: next.errorStreak,
        evidenceScore: score,
        status,
        lastActivityAt: new Date(),
      },
    })
  }
  return prisma.learningStepProgress.create({
    data: {
      enrollmentId,
      stepId,
      lessonsDone: next.lessonsDone,
      lessonsTotal: next.lessonsTotal,
      quizCorrect: next.quizCorrect,
      quizTotal: next.quizTotal,
      reflectionText: next.reflectionText,
      lastDifficulty: next.lastDifficulty,
      errorStreak: next.errorStreak,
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

function buildQuizFeedback(correct: boolean, response?: string, explicit?: string): string {
  if (explicit) return explicit
  if (correct) {
    return 'Correcto. Has recuperado el concepto con evidencia propia, no solo por haber abierto la unidad.'
  }
  return [
    'Incorrecto o incompleto.',
    response ? `Tu respuesta: «${response.slice(0, 200)}».` : '',
    'Revisa el material fuente y reintenta. Si fallas de nuevo, se recomendará reforzamiento.',
  ]
    .filter(Boolean)
    .join(' ')
}

export async function applyProgress(pathId: string, action: ProgressAction) {
  const enrollment = await getOrCreateEnrollment(pathId)
  const path = await prisma.learningPath.findUnique({ where: { id: pathId } })
  if (path?.status === 'superseded') {
    throw new Error('Esta versión de la ruta está obsoleta. Continúa en la versión actual.')
  }

  let reinforcement: { recommend: boolean; message: string } | null = null
  let feedback: string | undefined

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
      feedback = buildQuizFeedback(action.correct, action.response, action.feedback)
      await prisma.learningAttempt.create({
        data: {
          enrollmentId: enrollment.id,
          stepId: action.stepId,
          kind: 'quiz',
          targetId: action.targetId ?? null,
          correct: action.correct,
          response: action.response ?? null,
          feedback,
        },
      })
      const prog = await prisma.learningStepProgress.findUnique({
        where: {
          enrollmentId_stepId: { enrollmentId: enrollment.id, stepId: action.stepId },
        },
      })
      const quizCorrect = action.quizCorrect ?? (prog?.quizCorrect ?? 0) + (action.correct ? 1 : 0)
      const quizTotal = action.quizTotal ?? (prog?.quizTotal ?? 0) + 1
      const errorStreak = action.correct ? 0 : (prog?.errorStreak ?? 0) + 1
      await upsertStepProgress(enrollment.id, action.stepId, {
        quizCorrect,
        quizTotal,
        errorStreak,
        lastDifficulty: action.difficulty ?? prog?.lastDifficulty ?? undefined,
      })
      if (errorStreak >= 2) {
        reinforcement = {
          recommend: true,
          message:
            'Errores reiterados: baja la dificultad, repasa la fuente y genera una tarjeta de repaso antes de avanzar.',
        }
      }
      await prisma.learningEvent.create({
        data: {
          pathId,
          kind: 'quiz_attempt',
          payload: JSON.stringify({ correct: action.correct, stepId: action.stepId, errorStreak }),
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
          correct: action.correct ?? null,
          response: action.response ?? null,
          feedback: action.correct === false
            ? 'Aplicación incompleta. Revisa el material y reintenta con un ejemplo propio.'
            : 'Aplicación registrada.',
        },
      })
      await upsertStepProgress(enrollment.id, action.stepId, {
        status: 'in_progress',
        hasApplication: true,
      })
      break
    }
    case 'application': {
      await prisma.learningAttempt.create({
        data: {
          enrollmentId: enrollment.id,
          stepId: action.stepId,
          kind: 'exercise',
          response: action.response,
          feedback: 'Aplicación registrada como evidencia (no cuenta como dominio completo sin quiz).',
        },
      })
      await upsertStepProgress(enrollment.id, action.stepId, {
        status: 'in_progress',
        hasApplication: true,
      })
      break
    }
    case 'reflection': {
      const text = action.text.trim()
      if (text.length < 8) {
        throw new Error('La reflexión debe tener al menos unas pocas palabras (evidencia de pensamiento).')
      }
      await upsertStepProgress(enrollment.id, action.stepId, {
        reflectionText: text.slice(0, 4000),
      })
      await prisma.learningEvent.create({
        data: {
          pathId,
          kind: 'reflection',
          payload: JSON.stringify({ stepId: action.stepId, len: text.length }),
        },
      })
      break
    }
    case 'set_difficulty': {
      await upsertStepProgress(enrollment.id, action.stepId, {
        lastDifficulty: action.difficulty,
      })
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
        hasApplication: true,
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
    feedback,
    reinforcement,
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
  return {
    enrollment,
    resumeStep: step,
    lastUnitTab: enrollment.lastUnitTab,
  }
}
