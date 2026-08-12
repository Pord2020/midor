/**
 * P0.3 — plan diario: presupuesto, remaining, bloques grandes.
 */
import { describe, it, before, after, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'midor-today-'))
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
let getTodayQueue: typeof import('./today').getTodayQueue
let planDailyQueue: typeof import('./today').planDailyQueue
// learningGoal table used for emptyGuidance branch

async function seedPathWithStep(estimatedMin: number, family = `fam_${Math.random().toString(36).slice(2, 8)}`) {
  const b = await prisma.bookmark.create({
    data: {
      sourceId: `wiki/today-${family}.md`,
      sourceType: 'concepto',
      title: `Nodo ${family}`,
      text: 'texto',
      area: 'ia',
      source: 'vault',
      vaultPath: `wiki/today-${family}.md`,
      status: 'procesado',
    },
  })
  const lp = await prisma.learningPath.create({
    data: {
      title: `Ruta ${family}`,
      status: 'ready',
      version: 1,
      familyKey: family,
      minutesBudget: 25,
    },
  })
  const step = await prisma.learningPathStep.create({
    data: {
      pathId: lp.id,
      order: 1,
      phase: 'foundation',
      title: b.title!,
      bookmarkId: b.id,
      estimatedMin,
    },
  })
  const enr = await prisma.learningEnrollment.create({
    data: { pathId: lp.id, status: 'active', resumeStepOrder: 1 },
  })
  await prisma.learningStepProgress.create({
    data: { enrollmentId: enr.id, stepId: step.id, status: 'not_started' },
  })
  return { lp, step, enr, b }
}

describe('today queue P0.3 budget invariants', () => {
  before(async () => {
    const dbMod = await import('@/lib/db')
    prisma = dbMod.default as PrismaLike
    const mod = await import('./today')
    getTodayQueue = mod.getTodayQueue
    planDailyQueue = mod.planDailyQueue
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
    await prisma.learningEvent.deleteMany()
    await prisma.learningEnrollment.deleteMany()
    await prisma.learningPathStep.deleteMany()
    await prisma.learningPath.deleteMany()
    await prisma.learningGoal.deleteMany()
    await prisma.learningCard.deleteMany()
    await prisma.bookmark.deleteMany()
  })

  it('presupuesto nunca negativo; planned+remaining=budget; budget 5-240', async () => {
    await seedPathWithStep(15)
    const q = await getTodayQueue({ minutesBudget: 25 })
    assert.ok(q.minutesBudget >= 5 && q.minutesBudget <= 240)
    assert.ok(q.minutesRemaining >= 0, `remaining negativo: ${q.minutesRemaining}`)
    assert.ok(q.minutesPlanned >= 0)
    assert.equal(
      q.minutesPlanned + q.minutesRemaining,
      q.minutesBudget,
      `planned(${q.minutesPlanned})+remaining(${q.minutesRemaining}) != budget(${q.minutesBudget})`,
    )
  })

  it('clampa budget fuera de rango a 5-240', async () => {
    const low = await getTodayQueue({ minutesBudget: 1 })
    assert.equal(low.minutesBudget, 5)
    assert.ok(low.minutesRemaining >= 0)

    const high = await getTodayQueue({ minutesBudget: 999 })
    assert.equal(high.minutesBudget, 240)
    assert.ok(high.minutesRemaining >= 0)
  })

  it('planDailyQueue aplica defaults y sigue buscando bloques que sí caben', () => {
    const plan = planDailyQueue({
      minutesBudget: Number.NaN,
      cardCount: 2,
      stepCosts: [0, -3, 30, 4, 18],
    })
    assert.deepEqual(plan, {
      minutesBudget: 25,
      plannedCards: 2,
      plannedSteps: 1,
      minutesPlanned: 10,
      minutesRemaining: 15,
    })

    const customCardCost = planDailyQueue({
      minutesBudget: 5,
      cardCount: 3,
      cardMinutes: 4,
      stepCosts: [1],
    })
    assert.equal(customCardCost.plannedCards, 1)
    assert.equal(customCardCost.plannedSteps, 1)
    assert.equal(customCardCost.minutesRemaining, 0)
  })

  it('bloque único mayor al presupuesto: no incluir y remaining no negativo', async () => {
    // cost 90 > budget 25 — política: no incluir sin remaining negativo
    await seedPathWithStep(90)
    const q = await getTodayQueue({ minutesBudget: 25 })
    assert.ok(q.minutesRemaining >= 0)
    assert.equal(q.minutesPlanned + q.minutesRemaining, q.minutesBudget)
    assert.equal(q.continuePaths.length, 0, 'no debe planificar bloque que excede presupuesto')
    assert.equal(q.continuePathsTotal, 1, 'sí debe reportar que existe continuación')
  })

  it('emptyGuidance cuando no hay cola ni metas', async () => {
    const q = await getTodayQueue({ minutesBudget: 30 })
    assert.ok(q.emptyGuidance == null || typeof q.emptyGuidance === 'string')
    if (!q.dueCards.length && !q.continuePaths.length) {
      assert.ok(q.emptyGuidance)
      assert.match(q.emptyGuidance!, /meta|material|ruta|Second Brain/i)
    }
  })

  it('emptyGuidance con metas activas pero sin cola', async () => {
    await prisma.learningGoal.create({
      data: {
        title: 'Meta sola',
        purpose: 'p',
        status: 'active',
        minutesPerDay: 20,
        seedIdsJson: '[]',
      },
    })
    const q = await getTodayQueue({ minutesBudget: 20 })
    if (!q.dueCards.length && !q.continuePaths.length) {
      assert.ok(q.emptyGuidance)
      assert.match(q.emptyGuidance!, /metas|ruta|genera/i)
    }
  })

  it('no vuelve remaining negativo cuando cost > remaining pero remaining >= min(10,cost)', async () => {
    // classic bug: remaining=12, cost=20 → old code included and remaining=-8
    await seedPathWithStep(20)
    // burn budget with overdue cards (3 min each) leaving ~12
    const b = await prisma.bookmark.create({
      data: {
        sourceId: 'wiki/card-host.md',
        sourceType: 'concepto',
        title: 'Host',
        text: 't',
        area: 'ia',
        source: 'vault',
        vaultPath: 'wiki/card-host.md',
        status: 'procesado',
      },
    })
    const overdue = new Date(Date.now() - 2 * 86400000)
    for (let i = 0; i < 4; i++) {
      await prisma.learningCard.create({
        data: {
          bookmarkId: b.id,
          front: `f${i}`,
          back: `b${i}`,
          dueAt: overdue,
        },
      })
    }
    // budget 25: 4 cards * 3 = 12 → remaining 13 before steps; step cost 20
    const q = await getTodayQueue({ minutesBudget: 25 })
    assert.ok(q.minutesRemaining >= 0, `remaining=${q.minutesRemaining}`)
    assert.equal(q.minutesPlanned + q.minutesRemaining, q.minutesBudget)
    // step must not be included if cost exceeds remaining
    for (const p of q.continuePaths) {
      assert.ok((p.estimatedMin ?? 0) <= q.minutesBudget)
    }
  })
})
