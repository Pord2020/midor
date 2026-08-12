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
  | { type: 'reflection'; stepId: string; text: string }
  | { type: 'set_difficulty'; stepId: string; difficulty: 'easy' | 'medium' | 'hard' }
  | { type: 'application'; stepId: string; response: string }

function clampUnit(n: number): number {
  if (!Number.isFinite(n)) return 0
  return Math.max(0, Math.min(1, n))
}

function clampNonNegInt(n: number): number {
  if (!Number.isFinite(n)) return 0
  return Math.max(0, Math.floor(n))
}

/** Normalize counters: non-negative ints; done/correct never exceed totals. */
export function normalizeProgressCounters(input: {
  lessonsDone: number
  lessonsTotal: number
  quizCorrect: number
  quizTotal: number
}): {
  lessonsDone: number
  lessonsTotal: number
  quizCorrect: number
  quizTotal: number
} {
  const lessonsTotal = clampNonNegInt(input.lessonsTotal)
  const lessonsDone = Math.min(clampNonNegInt(input.lessonsDone), lessonsTotal)
  const quizTotal = clampNonNegInt(input.quizTotal)
  const quizCorrect = Math.min(clampNonNegInt(input.quizCorrect), quizTotal)
  return { lessonsDone, lessonsTotal, quizCorrect, quizTotal }
}

function assertValidCounterInput(
  label: string,
  done: number,
  total: number,
): void {
  if (!Number.isFinite(done) || !Number.isFinite(total)) {
    throw new Error(`Contadores de ${label} inválidos`)
  }
  if (done < 0 || total < 0) {
    throw new Error(`Contadores de ${label} no pueden ser negativos`)
  }
  if (done > total) {
    throw new Error(`Contadores de ${label}: done no puede exceder total`)
  }
}

/** Pure evidence score in [0, 1], shared by progress writes and invariant checks. */
export function computeEvidenceScore(p: {
  lessonsDone: number
  lessonsTotal: number
  quizCorrect: number
  quizTotal: number
  status: string
  hasReflection?: boolean
  hasApplication?: boolean
}): number {
  // Evidence only — status / page-open alone never grants lesson credit.
  const lessonPart =
    p.lessonsTotal > 0 ? Math.min(1, p.lessonsDone / p.lessonsTotal) * 0.35 : 0
  const quizPart =
    p.quizTotal > 0 ? Math.min(1, p.quizCorrect / p.quizTotal) * 0.4 : 0
  const reflectPart = p.hasReflection ? 0.15 : 0
  const appPart = p.hasApplication ? 0.1 : 0
  return clampUnit(lessonPart + quizPart + reflectPart + appPart)
}

/** Mastery = mean of step evidence scores, clamped to [0, 1]. */
export function computeMasteryScore(evidenceScores: number[]): number {
  if (!evidenceScores.length) return 0
  const sum = evidenceScores.reduce((a, s) => a + clampUnit(s), 0)
  return clampUnit(sum / evidenceScores.length)
}

/** Resume order must point at a step order that exists on the path. */
export function resumePointsToPathStep(
  resumeStepOrder: number,
  stepOrders: number[],
): boolean {
  return stepOrders.includes(resumeStepOrder)
}

/** At most one active enrollment per path (logical invariant). */
export function singleActiveEnrollment(
  enrollments: Array<{ pathId: string; status: string }>,
  pathId: string,
): boolean {
  return enrollments.filter((e) => e.pathId === pathId && e.status === 'active').length <= 1
}

function evidenceScore(p: {
  lessonsDone: number
  lessonsTotal: number
  quizCorrect: number
  quizTotal: number
  status: string
  hasReflection?: boolean
  hasApplication?: boolean
}): number {
  return computeEvidenceScore(p)
}

function deriveStatus(score: number, lessonsDone: number, quizCorrect: number): string {
  if (score >= 0.85 && quizCorrect > 0) return 'mastered'
  if (quizCorrect > 0) return 'quiz_passed'
  if (lessonsDone > 0) return 'lesson_done'
  if (score > 0) return 'in_progress'
  return 'not_started'
}

async function assertPathEnrollable(pathId: string) {
  const path = await prisma.learningPath.findUnique({ where: { id: pathId } })
  if (!path) {
    throw new Error('Ruta no encontrada')
  }
  if (path.status === 'superseded') {
    throw new Error('Esta versión de la ruta está obsoleta. Continúa en la versión actual.')
  }
  if (path.status === 'generating') {
    throw new Error('La ruta aún se está generando. Espera o reintenta.')
  }
  if (path.status === 'error') {
    throw new Error('La ruta está en error y no admite progreso. Regenera o reintenta la generación.')
  }
  return path
}

async function assertStepOnPath(pathId: string, stepId: string) {
  const step = await prisma.learningPathStep.findFirst({
    where: { id: stepId, pathId },
  })
  if (!step) {
    throw new Error('El paso no pertenece a esta ruta')
  }
  return step
}

export async function getOrCreateEnrollment(
  pathId: string,
) {
  await assertPathEnrollable(pathId)

  const existing = await prisma.learningEnrollment.findFirst({
    where: { pathId },
    orderBy: { startedAt: 'asc' },
  })
  if (existing) {
    return existing
  }

  const steps = await prisma.learningPathStep.findMany({ where: { pathId } })
  try {
    return await prisma.$transaction(async (tx) => {
      const enrollment = await tx.learningEnrollment.create({
        data: { pathId, status: 'active', resumeStepOrder: steps[0]?.order ?? 1 },
      })
      if (steps.length) {
        await tx.learningStepProgress.createMany({
          data: steps.map((s) => ({
            enrollmentId: enrollment.id,
            stepId: s.id,
            status: 'not_started',
          })),
        })
      }
      return enrollment
    })
  } catch (error) {
    // A concurrent creator may win the unique pathId claim.
    const winner = await prisma.learningEnrollment.findFirst({ where: { pathId } })
    if (winner) return winner
    throw error
  }
}

type ProgressStore = Pick<typeof prisma, 'learningStepProgress' | 'learningEnrollment'>

async function upsertStepProgress(
  db: ProgressStore,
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
  const existing = await db.learningStepProgress.findUnique({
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
    hasApplication: false,
  }
  const counters = normalizeProgressCounters({
    lessonsDone: patch.lessonsDone ?? base.lessonsDone,
    lessonsTotal: patch.lessonsTotal ?? base.lessonsTotal,
    quizCorrect: patch.quizCorrect ?? base.quizCorrect,
    quizTotal: patch.quizTotal ?? base.quizTotal,
  })
  const next = {
    ...counters,
    status: patch.status ?? base.status,
    reflectionText: patch.reflectionText ?? base.reflectionText,
    lastDifficulty: patch.lastDifficulty ?? base.lastDifficulty,
    errorStreak: clampNonNegInt(patch.errorStreak ?? base.errorStreak),
    hasApplication: patch.hasApplication ?? base.hasApplication,
  }
  const computed = evidenceScore({
    ...next,
    hasReflection: Boolean(next.reflectionText),
    hasApplication: next.hasApplication,
  })
  // Explicit mastery pins full evidence so path completion (avg ≥ 0.9) is reachable.
  const score =
    patch.status === 'mastered' || next.status === 'mastered'
      ? 1
      : computed
  const status =
    patch.status ??
    (score >= 1 ? 'mastered' : deriveStatus(score, next.lessonsDone, next.quizCorrect))

  if (existing) {
    return db.learningStepProgress.update({
      where: { id: existing.id },
      data: {
        lessonsDone: next.lessonsDone,
        lessonsTotal: next.lessonsTotal,
        quizCorrect: next.quizCorrect,
        quizTotal: next.quizTotal,
        reflectionText: next.reflectionText,
        lastDifficulty: next.lastDifficulty,
        errorStreak: next.errorStreak,
        hasApplication: next.hasApplication,
        evidenceScore: score,
        status,
        lastActivityAt: new Date(),
      },
    })
  }
  return db.learningStepProgress.create({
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
      hasApplication: next.hasApplication,
      evidenceScore: score,
      status,
    },
  })
}

async function refreshMastery(db: ProgressStore, enrollmentId: string) {
  const rows = await db.learningStepProgress.findMany({ where: { enrollmentId } })
  if (!rows.length) return 0
  const mastery = computeMasteryScore(rows.map((r) => r.evidenceScore))
  await db.learningEnrollment.update({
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
  // Validate path + step ownership BEFORE any enrollment/writes (no partial rows on reject).
  const path = await assertPathEnrollable(pathId)

  if ('stepId' in action && action.stepId) {
    await assertStepOnPath(pathId, action.stepId)
  }

  if (action.type === 'lesson_complete') {
    assertValidCounterInput('lección', action.lessonsDone, action.lessonsTotal)
  }
  if (action.type === 'quiz_attempt') {
    if (action.quizCorrect != null || action.quizTotal != null) {
      const qc = action.quizCorrect ?? 0
      const qt = action.quizTotal ?? 0
      assertValidCounterInput('quiz', qc, qt)
    }
  }
  if (action.type === 'reflection') {
    const text = action.text.trim()
    if (text.length < 8) {
      throw new Error('La reflexión debe tener al menos unas pocas palabras (evidencia de pensamiento).')
    }
  }
  if (action.type === 'application' && action.response.trim().length < 8) {
    throw new Error('La aplicación debe describir brevemente un caso propio (mínimo 8 caracteres).')
  }
  if (action.type === 'set_resume') {
    if (!Number.isInteger(action.stepOrder) || action.stepOrder < 1) {
      throw new Error('El punto de reanudación no pertenece a esta ruta')
    }
    const resumeStep = await prisma.learningPathStep.findFirst({
      where: { pathId, order: action.stepOrder },
      select: { id: true },
    })
    if (!resumeStep) throw new Error('El punto de reanudación no pertenece a esta ruta')
  }

  const enrollment = await getOrCreateEnrollment(pathId)

  let reinforcement: { recommend: boolean; message: string } | null = null
  let feedback: string | undefined

  switch (action.type) {
    case 'open_step': {
      // Page view / open: only resume cursor. Does NOT raise mastery or evidence.
      const step = await assertStepOnPath(pathId, action.stepId)
      await prisma.learningEnrollment.update({
        where: { id: enrollment.id },
        data: { resumeStepOrder: step.order, updatedAt: new Date() },
      })
      break
    }
    case 'lesson_complete': {
      await prisma.$transaction(async (tx) => {
        await upsertStepProgress(tx, enrollment.id, action.stepId, {
          lessonsDone: action.lessonsDone,
          lessonsTotal: action.lessonsTotal,
          status: 'lesson_done',
        })
        await tx.learningEvent.create({
          data: {
            pathId,
            kind: 'lesson_complete',
            payload: JSON.stringify(action),
          },
        })
      })
      break
    }
    case 'quiz_attempt': {
      feedback = buildQuizFeedback(action.correct, action.response, action.feedback)
      let errorStreak = 0
      await prisma.$transaction(async (tx) => {
        const prog = await tx.learningStepProgress.findUnique({
          where: {
            enrollmentId_stepId: { enrollmentId: enrollment.id, stepId: action.stepId },
          },
        })
        const quizCorrect =
          action.quizCorrect ?? (prog?.quizCorrect ?? 0) + (action.correct ? 1 : 0)
        const quizTotal = action.quizTotal ?? (prog?.quizTotal ?? 0) + 1
        assertValidCounterInput('quiz', quizCorrect, quizTotal)
        errorStreak = action.correct ? 0 : (prog?.errorStreak ?? 0) + 1

        await tx.learningAttempt.create({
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
        await upsertStepProgress(tx, enrollment.id, action.stepId, {
          quizCorrect,
          quizTotal,
          errorStreak,
          lastDifficulty: action.difficulty ?? prog?.lastDifficulty ?? undefined,
        })
        await tx.learningEvent.create({
          data: {
            pathId,
            kind: 'quiz_attempt',
            payload: JSON.stringify({ correct: action.correct, stepId: action.stepId, errorStreak }),
          },
        })
      })
      if (errorStreak >= 2) {
        reinforcement = {
          recommend: true,
          message:
            'Errores reiterados: baja la dificultad, repasa la fuente y genera una tarjeta de repaso antes de avanzar.',
        }
      }
      break
    }
    case 'exercise_attempt': {
      await prisma.$transaction(async (tx) => {
        await tx.learningAttempt.create({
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
        await upsertStepProgress(tx, enrollment.id, action.stepId, {
          status: 'in_progress',
          hasApplication: true,
        })
      })
      break
    }
    case 'application': {
      await prisma.$transaction(async (tx) => {
        await tx.learningAttempt.create({
          data: {
            enrollmentId: enrollment.id,
            stepId: action.stepId,
            kind: 'exercise',
            response: action.response,
            feedback: 'Aplicación registrada como evidencia (no cuenta como dominio completo sin quiz).',
          },
        })
        await upsertStepProgress(tx, enrollment.id, action.stepId, {
          status: 'in_progress',
          hasApplication: true,
        })
      })
      break
    }
    case 'reflection': {
      const text = action.text.trim()
      await prisma.$transaction(async (tx) => {
        await upsertStepProgress(tx, enrollment.id, action.stepId, {
          reflectionText: text.slice(0, 4000),
        })
        await tx.learningEvent.create({
          data: {
            pathId,
            kind: 'reflection',
            payload: JSON.stringify({ stepId: action.stepId, len: text.length }),
          },
        })
      })
      break
    }
    case 'set_difficulty': {
      await upsertStepProgress(prisma, enrollment.id, action.stepId, {
        lastDifficulty: action.difficulty,
      })
      break
    }
    case 'set_resume': {
      await prisma.$transaction(async (tx) => {
        await tx.learningEnrollment.update({
          where: { id: enrollment.id },
          data: {
            resumeStepOrder: action.stepOrder,
            lastUnitTab: action.tab ?? undefined,
            updatedAt: new Date(),
          },
        })
        await tx.learningEvent.create({
          data: {
            pathId,
            kind: 'resume',
            payload: JSON.stringify(action),
          },
        })
      })
      break
    }
  }

  const mastery = await refreshMastery(prisma, enrollment.id)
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
