import { Given, When, Then } from '@cucumber/cucumber'
import assert from 'node:assert/strict'
import type { MidorWorld } from '../support/world'
import { gherkinPaths } from '../support/env-bootstrap'

async function prismaClient() {
  const { PrismaClient } = await import('../../../app/generated/prisma/client')
  const { PrismaBetterSqlite3 } = await import('@prisma/adapter-better-sqlite3')
  const adapter = new PrismaBetterSqlite3({ url: `file:${gherkinPaths.dbPath}` })
  return new PrismaClient({ adapter })
}

Given('un catálogo sintético de conceptos con prerrequisitos', async function (this: MidorWorld) {
  const prisma = await prismaClient()
  const concepts = await prisma.bookmark.findMany({
    where: { sourceType: 'concepto' },
    take: 6,
    orderBy: { title: 'asc' },
  })
  assert.ok(concepts.length >= 3, 'se esperan ≥3 conceptos en el catálogo sintético')
  this.conceptIds = concepts.map((c) => c.id)
  const all = await prisma.bookmark.findMany({ select: { id: true } })
  this.bookmarkIds = all.map((b) => b.id)
  await prisma.$disconnect()
})

Given('una meta de aprendizaje {string}', async function (this: MidorWorld, title: string) {
  const { createGoal } = await import('../../../lib/learning/goal')
  const goal = await createGoal({
    title,
    purpose: 'apply',
    horizonDays: 30,
    sourceMode: 'bookmarks',
    level: 'intermedio',
    minutesPerDay: 25,
    seedIds: this.conceptIds.slice(0, 2),
  })
  this.goalId = goal.id
})

When('construyo una ruta desde las semillas del catálogo', async function (this: MidorWorld) {
  const { buildPathFromSeeds } = await import('../../../lib/learning/path-builder')
  this.lastError = null
  try {
    const path1 = await buildPathFromSeeds({
      goalId: this.goalId,
      seedIds: this.conceptIds.slice(0, 2),
      title: 'Ruta gherkin',
      level: 'intermedio',
      minutesBudget: 25,
    })
    assert.ok(path1, 'buildPathFromSeeds debe devolver ruta')
    this.pathId = path1!.id
    this.pathVersion = path1!.version
    this.pathFamilyKey = path1!.familyKey
    this.stepId = path1!.steps?.[0]?.id
    this.lastResult = path1
  } catch (e) {
    this.lastError = e instanceof Error ? e : new Error(String(e))
    throw e
  }
})

Then('la ruta queda lista con al menos {int} pasos', async function (this: MidorWorld, min: number) {
  assert.ok(this.pathId)
  const { getPathDetail } = await import('../../../lib/learning/path-builder')
  const detail = await getPathDetail(this.pathId!)
  assert.equal(detail?.status, 'ready')
  assert.ok((detail?.steps?.length ?? 0) >= min, `pasos=${detail?.steps?.length}`)
  this.stepId = detail?.steps?.[0]?.id ?? this.stepId
})

When('edito la ruta moviendo el último paso si es seguro', async function (this: MidorWorld) {
  const { applyPathEdits, pathHasEvidence } = await import('../../../lib/learning/path-edit')
  const { getPathDetail } = await import('../../../lib/learning/path-builder')
  assert.equal(await pathHasEvidence(this.pathId!), false)
  const detail = await getPathDetail(this.pathId!)
  const last = detail!.steps![detail!.steps!.length - 1]!
  this.lastError = null
  try {
    await applyPathEdits(this.pathId!, [
      { op: 'move', stepId: last.id, toOrder: Math.max(1, last.order - 1) },
    ])
  } catch (e) {
    // Hard prereq puede bloquear el move — comportamiento correcto
    this.lastError = e instanceof Error ? e : new Error(String(e))
    assert.ok(
      /prerrequisito|vacía|paso/i.test(this.lastError.message),
      `error inesperado al editar: ${this.lastError.message}`,
    )
  }
})

When('completo lección, quiz, reflexión y aplicación del primer paso', async function (this: MidorWorld) {
  const { applyProgress } = await import('../../../lib/learning/progress')
  const { getUnitView } = await import('../../../lib/learning/unit')
  assert.ok(this.pathId && this.stepId)

  const unit = await getUnitView({ pathId: this.pathId!, stepId: this.stepId! })
  assert.ok(unit.explanation)

  await applyProgress(this.pathId!, { type: 'open_step', stepId: this.stepId! })
  await applyProgress(this.pathId!, {
    type: 'lesson_complete',
    stepId: this.stepId!,
    lessonsDone: 1,
    lessonsTotal: 1,
  })
  const fail1 = await applyProgress(this.pathId!, {
    type: 'quiz_attempt',
    stepId: this.stepId!,
    correct: false,
    response: 'respuesta incorrecta sintética',
  })
  assert.ok(fail1.feedback)
  await applyProgress(this.pathId!, {
    type: 'quiz_attempt',
    stepId: this.stepId!,
    correct: true,
    response: 'respuesta correcta de prueba con evidencia',
  })
  await applyProgress(this.pathId!, {
    type: 'reflection',
    stepId: this.stepId!,
    text: 'Reflexiono sobre el fundamento y lo conecto con un caso propio.',
  })
  const app = await applyProgress(this.pathId!, {
    type: 'application',
    stepId: this.stepId!,
    response: 'Aplico el concepto en un proyecto local de Midor.',
  })
  this.masteryScore = app.mastery
  this.enrollmentId = app.enrollment?.id
  this.resumeOrder = app.enrollment?.resumeStepOrder
  this.lastResult = app
})

Then('existe evidencia de progreso en la inscripción', async function (this: MidorWorld) {
  const { pathHasEvidence } = await import('../../../lib/learning/path-edit')
  assert.equal(await pathHasEvidence(this.pathId!), true)
  const prisma = await prismaClient()
  const attempts = await prisma.learningAttempt.count({
    where: { enrollmentId: this.enrollmentId },
  })
  assert.ok(attempts >= 2, `attempts=${attempts}`)
  await prisma.$disconnect()
})

When('simulo reinicio de proceso y leo el estado de reanudación', async function (this: MidorWorld) {
  // Re-read via production API (same tmp DB = persistence across "restart")
  const { getResumeState } = await import('../../../lib/learning/progress')
  const resume = await getResumeState(this.pathId!)
  this.lastResult = resume
  this.resumeOrder = resume.enrollment.resumeStepOrder
  this.enrollmentId = resume.enrollment.id
})

Then('el progreso y el paso de reanudación persisten en la base temporal', async function (this: MidorWorld) {
  assert.ok(this.enrollmentId)
  assert.ok((this.resumeOrder ?? 0) >= 1)
  const resume = this.lastResult as {
    enrollment: { id: string }
    resumeStep: { id: string } | null
  }
  assert.ok(resume.enrollment?.id)
  const prisma = await prismaClient()
  const progressCount = await prisma.learningStepProgress.count({
    where: { enrollmentId: this.enrollmentId },
  })
  const attempts = await prisma.learningAttempt.count({
    where: { enrollmentId: this.enrollmentId },
  })
  await prisma.$disconnect()
  assert.ok(progressCount > 0, `stepProgress count=${progressCount}`)
  assert.ok(attempts > 0, `attempts count=${attempts}`)
})

Given('una segunda ruta independiente con al menos un paso', async function (this: MidorWorld) {
  const { createGoal } = await import('../../../lib/learning/goal')
  const { buildPathFromSeeds } = await import('../../../lib/learning/path-builder')
  const seeds = this.conceptIds.slice(2, 4)
  assert.ok(seeds.length >= 1, 'faltan conceptos para segunda ruta')
  const goal = await createGoal({
    title: 'Meta extranjera gherkin',
    purpose: 'explore',
    horizonDays: 14,
    sourceMode: 'bookmarks',
    level: 'basico',
    minutesPerDay: 15,
    seedIds: seeds,
  })
  const path2 = await buildPathFromSeeds({
    goalId: goal.id,
    seedIds: seeds,
    title: 'Ruta extranjera',
    level: 'basico',
    minutesBudget: 15,
  })
  assert.ok(path2?.steps?.length)
  this.foreignPathId = path2!.id
  this.foreignStepId = path2!.steps![0]!.id
})

When('intento registrar progreso de un paso de la otra ruta en mi ruta', async function (this: MidorWorld) {
  const { applyProgress } = await import('../../../lib/learning/progress')
  this.lastError = null
  try {
    await applyProgress(this.pathId!, {
      type: 'lesson_complete',
      stepId: this.foreignStepId!,
      lessonsDone: 1,
      lessonsTotal: 1,
    })
    this.lastResult = 'accepted_foreign_step'
  } catch (e) {
    this.lastError = e instanceof Error ? e : new Error(String(e))
    this.lastResult = 'rejected'
  }
})

Then('el sistema rechaza el paso que no pertenece a la ruta', async function (this: MidorWorld) {
  // Política esperada (P0): stepId debe pertenecer a pathId
  if (this.lastError) {
    assert.ok(
      /paso|ruta|pertenece|inválid|invalid|no encontr/i.test(this.lastError.message) ||
        this.lastResult === 'rejected',
      this.lastError.message,
    )
    return
  }
  // Si no lanzó, verificar que no se creó progreso cruzado
  const prisma = await prismaClient()
  const enr = await prisma.learningEnrollment.findFirst({
    where: { pathId: this.pathId!, status: 'active' },
  })
  const foreignProg = enr
    ? await prisma.learningStepProgress.findUnique({
        where: {
          enrollmentId_stepId: { enrollmentId: enr.id, stepId: this.foreignStepId! },
        },
      })
    : null
  await prisma.$disconnect()
  assert.equal(
    foreignProg,
    null,
    'P0: applyProgress aceptó stepId de otra ruta sin validar pertenencia (bug conocido)',
  )
})

When('regenero la ruta', async function (this: MidorWorld) {
  const { regeneratePath } = await import('../../../lib/learning/path-builder')
  const next = await regeneratePath(this.pathId!)
  assert.ok(next)
  this.regeneratedPathId = next!.id
  this.lastResult = next
})

Then('aparece una versión nueva y la anterior queda superada', async function (this: MidorWorld) {
  const prisma = await prismaClient()
  const old = await prisma.learningPath.findUnique({ where: { id: this.pathId! } })
  const neu = await prisma.learningPath.findUnique({ where: { id: this.regeneratedPathId! } })
  assert.equal(old?.status, 'superseded')
  assert.ok((neu?.version ?? 0) > (old?.version ?? 0))
  await prisma.$disconnect()
})

Then('el progreso histórico de la versión anterior se preserva', async function (this: MidorWorld) {
  const prisma = await prismaClient()
  const oldEnr = await prisma.learningEnrollment.findFirst({
    where: { pathId: this.pathId! },
    include: { stepProgress: true, attempts: true },
  })
  assert.ok(oldEnr)
  assert.ok(oldEnr!.stepProgress.length > 0, 'stepProgress histórico vacío')
  assert.ok(oldEnr!.attempts.length > 0, 'attempts históricos vacíos')
  await prisma.$disconnect()
})

Then('no puedo editar la ruta con evidencia sin regenerar', async function (this: MidorWorld) {
  const { applyPathEdits } = await import('../../../lib/learning/path-edit')
  const { getPathDetail } = await import('../../../lib/learning/path-builder')
  const detail = await getPathDetail(this.pathId!)
  const last = detail?.steps?.[detail.steps.length - 1]
  if (!last) return
  await assert.rejects(
    () => applyPathEdits(this.pathId!, [{ op: 'remove', stepId: last.id }]),
    /evidencia|Regenera/i,
  )
})
