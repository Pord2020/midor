/**
 * Regeneración versión N+1 sin alterar historia de enrollment v1.
 */
import { describe, it, before, after, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'midor-pathbuilder-'))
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
let buildPathFromSeeds: typeof import('./path-builder').buildPathFromSeeds
let regeneratePath: typeof import('./path-builder').regeneratePath
let stableFamilyKey: typeof import('./path-builder').stableFamilyKey
let listPaths: typeof import('./path-builder').listPaths
let getPathDetail: typeof import('./path-builder').getPathDetail
let nextPathVersion: typeof import('./path-builder').nextPathVersion
let atMostOneReadyPerFamily: typeof import('./path-builder').atMostOneReadyPerFamily
let expireStaleGeneratingPaths: typeof import('./path-builder').expireStaleGeneratingPaths

describe('path-builder versioning', () => {
  before(async () => {
    prisma = (await import('@/lib/db')).default as PrismaLike
    const mod = await import('./path-builder')
    buildPathFromSeeds = mod.buildPathFromSeeds
    regeneratePath = mod.regeneratePath
    stableFamilyKey = mod.stableFamilyKey
    listPaths = mod.listPaths
    getPathDetail = mod.getPathDetail
    nextPathVersion = mod.nextPathVersion
    atMostOneReadyPerFamily = mod.atMostOneReadyPerFamily
    expireStaleGeneratingPaths = mod.expireStaleGeneratingPaths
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
    await prisma.prerequisiteEdge.deleteMany()
    await prisma.bookmark.deleteMany()
  })

  it('stableFamilyKey es determinista', () => {
    const a = stableFamilyKey({ seedIds: ['b', 'a'], level: 'intro', goalId: 'g1' })
    const b = stableFamilyKey({ seedIds: ['a', 'b'], level: 'intro', goalId: 'g1' })
    assert.equal(a, b)
  })

  it('regeneración crea versión N+1, supersede v1 y no borra enrollment histórico', async () => {
    const seeds = []
    for (let i = 0; i < 3; i++) {
      seeds.push(
        await prisma.bookmark.create({
          data: {
            sourceId: `wiki/seed-${i}.md`,
            sourceType: 'concepto',
            title: `Seed ${i}`,
            text: `Concepto seed ${i} para ruta`,
            area: 'ia',
            source: 'vault',
            vaultPath: `wiki/seed-${i}.md`,
            status: 'procesado',
          },
        }),
      )
    }
    // chain accepted prereqs
    await prisma.prerequisiteEdge.create({
      data: {
        topicId: seeds[1]!.id,
        prerequisiteId: seeds[0]!.id,
        strength: 'hard',
        reason: 'orden',
        source: 'manual',
        status: 'accepted',
      },
    })
    await prisma.prerequisiteEdge.create({
      data: {
        topicId: seeds[2]!.id,
        prerequisiteId: seeds[1]!.id,
        strength: 'hard',
        reason: 'orden',
        source: 'manual',
        status: 'accepted',
      },
    })

    const v1 = await buildPathFromSeeds({
      seedIds: [seeds[2]!.id],
      title: 'Ruta versionada',
      level: 'intermedio',
    })
    assert.ok(v1)
    assert.equal(v1!.version, 1)
    assert.equal(v1!.status, 'ready')
    const v1Id = v1!.id
    const enrV1 = await prisma.learningEnrollment.findFirst({ where: { pathId: v1Id } })
    assert.ok(enrV1)
    // simulate evidence on v1
    await prisma.learningEnrollment.update({
      where: { id: enrV1!.id },
      data: { masteryScore: 0.42, resumeStepOrder: 2 },
    })
    const progressCount = await prisma.learningStepProgress.count({
      where: { enrollmentId: enrV1!.id },
    })
    assert.ok(progressCount >= 1)

    const v2 = await regeneratePath(v1Id)
    assert.ok(v2)
    assert.equal(v2!.version, 2)
    assert.equal(v2!.status, 'ready')
    assert.equal(v2!.familyKey, v1!.familyKey)
    assert.notEqual(v2!.id, v1Id)

    const old = await prisma.learningPath.findUnique({ where: { id: v1Id } })
    assert.equal(old?.status, 'superseded')

    // History intact
    const enrStill = await prisma.learningEnrollment.findUnique({ where: { id: enrV1!.id } })
    assert.ok(enrStill)
    assert.equal(enrStill!.pathId, v1Id)
    assert.equal(enrStill!.masteryScore, 0.42)
    assert.equal(enrStill!.resumeStepOrder, 2)
    assert.equal(
      await prisma.learningStepProgress.count({ where: { enrollmentId: enrV1!.id } }),
      progressCount,
    )
  })

  it('refs inexistentes en build se rechazan sin crear path', async () => {
    await assert.rejects(
      () =>
        buildPathFromSeeds({
          seedIds: ['ghost-seed-id'],
          title: 'Fail',
        }),
      /inexistente|no exist|Referencia/i,
    )
    assert.equal(await prisma.learningPath.count(), 0)
  })

  it('semillas vacías se rechazan', async () => {
    await assert.rejects(() => buildPathFromSeeds({ seedIds: [] }), /vacía|semilla/i)
  })

  it('nextPathVersion y atMostOneReadyPerFamily', () => {
    assert.equal(nextPathVersion(null), 1)
    assert.equal(nextPathVersion(undefined), 1)
    assert.equal(nextPathVersion(3), 4)
    assert.equal(
      atMostOneReadyPerFamily(
        [
          { familyKey: 'f', status: 'ready' },
          { familyKey: 'f', status: 'ready' },
        ],
        'f',
      ),
      false,
    )
    assert.equal(
      atMostOneReadyPerFamily(
        [
          { familyKey: 'f', status: 'ready' },
          { familyKey: 'f', status: 'superseded' },
        ],
        'f',
      ),
      true,
    )
    assert.equal(atMostOneReadyPerFamily([], 'f'), true)
  })

  it('listPaths y getPathDetail tras build', async () => {
    const seed = await prisma.bookmark.create({
      data: {
        sourceId: 'wiki/list-seed.md',
        sourceType: 'concepto',
        title: 'List seed',
        text: 'texto list seed con sustancia suficiente',
        area: 'ia',
        source: 'vault',
        vaultPath: 'wiki/list-seed.md',
        status: 'procesado',
      },
    })
    const built = await buildPathFromSeeds({
      seedIds: [seed.id],
      title: 'Ruta listable',
      level: 'intro',
    })
    assert.ok(built)
    const listed = await listPaths()
    assert.ok(listed.some((p) => p.id === built!.id))
    const detail = await getPathDetail(built!.id)
    assert.ok(detail)
    assert.equal(detail!.id, built!.id)
    assert.ok((detail!.steps?.length ?? 0) >= 1)
  })

  it('regeneratePath rechaza path inexistente y superseded', async () => {
    await assert.rejects(() => regeneratePath('no-path'), /no encontrada/i)
    const seed = await prisma.bookmark.create({
      data: {
        sourceId: 'wiki/reg-seed.md',
        sourceType: 'concepto',
        title: 'Reg seed',
        text: 'texto para regenerar',
        area: 'ia',
        source: 'vault',
        vaultPath: 'wiki/reg-seed.md',
        status: 'procesado',
      },
    })
    const v1 = await buildPathFromSeeds({ seedIds: [seed.id], title: 'R' })
    await prisma.learningPath.update({ where: { id: v1!.id }, data: { status: 'superseded' } })
    await assert.rejects(() => regeneratePath(v1!.id), /obsolet|superseded|versión/i)
  })

  it('expireStaleGeneratingPaths marca error paths viejos en generating', async () => {
    const old = new Date(Date.now() - 2 * 3600_000)
    await prisma.learningPath.create({
      data: {
        title: 'Stale gen',
        summary: 's',
        level: 'intro',
        status: 'generating',
        version: 1,
        familyKey: `stale_${Math.random().toString(36).slice(2)}`,
        generatingSince: old,
        updatedAt: old,
      },
    })
    const n = await expireStaleGeneratingPaths()
    assert.ok(n >= 1)
  })

  it('buildPathFromSeeds trunca a 12 pasos y reusa ready sin force', async () => {
    const nodes = []
    for (let i = 0; i < 15; i++) {
      nodes.push(
        await prisma.bookmark.create({
          data: {
            sourceId: `wiki/big-${i}.md`,
            sourceType: i % 2 === 0 ? 'concepto' : 'fuente',
            title: `Big ${i}`,
            text: `Concepto grande ${i} con texto suficiente para ruta`,
            area: i % 3 === 0 ? 'ia' : 'sistemas',
            source: 'vault',
            vaultPath: `wiki/big-${i}.md`,
            status: 'procesado',
          },
        }),
      )
    }
    // chain prereqs so path expands
    for (let i = 1; i < 15; i++) {
      await prisma.prerequisiteEdge.create({
        data: {
          topicId: nodes[i]!.id,
          prerequisiteId: nodes[i - 1]!.id,
          strength: 'hard',
          reason: 'chain',
          source: 'manual',
          status: 'accepted',
        },
      })
    }
    const built = await buildPathFromSeeds({
      seedIds: [nodes[14]!.id, nodes[10]!.id],
      title: 'Ruta larga',
      level: 'avanzado',
    })
    assert.ok(built)
    assert.ok((built!.steps?.length ?? 0) <= 12)
    // second call without force returns same ready
    const again = await buildPathFromSeeds({
      seedIds: [nodes[14]!.id, nodes[10]!.id],
      title: 'Ruta larga',
      level: 'avanzado',
    })
    assert.equal(again!.id, built!.id)
  })

  it('buildPathFromSeeds returns in-flight generating path without force', async () => {
    const seed = await prisma.bookmark.create({
      data: {
        sourceId: 'wiki/gen-inflight.md',
        sourceType: 'concepto',
        title: 'Inflight',
        text: 'texto inflight',
        area: 'ia',
        source: 'vault',
        vaultPath: 'wiki/gen-inflight.md',
        status: 'procesado',
      },
    })
    const fam = stableFamilyKey({ seedIds: [seed.id], level: 'intro' })
    await prisma.learningPath.create({
      data: {
        title: 'Generating now',
        status: 'generating',
        version: 1,
        familyKey: fam,
        level: 'intro',
        generatingSince: new Date(), // fresh → not stale
      },
    })
    const r = await buildPathFromSeeds({
      seedIds: [seed.id],
      title: 'Generating now',
      level: 'intro',
    })
    assert.ok(r)
    assert.equal(r!.status, 'generating')
  })
})
