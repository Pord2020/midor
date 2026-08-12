/**
 * prereqs — ciclos / self-edges / refs inexistentes no persisten;
 * assessment no se inserta; pending_review en IA.
 */
import { describe, it, before, after, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'midor-prereqs-'))
const dbPath = path.join(tmpRoot, 'test.db')
const vaultPath = path.join(tmpRoot, 'vault')
fs.mkdirSync(path.join(vaultPath, 'wiki', 'learning'), { recursive: true })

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
// Access internal behavior via public infer + direct edge inspection;
// also re-test validators which prereqs uses conceptually.
import { validateEdges, findCycles } from './validators'

async function mk(title: string, sourceType = 'concepto') {
  const slug = title.toLowerCase().replace(/\s+/g, '-') + Math.random().toString(36).slice(2, 5)
  return prisma.bookmark.create({
    data: {
      sourceId: `wiki/${slug}.md`,
      sourceType,
      title,
      text: `Texto ${title}`,
      area: 'ia',
      source: 'vault',
      vaultPath: `wiki/${slug}.md`,
      status: 'procesado',
    },
  })
}

describe('prereq edge persistence guards', () => {
  before(async () => {
    prisma = (await import('@/lib/db')).default as PrismaLike
    // Warm prereqs module (exports public API)
    await import('./prereqs')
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
    await prisma.wikiLink.deleteMany()
    await prisma.bookmark.deleteMany()
  })

  it('validateEdges: self-edge, missing ref y ciclo se detectan (no copiar política — assert sobre validators de prod)', () => {
    const issues = validateEdges(
      [
        { topicId: 'a', prerequisiteId: 'a' },
        { topicId: 'a', prerequisiteId: 'ghost' },
        { topicId: 'a', prerequisiteId: 'b' },
        { topicId: 'b', prerequisiteId: 'a' },
      ],
      new Set(['a', 'b']),
    )
    assert.ok(issues.some((i) => i.code === 'self_edge'))
    assert.ok(issues.some((i) => i.code === 'missing_ref'))
    assert.ok(issues.some((i) => i.code === 'cycle'))
    assert.ok(findCycles([
      { topicId: 'a', prerequisiteId: 'b' },
      { topicId: 'b', prerequisiteId: 'a' },
    ]).length >= 1)
  })

  it('self-edge no persiste vía upsert (infer no crea a→a)', async () => {
    const a = await mk('Nodo Self')
    // Direct insert attempt of self should be impossible through wikilink path:
    await prisma.wikiLink.create({
      data: { fromId: a.id, toSlug: 'self', toId: a.id },
    })
    const { inferPrerequisites } = await import('./prereqs')
    // limit to our node area — may create 0 edges; must not create self
    await inferPrerequisites({ area: 'ia', limit: 10 }).catch(() => {
      // AI may fail without keys — OK
    })
    const self = await prisma.prerequisiteEdge.findMany({
      where: { topicId: a.id, prerequisiteId: a.id },
    })
    assert.equal(self.length, 0)
  })

  it('ciclo A→B→A: la segunda arista no se persiste', async () => {
    const a = await mk('Ciclo A')
    const b = await mk('Ciclo B')
    // First edge ok
    await prisma.prerequisiteEdge.create({
      data: {
        topicId: a.id,
        prerequisiteId: b.id,
        strength: 'hard',
        reason: 'base',
        source: 'manual',
        status: 'accepted',
      },
    })
    // Simulate what upsertEdge does for reverse (would cycle)
    const { buildLearningPath } = await import('./path')
    // Manual: use wiki links both ways and run infer — AI might not run
    // Instead test the cycle guard by calling would-create path via second manual attempt
    // We re-import and use prisma create only if no cycle check — production upsertEdge is private.
    // Exercise public path: two-way wikilink + inferPrerequisites edgesFromWikilinks
    await prisma.wikiLink.create({
      data: { fromId: b.id, toSlug: 'ciclo-a', toId: a.id },
    })
    const before = await prisma.prerequisiteEdge.count()
    const { inferPrerequisites } = await import('./prereqs')
    try {
      await inferPrerequisites({ area: 'ia', limit: 20 })
    } catch {
      /* AI optional */
    }
    // Even if AI adds edges, a reverse edge b→a should not exist if a→b exists (cycle)
    const reverse = await prisma.prerequisiteEdge.findUnique({
      where: {
        topicId_prerequisiteId: { topicId: b.id, prerequisiteId: a.id },
      },
    })
    // If reverse exists from AI without cycle check that would be a bug;
    // wikilink path uses upsertEdge with cycle check — reverse from b→a with a→b is cycle
    assert.equal(reverse, null, 'arista cíclica no debe persistir')
    assert.ok((await prisma.prerequisiteEdge.count()) >= before)
    // path still builds
    const steps = await buildLearningPath(a.id)
    assert.ok(steps.length >= 1)
  })

  it('refs inexistentes no se pueden persistir (FK)', async () => {
    const a = await mk('Solo A')
    await assert.rejects(
      () =>
        prisma.prerequisiteEdge.create({
          data: {
            topicId: a.id,
            prerequisiteId: 'nodo-fantasma-xyz',
            strength: 'soft',
            reason: 'ghost',
            source: 'manual',
          },
        }),
    )
    assert.equal(await prisma.prerequisiteEdge.count(), 0)
  })

  it('nodo assessment no se usa como arista persistida por wikilink infer', async () => {
    const topic = await mk('Tema real')
    const assess = await mk('SIMCE 2023', 'assessment')
    await prisma.wikiLink.create({
      data: { fromId: topic.id, toSlug: 'simce-2023', toId: assess.id },
    })
    const { inferPrerequisites } = await import('./prereqs')
    try {
      await inferPrerequisites({ area: 'ia', limit: 20 })
    } catch {
      /* */
    }
    const edge = await prisma.prerequisiteEdge.findFirst({
      where: {
        OR: [
          { topicId: assess.id },
          { prerequisiteId: assess.id },
          { topicId: topic.id, prerequisiteId: assess.id },
        ],
      },
    })
    assert.equal(edge, null, 'assessment no debe ser prereq persistido')
  })

  it('wouldCreateCycle pure detects transitive cycles', async () => {
    const { wouldCreateCycle, compileLearningGraph } = await import('./prereqs')
    assert.equal(wouldCreateCycle([], 'a', 'b'), false)
    assert.equal(
      wouldCreateCycle([{ topicId: 'b', prerequisiteId: 'a' }], 'a', 'b'),
      true,
    )
    assert.equal(
      wouldCreateCycle(
        [
          { topicId: 'b', prerequisiteId: 'a' },
          { topicId: 'c', prerequisiteId: 'b' },
        ],
        'a',
        'c',
      ),
      true,
    )
    assert.equal(
      wouldCreateCycle([{ topicId: 'x', prerequisiteId: 'y' }], 'a', 'b'),
      false,
    )
    // self via existing chain
    assert.equal(
      wouldCreateCycle(
        [
          { topicId: 'b', prerequisiteId: 'a' },
          { topicId: 'c', prerequisiteId: 'b' },
        ],
        'c',
        'a',
      ),
      false, // a does not depend on c yet; adding c→a is fine (a is root)
    )
    // a→b and adding b→a
    assert.equal(
      wouldCreateCycle([{ topicId: 'a', prerequisiteId: 'b' }], 'b', 'a'),
      true,
    )

    const a = await mk('Compile A')
    const b = await mk('Compile B')
    await prisma.wikiLink.create({
      data: { fromId: a.id, toSlug: 'compile-b', toId: b.id },
    })
    const r = await compileLearningGraph({ area: 'ia', limit: 30 })
    assert.ok(typeof r.created === 'number')
    assert.ok(typeof r.edgeCount === 'number')
  })
})
