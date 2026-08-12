/**
 * P0.1 — integridad de progreso (applyProgress / enrollment).
 * DB sintética temporal; no lee .env real ni vault real.
 */
import { describe, it, before, after, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'midor-progress-'))
const dbPath = path.join(tmpRoot, 'test.db')
const vaultPath = path.join(tmpRoot, 'vault')
fs.mkdirSync(path.join(vaultPath, 'wiki'), { recursive: true })

process.env.DATABASE_URL = `file:${dbPath}`
process.env.MIDOR_VAULT_PATH = vaultPath
process.env.MIDOR_APP_DATA = path.join(tmpRoot, 'appdata')
delete process.env.MIDOR_STRICT_VAULT

const repoRoot = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..')
{
  const Database = require('better-sqlite3') as typeof import('better-sqlite3')
  const sql = fs.readFileSync(path.join(repoRoot, 'prisma/schema.full.sql'), 'utf8')
  const raw = new Database(dbPath)
  raw.exec(sql)
  raw.close()
}

type PrismaLike = import('@/app/generated/prisma/client').PrismaClient
let prisma: PrismaLike
let applyProgress: typeof import('./progress').applyProgress
let getOrCreateEnrollment: typeof import('./progress').getOrCreateEnrollment

async function seedBookmark(suffix: string) {
  return prisma.bookmark.create({
    data: {
      sourceId: `wiki/test-${suffix}.md`,
      sourceType: 'concepto',
      title: `Concepto ${suffix}`,
      text: `Texto de prueba ${suffix}`,
      content: `Contenido ${suffix}`,
      area: 'ia',
      source: 'vault',
      vaultPath: `wiki/test-${suffix}.md`,
      status: 'procesado',
    },
  })
}

async function seedReadyPath(opts?: { status?: string; familyKey?: string; version?: number }) {
  const b1 = await seedBookmark(`a-${Math.random().toString(36).slice(2, 8)}`)
  const b2 = await seedBookmark(`b-${Math.random().toString(36).slice(2, 8)}`)
  const pathRow = await prisma.learningPath.create({
    data: {
      title: 'Ruta test',
      summary: 's',
      level: 'intermedio',
      status: opts?.status ?? 'ready',
      version: opts?.version ?? 1,
      familyKey: opts?.familyKey ?? `fam_${Math.random().toString(36).slice(2, 10)}`,
      minutesBudget: 25,
    },
  })
  const s1 = await prisma.learningPathStep.create({
    data: {
      pathId: pathRow.id,
      order: 1,
      phase: 'foundation',
      title: b1.title!,
      bookmarkId: b1.id,
      estimatedMin: 15,
    },
  })
  const s2 = await prisma.learningPathStep.create({
    data: {
      pathId: pathRow.id,
      order: 2,
      phase: 'application',
      title: b2.title!,
      bookmarkId: b2.id,
      estimatedMin: 15,
    },
  })
  return { path: pathRow, steps: [s1, s2], bookmarks: [b1, b2] }
}

describe('progress P0.1 invariants', () => {
  before(async () => {
    const dbMod = await import('@/lib/db')
    prisma = dbMod.default as PrismaLike
    const prog = await import('./progress')
    applyProgress = prog.applyProgress
    getOrCreateEnrollment = prog.getOrCreateEnrollment
  })

  after(() => {
    try {
      fs.rmSync(tmpRoot, { recursive: true, force: true })
    } catch {
      /* */
    }
  })

  beforeEach(async () => {
    // Isolate tables that tests mutate (order respects FKs)
    await prisma.learningAttempt.deleteMany()
    await prisma.learningStepProgress.deleteMany()
    await prisma.learningEvent.deleteMany()
    await prisma.learningEnrollment.deleteMany()
    await prisma.learningPathStep.deleteMany()
    await prisma.learningPath.deleteMany()
    await prisma.learningGoal.deleteMany()
    await prisma.learningCard.deleteMany()
    await prisma.prerequisiteEdge.deleteMany()
    await prisma.bookmark.deleteMany()
  })

  it('applyProgress(pathA, stepDeB) rechaza: stepId debe pertenecer a pathId', async () => {
    const a = await seedReadyPath()
    const b = await seedReadyPath()
    await assert.rejects(
      () =>
        applyProgress(a.path.id, {
          type: 'lesson_complete',
          stepId: b.steps[0]!.id,
          lessonsDone: 1,
          lessonsTotal: 1,
        }),
      /paso|pertenece|ruta/i,
    )
    const attempts = await prisma.learningAttempt.count()
    const events = await prisma.learningEvent.count({ where: { kind: 'lesson_complete' } })
    const progress = await prisma.learningStepProgress.count({
      where: { stepId: b.steps[0]!.id },
    })
    assert.equal(attempts, 0, 'rechazo no crea attempts')
    assert.equal(events, 0, 'rechazo no crea events')
    assert.equal(progress, 0, 'rechazo no crea progress del step ajeno')
  })

  it('quiz_attempt con step de otra ruta no deja attempts ni events parciales', async () => {
    const a = await seedReadyPath()
    const b = await seedReadyPath()
    await assert.rejects(
      () =>
        applyProgress(a.path.id, {
          type: 'quiz_attempt',
          stepId: b.steps[0]!.id,
          correct: true,
        }),
      /paso|pertenece|ruta/i,
    )
    assert.equal(await prisma.learningAttempt.count(), 0)
    assert.equal(await prisma.learningEvent.count({ where: { kind: 'quiz_attempt' } }), 0)
  })

  it('contadores no negativos y lessonsDone<=lessonsTotal, quizCorrect<=quizTotal', async () => {
    const { path: p, steps } = await seedReadyPath()
    await assert.rejects(
      () =>
        applyProgress(p.id, {
          type: 'lesson_complete',
          stepId: steps[0]!.id,
          lessonsDone: -1,
          lessonsTotal: 2,
        }),
      /negativ|inválid|invalid|lección|lesson/i,
    )
    await assert.rejects(
      () =>
        applyProgress(p.id, {
          type: 'lesson_complete',
          stepId: steps[0]!.id,
          lessonsDone: 5,
          lessonsTotal: 2,
        }),
      /lección|lesson|total|exced/i,
    )

    // quiz counters out of range via explicit fields
    await assert.rejects(
      () =>
        applyProgress(p.id, {
          type: 'quiz_attempt',
          stepId: steps[0]!.id,
          correct: true,
          quizCorrect: -1,
          quizTotal: 1,
        }),
      /negativ|inválid|invalid|quiz/i,
    )
    await assert.rejects(
      () =>
        applyProgress(p.id, {
          type: 'quiz_attempt',
          stepId: steps[0]!.id,
          correct: true,
          quizCorrect: 3,
          quizTotal: 1,
        }),
      /quiz|total|exced/i,
    )

    assert.equal(await prisma.learningAttempt.count(), 0)
  })

  it('mastery y evidenceScore quedan en [0,1] tras progreso válido', async () => {
    const { path: p, steps } = await seedReadyPath()
    const res = await applyProgress(p.id, {
      type: 'lesson_complete',
      stepId: steps[0]!.id,
      lessonsDone: 1,
      lessonsTotal: 1,
    })
    assert.ok(res.mastery! >= 0 && res.mastery! <= 1)
    for (const sp of res.enrollment!.stepProgress) {
      assert.ok(sp.evidenceScore >= 0 && sp.evidenceScore <= 1)
      assert.ok(sp.lessonsDone >= 0)
      assert.ok(sp.lessonsDone <= sp.lessonsTotal || sp.lessonsTotal === 0)
      assert.ok(sp.quizCorrect >= 0)
      assert.ok(sp.quizCorrect <= sp.quizTotal || sp.quizTotal === 0)
    }
  })

  it('ruta inexistente no crea enrollment', async () => {
    await assert.rejects(
      () => getOrCreateEnrollment('path_does_not_exist_xyz'),
      /no encontrada|no existe|not found/i,
    )
    assert.equal(await prisma.learningEnrollment.count(), 0)
  })

  it('ruta superseded no crea enrollment', async () => {
    const { path: p } = await seedReadyPath({ status: 'superseded' })
    await assert.rejects(() => getOrCreateEnrollment(p.id), /obsolet|superseded|versión/i)
    assert.equal(await prisma.learningEnrollment.count(), 0)

    await assert.rejects(
      () =>
        applyProgress(p.id, {
          type: 'set_resume',
          stepOrder: 1,
        }),
      /obsolet|superseded|versión/i,
    )
    assert.equal(await prisma.learningEnrollment.count(), 0)
  })

  it('completar y reabrir no crea segundo enrollment', async () => {
    const { path: p, steps } = await seedReadyPath()
    // Complete with real evidence: lesson + retrieval + application + reflection.
    for (const step of steps) {
      await applyProgress(p.id, {
        type: 'lesson_complete',
        stepId: step.id,
        lessonsDone: 1,
        lessonsTotal: 1,
      })
      await applyProgress(p.id, { type: 'quiz_attempt', stepId: step.id, correct: true })
      await applyProgress(p.id, {
        type: 'application',
        stepId: step.id,
        response: 'Apliqué este concepto en un caso propio verificable.',
      })
      await applyProgress(p.id, {
        type: 'reflection',
        stepId: step.id,
        text: 'Expliqué qué aprendí y qué debo reforzar mañana.',
      })
    }

    const afterComplete = await prisma.learningEnrollment.findMany({ where: { pathId: p.id } })
    assert.equal(afterComplete.length, 1)
    assert.equal(afterComplete[0]!.status, 'completed')
    const id = afterComplete[0]!.id

    // Read/resume does not silently undo completion.
    const observed = await getOrCreateEnrollment(p.id)
    assert.equal(observed.id, id, 'debe reutilizar el mismo enrollment')
    assert.equal(observed.status, 'completed')

    // A new explicit progress action keeps the same completed enrollment while evidence remains complete.
    const reopened = await applyProgress(p.id, { type: 'set_resume', stepOrder: 1 })
    assert.equal(reopened.enrollment?.id, id)
    assert.equal(reopened.enrollment?.status, 'completed')

    const again = await prisma.learningEnrollment.findMany({ where: { pathId: p.id } })
    assert.equal(again.length, 1, 'no debe haber segundo enrollment')
  })

  it('creación concurrente conserva un solo enrollment por ruta', async () => {
    const { path: p } = await seedReadyPath()
    const rows = await Promise.all(Array.from({ length: 12 }, () => getOrCreateEnrollment(p.id)))
    assert.equal(new Set(rows.map((row) => row.id)).size, 1)
    assert.equal(await prisma.learningEnrollment.count({ where: { pathId: p.id } }), 1)
  })

  it('open_step / ver página NO aumenta mastery ni evidenceScore', async () => {
    const { path: p, steps } = await seedReadyPath()
    const before = await applyProgress(p.id, { type: 'set_resume', stepOrder: 1 })
    const masteryBefore = before.mastery ?? 0
    const scoresBefore = Object.fromEntries(
      (before.enrollment?.stepProgress ?? []).map((s) => [s.stepId, s.evidenceScore]),
    )

    const after = await applyProgress(p.id, { type: 'open_step', stepId: steps[0]!.id })
    assert.equal(after.mastery ?? 0, masteryBefore)
    for (const sp of after.enrollment?.stepProgress ?? []) {
      const prev = scoresBefore[sp.stepId] ?? 0
      assert.equal(sp.evidenceScore, prev, `evidenceScore de ${sp.stepId} no debe subir con open_step`)
    }
  })

  it('error de quiz NO aumenta mastery', async () => {
    const { path: p, steps } = await seedReadyPath()
    // baseline with some lesson progress so mastery is non-trivial
    const base = await applyProgress(p.id, {
      type: 'lesson_complete',
      stepId: steps[0]!.id,
      lessonsDone: 1,
      lessonsTotal: 1,
    })
    const masteryBefore = base.mastery ?? 0

    const afterFail = await applyProgress(p.id, {
      type: 'quiz_attempt',
      stepId: steps[0]!.id,
      correct: false,
      response: 'respuesta incorrecta',
    })
    assert.ok(
      (afterFail.mastery ?? 0) <= masteryBefore + 1e-9,
      `mastery subió con quiz fallido: ${masteryBefore} → ${afterFail.mastery}`,
    )
  })

  it('quiz correcto puede aumentar mastery (control positivo)', async () => {
    const { path: p, steps } = await seedReadyPath()
    const base = await applyProgress(p.id, {
      type: 'lesson_complete',
      stepId: steps[0]!.id,
      lessonsDone: 1,
      lessonsTotal: 1,
    })
    const afterOk = await applyProgress(p.id, {
      type: 'quiz_attempt',
      stepId: steps[0]!.id,
      correct: true,
      response: 'ok',
    })
    assert.ok((afterOk.mastery ?? 0) >= (base.mastery ?? 0))
  })

  it('exercise_attempt, application, reflection, set_difficulty y getResumeState', async () => {
    const { path: p, steps } = await seedReadyPath()
    const stepId = steps[0]!.id

    const ex = await applyProgress(p.id, {
      type: 'exercise_attempt',
      stepId,
      correct: false,
      response: 'intento',
      targetId: 'ex1',
    })
    assert.ok(ex.enrollment)

    const app = await applyProgress(p.id, {
      type: 'application',
      stepId,
      response: 'apliqué el concepto en un proyecto real',
    })
    assert.ok(app.enrollment)

    const ref = await applyProgress(p.id, {
      type: 'reflection',
      stepId,
      text: 'Reflexión breve sobre lo aprendido',
    })
    assert.ok(ref.enrollment)

    const diff = await applyProgress(p.id, {
      type: 'set_difficulty',
      stepId,
      difficulty: 'hard',
    })
    assert.ok(diff.enrollment)

    const resume = await applyProgress(p.id, {
      type: 'set_resume',
      stepOrder: 2,
      tab: 'quiz',
    })
    assert.equal(resume.enrollment?.resumeStepOrder, 2)

    const { getResumeState } = await import('./progress')
    const state = await getResumeState(p.id)
    assert.equal(state.enrollment.resumeStepOrder, 2)
    assert.ok(state.resumeStep)
    assert.equal(state.lastUnitTab, 'quiz')
  })

  it('rechaza resume fuera de la ruta y conserva evidencia de aplicación', async () => {
    const { path: p, steps } = await seedReadyPath()
    const stepId = steps[0]!.id

    await assert.rejects(
      () => applyProgress(p.id, { type: 'set_resume', stepOrder: 999 }),
      /reanudación|pertenece|ruta/i,
    )
    assert.equal(await prisma.learningEnrollment.count({ where: { pathId: p.id } }), 0)

    const applied = await applyProgress(p.id, {
      type: 'application',
      stepId,
      response: 'Caso propio con evidencia suficiente',
    })
    const applicationScore = applied.enrollment!.stepProgress.find((row) => row.stepId === stepId)!.evidenceScore
    assert.equal(applicationScore, 0.1)

    const reflected = await applyProgress(p.id, {
      type: 'reflection',
      stepId,
      text: 'Reflexión posterior que no debe borrar la aplicación.',
    })
    const afterReflection = reflected.enrollment!.stepProgress.find((row) => row.stepId === stepId)!
    assert.equal(afterReflection.hasApplication, true)
    assert.equal(afterReflection.evidenceScore, 0.25)
  })

  it('quiz error streak >= 2 recomienda reinforcement', async () => {
    const { path: p, steps } = await seedReadyPath()
    const stepId = steps[0]!.id
    await applyProgress(p.id, { type: 'quiz_attempt', stepId, correct: false })
    const second = await applyProgress(p.id, {
      type: 'quiz_attempt',
      stepId,
      correct: false,
      difficulty: 'easy',
    })
    assert.ok(second.reinforcement?.recommend)
    assert.match(second.reinforcement!.message, /Errores reiterados|repasa/i)
  })
})
