/**
 * P0.3 — SM-2: intervalos no negativos; easeFactor >= 1.3
 */
import { describe, it, before, after, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'midor-sm2-'))
const dbPath = path.join(tmpRoot, 'test.db')
const vaultPath = path.join(tmpRoot, 'vault')
fs.mkdirSync(vaultPath, { recursive: true })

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
let reviewCard: typeof import('./sm2').reviewCard

describe('SM-2 invariants', () => {
  before(async () => {
    prisma = (await import('@/lib/db')).default as PrismaLike
    reviewCard = (await import('./sm2')).reviewCard
  })

  after(() => {
    try {
      fs.rmSync(tmpRoot, { recursive: true, force: true })
    } catch {
      /* */
    }
  })

  beforeEach(async () => {
    await prisma.learningCard.deleteMany()
    await prisma.bookmark.deleteMany()
  })

  async function makeCard(overrides?: Partial<{ easeFactor: number; intervalDays: number; repetitions: number }>) {
    const b = await prisma.bookmark.create({
      data: {
        sourceId: `wiki/sm2-${Math.random().toString(36).slice(2, 8)}.md`,
        sourceType: 'concepto',
        title: 'SM2 nodo',
        text: 't',
        area: 'ia',
        source: 'vault',
        vaultPath: 'wiki/sm2.md',
        status: 'procesado',
      },
    })
    return prisma.learningCard.create({
      data: {
        bookmarkId: b.id,
        front: '¿?',
        back: 'r',
        easeFactor: overrides?.easeFactor ?? 2.5,
        intervalDays: overrides?.intervalDays ?? 0,
        repetitions: overrides?.repetitions ?? 0,
        dueAt: new Date(),
      },
    })
  }

  it('quality 0-2 resetea reps; intervalDays >= 0; easeFactor >= 1.3', async () => {
    const card = await makeCard({ easeFactor: 2.5, intervalDays: 10, repetitions: 5 })
    const updated = await reviewCard(card.id, 0)
    assert.equal(updated.repetitions, 0)
    assert.ok(updated.intervalDays >= 0)
    assert.ok(updated.easeFactor >= 1.3 - 1e-9)
  })

  it('quality 5 avanza intervalo; easeFactor nunca bajo 1.3', async () => {
    let card = await makeCard({ easeFactor: 1.3, intervalDays: 0, repetitions: 0 })
    card = await reviewCard(card.id, 5)
    assert.ok(card.intervalDays >= 0)
    assert.ok(card.easeFactor >= 1.3 - 1e-9)
    assert.equal(card.repetitions, 1)

    card = await reviewCard(card.id, 5)
    assert.ok(card.intervalDays >= 0)
    assert.ok(card.easeFactor >= 1.3 - 1e-9)
    assert.equal(card.repetitions, 2)

    card = await reviewCard(card.id, 5)
    assert.ok(card.intervalDays >= 0)
    assert.ok(card.easeFactor >= 1.3 - 1e-9)
  })

  it('quality 3 con ease bajo no baja de 1.3', async () => {
    const card = await makeCard({ easeFactor: 1.3, intervalDays: 6, repetitions: 3 })
    // q=3 tends to decrease ease in SM-2 formula
    const updated = await reviewCard(card.id, 3)
    assert.ok(updated.easeFactor >= 1.3 - 1e-9, `easeFactor=${updated.easeFactor}`)
    assert.ok(updated.intervalDays >= 0)
  })

  it('clampa quality fuera de 0-5 sin romper invariantes', async () => {
    const card = await makeCard()
    const low = await reviewCard(card.id, -10)
    assert.ok(low.intervalDays >= 0)
    assert.ok(low.easeFactor >= 1.3 - 1e-9)

    const high = await reviewCard(card.id, 99)
    assert.ok(high.intervalDays >= 0)
    assert.ok(high.easeFactor >= 1.3 - 1e-9)
  })

  it('quality 4 y 1 cubren ramas de ease e interval', async () => {
    const { applySm2Step } = await import('./sm2')
    const mid = applySm2Step({ easeFactor: 2.5, intervalDays: 10, repetitions: 5 }, 4)
    assert.ok(mid.easeFactor >= 1.3)
    assert.ok(mid.intervalDays >= 1)
    const fail = applySm2Step({ easeFactor: 2.5, intervalDays: 10, repetitions: 5 }, 1)
    assert.equal(fail.repetitions, 0)
    assert.equal(fail.intervalDays, 0)
    const first = applySm2Step({ easeFactor: 2.5, intervalDays: 0, repetitions: 0 }, 3)
    assert.equal(first.intervalDays, 1)
    const second = applySm2Step({ easeFactor: 2.5, intervalDays: 1, repetitions: 1 }, 3)
    assert.equal(second.intervalDays, 3)
  })

  it('rechaza card inexistente', async () => {
    await assert.rejects(() => reviewCard('no-such-card', 4), /not found|no encontrad/i)
  })

  it('applySm2Step pure: NaN quality/ease, reps 0/1/n, fail and success', async () => {
    const { applySm2Step } = await import('./sm2')
    const nanQ = applySm2Step({ easeFactor: 2.5, intervalDays: 5, repetitions: 2 }, Number.NaN)
    assert.equal(nanQ.quality, 0)
    assert.equal(nanQ.repetitions, 0)

    const badEase = applySm2Step(
      { easeFactor: Number.NaN, intervalDays: Number.NaN, repetitions: Number.NaN },
      5,
    )
    assert.ok(badEase.easeFactor >= 1.3)
    assert.ok(badEase.intervalDays >= 0)

    const r0 = applySm2Step({ easeFactor: 2.5, intervalDays: 0, repetitions: 0 }, 4)
    assert.equal(r0.intervalDays, 1)
    const r1 = applySm2Step({ easeFactor: 2.5, intervalDays: 1, repetitions: 1 }, 4)
    assert.equal(r1.intervalDays, 3)
    const rn = applySm2Step({ easeFactor: 2.0, intervalDays: 10, repetitions: 4 }, 5)
    assert.ok(rn.intervalDays >= 1)
    assert.ok(rn.repetitions === 5)

    const fail = applySm2Step({ easeFactor: 1.0, intervalDays: 9, repetitions: 3 }, 2)
    assert.equal(fail.repetitions, 0)
    assert.equal(fail.intervalDays, 0)
    assert.ok(fail.easeFactor >= 1.3)
  })
})
