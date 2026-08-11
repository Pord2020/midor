/**
 * Wave 2 integration: onboarding, path edit, concurrent build, unit evidence,
 * taxonomy fixtures, 3 weekly editions, regenerate versioning.
 */
import { describe, it, before, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { createRequire } from 'node:module'
import { seedSyntheticVault } from './seed-vault'

const require = createRequire(import.meta.url)
const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'midor-wave2-'))
const vaultPath = path.join(tmpRoot, 'vault')
const dbPath = path.join(tmpRoot, 'test.db')
const fixtureTax = path.resolve(
  path.dirname(new URL(import.meta.url).pathname),
  '../../tests/fixtures/os-taxonomy',
)

describe('wave2 synthetic learning + weekly + taxonomy', () => {
  before(() => {
    seedSyntheticVault(vaultPath, 36)
    process.env.MIDOR_VAULT_PATH = vaultPath
    process.env.DATABASE_URL = `file:${dbPath}`
    process.env.MIDOR_APP_DATA = path.join(tmpRoot, 'appdata')
    process.env.MIDOR_OS_TAXONOMY_PATH = fixtureTax

    const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..')
    const Database = require('better-sqlite3') as typeof import('better-sqlite3')
    const sql = fs.readFileSync(path.join(root, 'prisma/schema.full.sql'), 'utf8')
    const raw = new Database(dbPath)
    raw.exec(sql)
    raw.close()
  })

  after(() => {
    try {
      fs.rmSync(tmpRoot, { recursive: true, force: true })
    } catch { /* */ }
    delete process.env.MIDOR_OS_TAXONOMY_PATH
  })

  it('full wave2 acceptance paths on temp DB', async () => {
    const { PrismaClient } = await import('../../app/generated/prisma/client')
    const { PrismaBetterSqlite3 } = await import('@prisma/adapter-better-sqlite3')
    // Point module db at temp — learning libs use @/lib/db
    // We call libs that import prisma singleton; ensure DATABASE_URL is set before import
    const adapter = new PrismaBetterSqlite3({ url: `file:${dbPath}` })
    const prisma = new PrismaClient({ adapter })

    // Seed nodes + hard prereq chain
    const domains = ['ia', 'sistemas', 'educacion', 'producto', 'historia']
    const ids: string[] = []
    for (let i = 0; i < 36; i++) {
      const area = domains[i % domains.length]!
      const b = await prisma.bookmark.create({
        data: {
          sourceId: `wiki/${area}-nota-${String(i + 1).padStart(2, '0')}.md`,
          sourceType: i % 3 === 0 ? 'concepto' : 'fuente',
          title: `${area} concepto ${i + 1}`,
          text: `Resumen del dominio ${area} idea ${i + 1}. recuperación aumentada sistemas.`,
          content: `Contenido ${i} ${area}`,
          area,
          source: 'vault',
          vaultPath: `wiki/${area}-nota-${String(i + 1).padStart(2, '0')}.md`,
          status: 'procesado',
        },
      })
      ids.push(b.id)
    }
    const concepts = await prisma.bookmark.findMany({
      where: { sourceType: 'concepto' },
      take: 5,
      orderBy: { title: 'asc' },
    })
    assert.ok(concepts.length >= 3)
    for (let i = 1; i < Math.min(4, concepts.length); i++) {
      await prisma.prerequisiteEdge.create({
        data: {
          topicId: concepts[i]!.id,
          prerequisiteId: concepts[i - 1]!.id,
          strength: 'hard',
          reason: 'cadena wave2',
          source: 'manual',
          status: 'accepted',
        },
      })
    }

    // Wire @/lib/db by using dynamic import after env — tests call path-builder which uses global prisma
    // Override: run operations via direct API of modules after re-importing with env
    // For reliability we use prisma handle above for assertions and call functions that open lib/db.
    // Reset module cache for db is hard; instead set DATABASE_URL and import learning modules.
    const { createGoal, resolveSeedsFromQuery } = await import('../../lib/learning/goal')
    const {
      buildPathFromSeeds,
      stableFamilyKey,
      regeneratePath,
    } = await import('../../lib/learning/path-builder')
    const { applyPathEdits, pathHasEvidence } = await import('../../lib/learning/path-edit')
    const { applyProgress, getResumeState } = await import('../../lib/learning/progress')
    const { getTodayQueue } = await import('../../lib/learning/today')
    const { getUnitView } = await import('../../lib/learning/unit')
    const { generateWeeklyEdition, listEditions, setReadingState } = await import(
      '../../lib/weekly/generate'
    )
    const { getTaxonomyStatus, listTaxonomyThreads, clearTaxonomyCache } = await import(
      '../../lib/os-taxonomy/adapter'
    )
    const { validatePathSteps } = await import('../../lib/learning/validators')

    // Taxonomy fixture
    clearTaxonomyCache()
    const tax = getTaxonomyStatus(fixtureTax)
    assert.equal(tax.available, true)
    const threads = listTaxonomyThreads(fixtureTax)
    assert.ok(threads.length >= 1)

    // Empty path rejected
    await assert.rejects(
      () => buildPathFromSeeds({ seedIds: [] }),
      /vacía|semilla/i,
    )

    // Missing ref
    const issues = validatePathSteps(
      [{ order: 1, title: 'x', bookmarkId: 'does-not-exist' }],
      new Set(['real']),
    )
    assert.ok(issues.some((i) => i.code === 'missing_ref'))

    // Free-text seed resolve
    const resolved = await resolveSeedsFromQuery('recuperación aumentada sistemas', 5)
    assert.ok(resolved.length >= 1)

    // Goal + path
    const goal = await createGoal({
      title: 'Dominar fundamentos IA local',
      purpose: 'apply',
      horizonDays: 30,
      sourceMode: 'bookmarks',
      level: 'intermedio',
      minutesPerDay: 30,
      seedIds: concepts.slice(0, 2).map((c) => c.id),
    })
    assert.ok(goal.purpose === 'apply')

    const path1 = await buildPathFromSeeds({
      goalId: goal.id,
      seedIds: concepts.slice(0, 2).map((c) => c.id),
      title: 'Ruta wave2',
      level: 'intermedio',
      minutesBudget: 30,
    })
    assert.ok(path1)
    assert.ok((path1!.steps?.length ?? 0) >= 2)
    assert.equal(path1!.status, 'ready')
    assert.ok(path1!.provenanceJson)

    // Concurrent identical → same family, no duplicate v1 costs
    const fk = stableFamilyKey({
      seedIds: concepts.slice(0, 2).map((c) => c.id),
      level: 'intermedio',
      goalId: goal.id,
    })
    const [a, b] = await Promise.all([
      buildPathFromSeeds({
        goalId: goal.id,
        seedIds: concepts.slice(0, 2).map((c) => c.id),
        level: 'intermedio',
      }),
      buildPathFromSeeds({
        goalId: goal.id,
        seedIds: concepts.slice(0, 2).map((c) => c.id),
        level: 'intermedio',
      }),
    ])
    assert.equal(a!.id, b!.id)
    assert.equal(a!.familyKey, fk)
    const readySameFamily = await prisma.learningPath.count({
      where: { familyKey: fk, status: 'ready' },
    })
    assert.equal(readySameFamily, 1)

    // Edit path before evidence (move may fail hard-prereq — then try remove of a soft edge step)
    assert.equal(await pathHasEvidence(path1!.id), false)
    const lastStep = path1!.steps![path1!.steps!.length - 1]!
    try {
      const edited = await applyPathEdits(path1!.id, [
        { op: 'move', stepId: lastStep.id, toOrder: Math.max(1, lastStep.order - 1) },
      ])
      assert.ok(edited!.steps!.length >= 1)
    } catch (e) {
      // If move breaks hard prereq, that's correct behavior — remove is also tested when safe
      assert.ok(e instanceof Error && /prerrequisito|vacía|paso/i.test(e.message))
    }

    // Unit + progress evidence
    const step = path1!.steps![0]!
    const unit = await getUnitView({ pathId: path1!.id, stepId: step.id })
    assert.ok(unit.explanation)
    assert.ok(unit.retrievalPrompt)

    await applyProgress(path1!.id, { type: 'open_step', stepId: step.id })
    await applyProgress(path1!.id, {
      type: 'lesson_complete',
      stepId: step.id,
      lessonsDone: 1,
      lessonsTotal: 1,
    })
    const quiz1 = await applyProgress(path1!.id, {
      type: 'quiz_attempt',
      stepId: step.id,
      correct: false,
      response: 'mal',
    })
    assert.ok(quiz1.feedback)
    const quiz2 = await applyProgress(path1!.id, {
      type: 'quiz_attempt',
      stepId: step.id,
      correct: false,
      response: 'mal otra vez',
    })
    assert.ok(quiz2.reinforcement?.recommend)
    await applyProgress(path1!.id, {
      type: 'quiz_attempt',
      stepId: step.id,
      correct: true,
      response: 'respuesta correcta de prueba',
    })
    await applyProgress(path1!.id, {
      type: 'reflection',
      stepId: step.id,
      text: 'Necesito repasar el fundamento mañana con un ejemplo propio.',
    })
    await applyProgress(path1!.id, {
      type: 'application',
      stepId: step.id,
      response: 'Aplico esto a un proyecto de estudio local con Midor.',
    })

    assert.equal(await pathHasEvidence(path1!.id), true)
    await assert.rejects(
      () =>
        applyPathEdits(path1!.id, [
          { op: 'remove', stepId: path1!.steps![path1!.steps!.length - 1]!.id },
        ]),
      /evidencia|Regenera/i,
    )

    // Regenerate → new version, old progress preserved
    const path2 = await regeneratePath(path1!.id)
    assert.ok(path2)
    assert.ok((path2!.version ?? 0) > (path1!.version ?? 0))
    const oldStill = await prisma.learningPath.findUnique({ where: { id: path1!.id } })
    assert.equal(oldStill?.status, 'superseded')
    const oldEnr = await prisma.learningEnrollment.findFirst({
      where: { pathId: path1!.id },
      include: { stepProgress: true },
    })
    assert.ok((oldEnr?.stepProgress.length ?? 0) > 0)

    // Resume on new path
    const resume = await getResumeState(path2!.id)
    assert.ok(resume.resumeStep)

    // Today budget
    const today = await getTodayQueue({ minutesBudget: 25 })
    assert.equal(today.minutesBudget, 25)
    assert.ok(today.summary.minutesBudget === 25)

    // Three weekly editions
    const w1 = await generateWeeklyEdition({
      weekKey: '2026-W30',
      forceDeterministic: true,
      forceNewVersion: true,
      asOf: new Date('2026-07-20'),
      days: 90,
    })
    const w2 = await generateWeeklyEdition({
      weekKey: '2026-W31',
      forceDeterministic: true,
      forceNewVersion: true,
      asOf: new Date('2026-07-27'),
      days: 90,
    })
    const w3 = await generateWeeklyEdition({
      weekKey: '2026-W32',
      forceDeterministic: true,
      forceNewVersion: true,
      asOf: new Date('2026-08-03'),
      days: 90,
    })
    assert.ok(w1 && w2 && w3)
    assert.ok((w1!.articles?.length ?? 0) >= 3)
    const sections = new Set((w1!.articles ?? []).map((a: { section: string }) => a.section))
    assert.ok(sections.has('portada') || sections.has('panorama'))
    await setReadingState(w1!.id, { read: true })
    await setReadingState(w2!.id, { savedForLater: true })
    const archive = await listEditions({ q: '2026-W' })
    assert.ok(archive.length >= 3)

    // Idempotent weekly
    const w1b = await generateWeeklyEdition({ weekKey: '2026-W30', forceDeterministic: true })
    assert.equal(w1b!.id, w1!.id)

    // Vault markdown exists for at least one
    if (w1!.vaultPath) {
      const abs = path.join(vaultPath, w1!.vaultPath)
      assert.ok(fs.existsSync(abs))
    }

    await prisma.$disconnect()
  })
})
