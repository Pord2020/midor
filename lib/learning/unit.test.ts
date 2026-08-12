/**
 * unit — step debe pertenecer a path; open no implica mastery (vía progress).
 */
import { describe, it, before, after, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'midor-unit-'))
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
let getUnitView: typeof import('./unit').getUnitView

describe('unit view invariants', () => {
  before(async () => {
    prisma = (await import('@/lib/db')).default as PrismaLike
    getUnitView = (await import('./unit')).getUnitView
  })

  after(() => {
    try {
      fs.rmSync(tmpRoot, { recursive: true, force: true })
    } catch {
      /* */
    }
  })

  beforeEach(async () => {
    await prisma.learningStepProgress.deleteMany()
    await prisma.learningEnrollment.deleteMany()
    await prisma.learningPathStep.deleteMany()
    await prisma.learningPath.deleteMany()
    await prisma.bookmark.deleteMany()
  })

  it('rechaza step de otra ruta', async () => {
    const b = await prisma.bookmark.create({
      data: {
        sourceId: 'wiki/u.md',
        sourceType: 'concepto',
        title: 'U',
        text: 'texto unidad',
        area: 'ia',
        source: 'vault',
        vaultPath: 'wiki/u.md',
        status: 'procesado',
      },
    })
    const p1 = await prisma.learningPath.create({
      data: { title: 'P1', status: 'ready', version: 1, familyKey: 'u1' },
    })
    const p2 = await prisma.learningPath.create({
      data: { title: 'P2', status: 'ready', version: 1, familyKey: 'u2' },
    })
    const s2 = await prisma.learningPathStep.create({
      data: {
        pathId: p2.id,
        order: 1,
        phase: 'foundation',
        title: 'S',
        bookmarkId: b.id,
      },
    })
    await assert.rejects(
      () => getUnitView({ pathId: p1.id, stepId: s2.id }),
      /no encontrado|ruta/i,
    )
  })

  it('devuelve vista con progress null sin enrollment', async () => {
    const b = await prisma.bookmark.create({
      data: {
        sourceId: 'wiki/u2.md',
        sourceType: 'concepto',
        title: 'U2',
        text: 'contenido largo de la unidad para explicación',
        content: 'cuerpo',
        area: 'ia',
        source: 'vault',
        vaultPath: 'wiki/u2.md',
        status: 'procesado',
      },
    })
    const p = await prisma.learningPath.create({
      data: { title: 'P', status: 'ready', version: 1, familyKey: 'uv' },
    })
    const s = await prisma.learningPathStep.create({
      data: {
        pathId: p.id,
        order: 1,
        phase: 'foundation',
        title: b.title!,
        bookmarkId: b.id,
        reason: 'test',
        evidenceKind: 'source',
        evidenceSource: b.vaultPath,
      },
    })
    const view = await getUnitView({ pathId: p.id, stepId: s.id })
    assert.equal(view.step.id, s.id)
    assert.equal(view.progress, null)
    assert.ok(view.explanation.length > 0)
  })
})
