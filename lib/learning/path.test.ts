/**
 * path.ts — solo aristas accepted ordenan; rejected/pending_review no;
 * assessment/SIMCE/PAES nunca como prereq de orden.
 */
import { describe, it, before, after, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'midor-path-'))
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
let buildLearningPath: typeof import('./path').buildLearningPath
let getNodeLearningContext: typeof import('./path').getNodeLearningContext
let isAssessmentNode: typeof import('./path').isAssessmentNode

async function mkNode(title: string, extra?: { sourceType?: string; sourceId?: string }) {
  const slug = title.toLowerCase().replace(/\s+/g, '-')
  return prisma.bookmark.create({
    data: {
      sourceId: extra?.sourceId ?? `wiki/${slug}.md`,
      sourceType: extra?.sourceType ?? 'concepto',
      title,
      text: `Resumen ${title}`,
      area: 'educacion',
      source: 'vault',
      vaultPath: `wiki/${slug}.md`,
      status: 'procesado',
    },
  })
}

describe('buildLearningPath prereq status filters', () => {
  before(async () => {
    prisma = (await import('@/lib/db')).default as PrismaLike
    const mod = await import('./path')
    buildLearningPath = mod.buildLearningPath
    getNodeLearningContext = mod.getNodeLearningContext
    isAssessmentNode = mod.isAssessmentNode
  })

  after(() => {
    try {
      fs.rmSync(tmpRoot, { recursive: true, force: true })
    } catch {
      /* */
    }
  })

  beforeEach(async () => {
    await prisma.prerequisiteEdge.deleteMany()
    await prisma.bookmark.deleteMany()
  })

  it('status=rejected jamás ordena (no inserta el prereq en la ruta)', async () => {
    const fund = await mkNode('Fundamento A')
    const topic = await mkNode('Tema B')
    await prisma.prerequisiteEdge.create({
      data: {
        topicId: topic.id,
        prerequisiteId: fund.id,
        strength: 'hard',
        reason: 'rechazado a mano',
        source: 'manual',
        status: 'rejected',
      },
    })
    const steps = await buildLearningPath(topic.id)
    const ids = steps.map((s) => s.id)
    assert.ok(ids.includes(topic.id))
    assert.equal(ids.includes(fund.id), false, 'prereq rejected no debe aparecer en el path')
  })

  it('pending_review no ordena', async () => {
    const fund = await mkNode('Fundamento Pending')
    const topic = await mkNode('Tema Pending')
    await prisma.prerequisiteEdge.create({
      data: {
        topicId: topic.id,
        prerequisiteId: fund.id,
        strength: 'hard',
        reason: 'IA sin revisar',
        source: 'ai',
        status: 'pending_review',
      },
    })
    const steps = await buildLearningPath(topic.id)
    assert.equal(
      steps.some((s) => s.id === fund.id),
      false,
      'pending_review no debe ordenar',
    )
  })

  it('accepted hard sí ordena fundamento antes del tema', async () => {
    const fund = await mkNode('Fundamento OK')
    const topic = await mkNode('Tema OK')
    await prisma.prerequisiteEdge.create({
      data: {
        topicId: topic.id,
        prerequisiteId: fund.id,
        strength: 'hard',
        reason: 'válido',
        source: 'manual',
        status: 'accepted',
      },
    })
    const steps = await buildLearningPath(topic.id)
    const fundIdx = steps.findIndex((s) => s.id === fund.id)
    const topicIdx = steps.findIndex((s) => s.id === topic.id)
    assert.ok(fundIdx >= 0)
    assert.ok(topicIdx >= 0)
    assert.ok(fundIdx < topicIdx)
  })

  it('assessment / SIMCE / PAES nunca actúan como prereq de orden', async () => {
    const simce = await mkNode('SIMCE Matemática 2024', {
      sourceType: 'assessment',
      sourceId: 'assessment/simce-mat-2024',
    })
    const paes = await mkNode('PAES Competencia Lectora', {
      sourceType: 'assessment',
      sourceId: 'assessment/paes-cl',
    })
    const topic = await mkNode('Álgebra lineal intro')
    await prisma.prerequisiteEdge.create({
      data: {
        topicId: topic.id,
        prerequisiteId: simce.id,
        strength: 'hard',
        reason: 'no debería',
        source: 'ai',
        status: 'accepted',
      },
    })
    await prisma.prerequisiteEdge.create({
      data: {
        topicId: topic.id,
        prerequisiteId: paes.id,
        strength: 'soft',
        reason: 'no debería',
        source: 'ai',
        status: 'accepted',
      },
    })
    const steps = await buildLearningPath(topic.id)
    const ids = steps.map((s) => s.id)
    assert.equal(ids.includes(simce.id), false)
    assert.equal(ids.includes(paes.id), false)
    assert.ok(ids.includes(topic.id))
  })

  it('isAssessmentNode detecta SIMCE/PAES/assessment', () => {
    assert.equal(isAssessmentNode({ title: 'SIMCE 2024', sourceType: 'concepto', sourceId: 'x' }), true)
    assert.equal(isAssessmentNode({ title: 'Tema', sourceType: 'assessment', sourceId: 'a' }), true)
    assert.equal(isAssessmentNode({ title: 'PAES', sourceType: 'fuente', sourceId: null }), true)
    assert.equal(isAssessmentNode({ title: 'Concepto normal', sourceType: 'concepto', sourceId: 'wiki/x' }), false)
  })

  it('getNodeLearningContext devuelve path, prereqs y unlocks sin assessment', async () => {
    const fund = await mkNode('Fundamento C')
    const mid = await mkNode('Tema medio')
    const unlock = await mkNode('Tema avanzado')
    const assess = await mkNode('SIMCE Lectura', { sourceType: 'assessment', sourceId: 'assessment/simce' })
    await prisma.prerequisiteEdge.create({
      data: {
        topicId: mid.id,
        prerequisiteId: fund.id,
        strength: 'hard',
        reason: 'base',
        source: 'manual',
        status: 'accepted',
      },
    })
    await prisma.prerequisiteEdge.create({
      data: {
        topicId: unlock.id,
        prerequisiteId: mid.id,
        strength: 'soft',
        reason: 'sigue',
        source: 'manual',
        status: 'accepted',
      },
    })
    await prisma.prerequisiteEdge.create({
      data: {
        topicId: mid.id,
        prerequisiteId: assess.id,
        strength: 'hard',
        reason: 'no',
        source: 'ai',
        status: 'accepted',
      },
    })

    const ctx = await getNodeLearningContext(mid.id)
    assert.ok(ctx.path.length >= 1)
    assert.ok(ctx.prerequisites.some((p) => p.id === fund.id))
    assert.equal(ctx.prerequisites.some((p) => p.id === assess.id), false)
    assert.ok(ctx.unlocks.some((u) => u.id === unlock.id))
    for (const p of ctx.prerequisites) {
      assert.ok(p.text === null || p.text.length <= 200)
    }
  })
})
