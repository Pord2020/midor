/**
 * goal — seeds, minutos 5-240, sin refs fantasma.
 */
import { describe, it, before, after, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'midor-goal-'))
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
let createGoal: typeof import('./goal').createGoal
let parseSeedIds: typeof import('./goal').parseSeedIds

describe('goal invariants', () => {
  before(async () => {
    prisma = (await import('@/lib/db')).default as PrismaLike
    const mod = await import('./goal')
    createGoal = mod.createGoal
    parseSeedIds = mod.parseSeedIds
  })

  after(() => {
    try {
      fs.rmSync(tmpRoot, { recursive: true, force: true })
    } catch {
      /* */
    }
  })

  beforeEach(async () => {
    await prisma.learningEvent.deleteMany()
    await prisma.learningPath.deleteMany()
    await prisma.learningGoal.deleteMany()
    await prisma.bookmark.deleteMany()
  })

  it('rechaza título vacío', async () => {
    await assert.rejects(() => createGoal({ title: '  ' }), /título|obligatorio/i)
  })

  it('rechaza seedIds inexistentes', async () => {
    await assert.rejects(
      () => createGoal({ title: 'Meta', seedIds: ['no-existe'] }),
      /semilla|no existen|nodos/i,
    )
    assert.equal(await prisma.learningGoal.count(), 0)
  })

  it('clampa minutesPerDay a 5-240', async () => {
    const b = await prisma.bookmark.create({
      data: {
        sourceId: 'wiki/g.md',
        sourceType: 'concepto',
        title: 'G',
        text: 't',
        area: 'ia',
        source: 'vault',
        vaultPath: 'wiki/g.md',
        status: 'procesado',
      },
    })
    const low = await createGoal({ title: 'Low', seedIds: [b.id], minutesPerDay: 1 })
    assert.equal(low.minutesPerDay, 5)
    const high = await createGoal({ title: 'High', seedIds: [b.id], minutesPerDay: 999 })
    assert.equal(high.minutesPerDay, 240)
  })

  it('parseSeedIds tolera JSON inválido', () => {
    assert.deepEqual(parseSeedIds({ seedIdsJson: null }), [])
    assert.deepEqual(parseSeedIds({ seedIdsJson: 'not-json' }), [])
    assert.deepEqual(parseSeedIds({ seedIdsJson: '["a","b"]' }), ['a', 'b'])
  })
})
