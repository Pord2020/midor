/**
 * path-edit — no editar con evidencia; prereq rejected no fuerza orden;
 * regeneración requerida tras evidencia.
 */
import { describe, it, before, after, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'midor-pathedit-'))
const dbPath = path.join(tmpRoot, 'test.db')
const vaultPath = path.join(tmpRoot, 'vault')
fs.mkdirSync(path.join(vaultPath, 'wiki'), { recursive: true })

process.env.DATABASE_URL = `file:${dbPath}`
process.env.MIDOR_VAULT_PATH = vaultPath
process.env.MIDOR_APP_DATA = path.join(tmpRoot, 'appdata')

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
let applyPathEdits: typeof import('./path-edit').applyPathEdits
let pathHasEvidence: typeof import('./path-edit').pathHasEvidence
let validateStepPrereqOrder: typeof import('./path-edit').validateStepPrereqOrder

async function seedEditablePath() {
  const family = `edit_${Math.random().toString(36).slice(2, 8)}`
  const nodes = []
  for (let i = 0; i < 3; i++) {
    nodes.push(
      await prisma.bookmark.create({
        data: {
          sourceId: `wiki/${family}-${i}.md`,
          sourceType: 'concepto',
          title: `Edit ${i}`,
          text: `n${i}`,
          area: 'ia',
          source: 'vault',
          vaultPath: `wiki/${family}-${i}.md`,
          status: 'procesado',
        },
      }),
    )
  }
  const lp = await prisma.learningPath.create({
    data: {
      title: 'Editable',
      status: 'ready',
      version: 1,
      familyKey: family,
    },
  })
  const steps = []
  for (let i = 0; i < 3; i++) {
    steps.push(
      await prisma.learningPathStep.create({
        data: {
          pathId: lp.id,
          order: i + 1,
          phase: 'intermediate',
          title: nodes[i]!.title!,
          bookmarkId: nodes[i]!.id,
        },
      }),
    )
  }
  return { lp, steps, nodes }
}

describe('path-edit invariants', () => {
  before(async () => {
    prisma = (await import('@/lib/db')).default as PrismaLike
    const mod = await import('./path-edit')
    applyPathEdits = mod.applyPathEdits
    pathHasEvidence = mod.pathHasEvidence
    validateStepPrereqOrder = mod.validateStepPrereqOrder
  })

  after(() => {
    try {
      fs.rmSync(tmpRoot, { recursive: true, force: true })
    } catch {
      /* */
    }
  })

  beforeEach(async () => {
    await prisma.learningAttempt.deleteMany()
    await prisma.learningStepProgress.deleteMany()
    await prisma.learningEnrollment.deleteMany()
    await prisma.learningEvent.deleteMany()
    await prisma.learningPathStep.deleteMany()
    await prisma.learningPath.deleteMany()
    await prisma.prerequisiteEdge.deleteMany()
    await prisma.bookmark.deleteMany()
  })

  it('pathHasEvidence false sin enrollment; true con attempt', async () => {
    const { lp, steps } = await seedEditablePath()
    assert.equal(await pathHasEvidence(lp.id), false)
    const enr = await prisma.learningEnrollment.create({
      data: { pathId: lp.id, status: 'active' },
    })
    await prisma.learningAttempt.create({
      data: {
        enrollmentId: enr.id,
        stepId: steps[0]!.id,
        kind: 'quiz',
        correct: true,
      },
    })
    assert.equal(await pathHasEvidence(lp.id), true)
    await prisma.learningEnrollment.update({
      where: { id: enr.id },
      data: { status: 'completed', completedAt: new Date() },
    })
    assert.equal(await pathHasEvidence(lp.id), true, 'la evidencia completada sigue bloqueando edición')
  })

  it('con evidencia, applyPathEdits rechaza (hay que regenerar)', async () => {
    const { lp, steps } = await seedEditablePath()
    const enr = await prisma.learningEnrollment.create({
      data: { pathId: lp.id, status: 'active' },
    })
    await prisma.learningStepProgress.create({
      data: {
        enrollmentId: enr.id,
        stepId: steps[0]!.id,
        lessonsDone: 1,
        lessonsTotal: 1,
        evidenceScore: 0.35,
        status: 'lesson_done',
      },
    })
    await assert.rejects(
      () => applyPathEdits(lp.id, [{ op: 'move', stepId: steps[0]!.id, toOrder: 3 }]),
      /evidencia|regenera/i,
    )
  })

  it('validateStepPrereqOrder ignora rejected y pending_review', async () => {
    const a = await prisma.bookmark.create({
      data: {
        sourceId: 'wiki/va.md',
        sourceType: 'concepto',
        title: 'A',
        text: 'a',
        area: 'ia',
        source: 'vault',
        vaultPath: 'wiki/va.md',
        status: 'procesado',
      },
    })
    const b = await prisma.bookmark.create({
      data: {
        sourceId: 'wiki/vb.md',
        sourceType: 'concepto',
        title: 'B',
        text: 'b',
        area: 'ia',
        source: 'vault',
        vaultPath: 'wiki/vb.md',
        status: 'procesado',
      },
    })
    // B before A in steps, but edge A requires B rejected → OK
    await prisma.prerequisiteEdge.create({
      data: {
        topicId: a.id,
        prerequisiteId: b.id,
        strength: 'hard',
        status: 'rejected',
        source: 'manual',
        reason: 'no',
      },
    })
    const okRejected = await validateStepPrereqOrder([
      { order: 1, bookmarkId: a.id },
      { order: 2, bookmarkId: b.id },
    ])
    assert.equal(okRejected.ok, true)

    await prisma.prerequisiteEdge.deleteMany()
    await prisma.prerequisiteEdge.create({
      data: {
        topicId: a.id,
        prerequisiteId: b.id,
        strength: 'hard',
        status: 'pending_review',
        source: 'ai',
        reason: 'ia',
      },
    })
    const okPending = await validateStepPrereqOrder([
      { order: 1, bookmarkId: a.id },
      { order: 2, bookmarkId: b.id },
    ])
    assert.equal(okPending.ok, true, 'pending_review no debe forzar orden')

    await prisma.prerequisiteEdge.deleteMany()
    await prisma.prerequisiteEdge.create({
      data: {
        topicId: a.id,
        prerequisiteId: b.id,
        strength: 'hard',
        status: 'accepted',
        source: 'manual',
        reason: 'sí',
      },
    })
    const bad = await validateStepPrereqOrder([
      { order: 1, bookmarkId: a.id },
      { order: 2, bookmarkId: b.id },
    ])
    assert.equal(bad.ok, false)
  })

  it('move sin evidencia reordena', async () => {
    const { lp, steps } = await seedEditablePath()
    const result = await applyPathEdits(lp.id, [
      { op: 'move', stepId: steps[2]!.id, toOrder: 1 },
    ])
    assert.ok(result)
    const ordered = await prisma.learningPathStep.findMany({
      where: { pathId: lp.id },
      orderBy: { order: 'asc' },
    })
    assert.equal(ordered[0]!.id, steps[2]!.id)
  })

  it('rechaza versiones no editables, ediciones vacías y referencias inexistentes', async () => {
    await assert.rejects(
      () => applyPathEdits('missing-path', [{ op: 'remove', stepId: 'missing-step' }]),
      /Ruta no encontrada/,
    )

    for (const status of ['superseded', 'generating', 'error'] as const) {
      const { lp, steps } = await seedEditablePath()
      await prisma.learningPath.update({ where: { id: lp.id }, data: { status } })
      await assert.rejects(
        () => applyPathEdits(lp.id, [{ op: 'remove', stepId: steps[0]!.id }]),
        status === 'superseded'
          ? /obsoleta/i
          : status === 'generating'
            ? /generando/i
            : /estado error/i,
      )
    }

    const { lp, steps } = await seedEditablePath()
    await assert.rejects(() => applyPathEdits(lp.id, []), /Sin cambios/)
    await assert.rejects(
      () => applyPathEdits(lp.id, [{ op: 'move', stepId: 'missing-step', toOrder: 1 }]),
      /Paso no encontrado/,
    )
    await assert.rejects(
      () =>
        applyPathEdits(lp.id, [
          { op: 'replace', stepId: 'missing-step', bookmarkId: steps[0]!.bookmarkId! },
        ]),
      /Paso no encontrado/,
    )
    await assert.rejects(
      () =>
        applyPathEdits(lp.id, [
          { op: 'replace', stepId: steps[0]!.id, bookmarkId: 'missing-bookmark' },
        ]),
      /Nodo de reemplazo inexistente/,
    )
  })

  it('no permite quitar el único paso de una ruta', async () => {
    const { lp, steps } = await seedEditablePath()
    await prisma.learningPathStep.deleteMany({
      where: { pathId: lp.id, id: { not: steps[0]!.id } },
    })
    await assert.rejects(
      () => applyPathEdits(lp.id, [{ op: 'remove', stepId: steps[0]!.id }]),
      /no puede quedar vacía/i,
    )
  })

  it('remove + replace con enrollment activo sincroniza progress', async () => {
    const { lp, steps } = await seedEditablePath()
    // ensure active enrollment
    await prisma.learningEnrollment.create({
      data: {
        pathId: lp.id,
        status: 'active',
        resumeStepOrder: 1,
        masteryScore: 0,
      },
    })
    const extra = await prisma.bookmark.create({
      data: {
        sourceId: 'wiki/replace-target.md',
        sourceType: 'concepto',
        title: 'Replace target',
        text: 'nuevo',
        area: 'ia',
        source: 'vault',
        vaultPath: 'wiki/replace-target.md',
        status: 'procesado',
      },
    })
    const result = await applyPathEdits(lp.id, [
      { op: 'remove', stepId: steps[2]!.id },
      {
        op: 'replace',
        stepId: steps[0]!.id,
        bookmarkId: extra.id,
        title: 'Replaced title',
        reason: 'manual',
      },
    ])
    assert.ok(result)
    const remaining = await prisma.learningPathStep.findMany({ where: { pathId: lp.id } })
    assert.equal(remaining.some((s) => s.id === steps[2]!.id), false)
    const replaced = remaining.find((s) => s.id === steps[0]!.id)
    assert.equal(replaced?.bookmarkId, extra.id)
    assert.equal(replaced?.title, 'Replaced title')
  })

  it('pathHasEvidence true con attempts o progress', async () => {
    const { pathHasEvidence } = await import('./path-edit')
    const { lp, steps } = await seedEditablePath()
    assert.equal(await pathHasEvidence(lp.id), false)
    const enr = await prisma.learningEnrollment.create({
      data: { pathId: lp.id, status: 'active', resumeStepOrder: 1, masteryScore: 0 },
    })
    await prisma.learningStepProgress.create({
      data: {
        enrollmentId: enr.id,
        stepId: steps[0]!.id,
        lessonsDone: 1,
        lessonsTotal: 1,
        evidenceScore: 0.5,
      },
    })
    assert.equal(await pathHasEvidence(lp.id), true)
  })

  it('checkHardPrereqOrder y renumberSteps pure', async () => {
    const { checkHardPrereqOrder, renumberSteps, pathOrdersAreValid } = await import('./path-edit')
    assert.equal(pathOrdersAreValid([1, 2, 3]), true)
    assert.equal(pathOrdersAreValid([1, 3]), false)
    assert.equal(pathOrdersAreValid([]), false)
    const ren = renumberSteps([{ order: 5 }, { order: 9 }])
    assert.deepEqual(ren.map((s) => s.order), [1, 2])
    const ok = checkHardPrereqOrder(
      [
        { order: 1, bookmarkId: 'p' },
        { order: 2, bookmarkId: 't' },
      ],
      [{ topicId: 't', prerequisiteId: 'p' }],
    )
    assert.equal(ok.ok, true)
    const bad = checkHardPrereqOrder(
      [
        { order: 1, bookmarkId: 't' },
        { order: 2, bookmarkId: 'p' },
      ],
      [{ topicId: 't', prerequisiteId: 'p' }],
    )
    assert.equal(bad.ok, false)
  })
})
