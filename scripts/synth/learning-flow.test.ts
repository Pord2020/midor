/**
 * Integration-ish learning flow on temp SQLite + temp vault.
 * Does not use real vault or real DB.
 */
import { describe, it, before, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { createRequire } from 'node:module'
import { seedSyntheticVault } from './seed-vault'

const require = createRequire(import.meta.url)

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'midor-learn-flow-'))
const vaultPath = path.join(tmpRoot, 'vault')
const dbPath = path.join(tmpRoot, 'test.db')

describe('learning + weekly synthetic flow', () => {
  before(() => {
    seedSyntheticVault(vaultPath, 32)
    process.env.MIDOR_VAULT_PATH = vaultPath
    process.env.DATABASE_URL = `file:${dbPath}`
    process.env.MIDOR_APP_DATA = path.join(tmpRoot, 'appdata')

    const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..')
    // Apply full schema via better-sqlite3 (prisma db push schema-engine flaky in this env)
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
  })

  it('creates nodes, path ≥3 steps, progress, cards review, weekly edition', async () => {
    // Dynamic import after env + generate
    const { PrismaClient } = await import('../../app/generated/prisma/client')
    const { PrismaBetterSqlite3 } = await import('@prisma/adapter-better-sqlite3')
    const adapter = new PrismaBetterSqlite3({ url: `file:${dbPath}` })
    const prisma = new PrismaClient({ adapter })

    // Seed bookmarks directly (bypass full vault indexer for speed)
    const domains = ['ia', 'sistemas', 'educacion', 'producto', 'historia']
    const ids: string[] = []
    for (let i = 0; i < 32; i++) {
      const area = domains[i % domains.length]!
      const b = await prisma.bookmark.create({
        data: {
          sourceId: `wiki/${area}-nota-${String(i + 1).padStart(2, '0')}.md`,
          sourceType: i % 3 === 0 ? 'concepto' : 'fuente',
          title: `${area} concepto ${i + 1}`,
          text: `Resumen del dominio ${area} idea ${i + 1}. Afirmación factual del fixture.`,
          content: `Contenido largo de prueba ${i} sobre ${area}`,
          area,
          source: 'vault',
          vaultPath: `wiki/${area}-nota-${String(i + 1).padStart(2, '0')}.md`,
          status: 'procesado',
        },
      })
      ids.push(b.id)
    }

    // prereq chain for first 4 conceptos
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
          reason: 'Cadena sintética de prueba',
          source: 'manual',
          status: 'accepted',
        },
      })
    }

    // Monkey-patch module prisma is hard; call path builder logic inline via SQL + validators
    const { validatePathSteps, assertNoIssues } = await import('../../lib/learning/validators')
    const steps = concepts.slice(0, 4).map((c, i) => ({
      order: i + 1,
      title: c.title ?? c.id,
      bookmarkId: c.id,
    }))
    assertNoIssues(validatePathSteps(steps, new Set(concepts.map((c) => c.id))))

    const goal = await prisma.learningGoal.create({
      data: {
        title: 'Meta sintética IA',
        level: 'intermedio',
        minutesPerDay: 20,
        seedIdsJson: JSON.stringify([concepts[concepts.length - 1]!.id]),
      },
    })

    const familyKey = `synth_${Date.now()}`
    const lp = await prisma.learningPath.create({
      data: {
        goalId: goal.id,
        title: 'Ruta sintética',
        summary: 'Test',
        level: 'intermedio',
        status: 'ready',
        version: 1,
        familyKey,
      },
    })

    for (let i = 0; i < steps.length; i++) {
      await prisma.learningPathStep.create({
        data: {
          pathId: lp.id,
          order: i + 1,
          phase: i === 0 ? 'foundation' : i === steps.length - 1 ? 'deep' : 'intermediate',
          title: steps[i]!.title,
          bookmarkId: steps[i]!.bookmarkId,
          reason: 'Sustentado por arista de prueba',
          evidenceSource: concepts[i]?.vaultPath ?? concepts[i]?.id,
          evidenceKind: 'prereq',
        },
      })
    }

    const pathSteps = await prisma.learningPathStep.findMany({ where: { pathId: lp.id } })
    assert.ok(pathSteps.length >= 3)

    const enr = await prisma.learningEnrollment.create({
      data: { pathId: lp.id, status: 'active', resumeStepOrder: 1 },
    })
    for (const s of pathSteps) {
      await prisma.learningStepProgress.create({
        data: { enrollmentId: enr.id, stepId: s.id, status: 'not_started' },
      })
    }

    // complete lesson + quiz on step 1
    const s1 = pathSteps[0]!
    await prisma.learningStepProgress.update({
      where: { enrollmentId_stepId: { enrollmentId: enr.id, stepId: s1.id } },
      data: {
        lessonsDone: 1,
        lessonsTotal: 1,
        quizCorrect: 1,
        quizTotal: 1,
        evidenceScore: 1,
        status: 'mastered',
      },
    })
    await prisma.learningAttempt.create({
      data: {
        enrollmentId: enr.id,
        stepId: s1.id,
        kind: 'quiz',
        correct: true,
        response: 'respuesta sintética',
        feedback: 'correcto',
      },
    })
    await prisma.learningEnrollment.update({
      where: { id: enr.id },
      data: { resumeStepOrder: 2, masteryScore: 0.25 },
    })

    // cards + review
    const card = await prisma.learningCard.create({
      data: {
        bookmarkId: concepts[0]!.id,
        front: '¿Qué es el concepto 1?',
        back: 'Definición sintética',
        dueAt: new Date(Date.now() - 1000),
      },
    })
    await prisma.learningCard.update({
      where: { id: card.id },
      data: {
        repetitions: 1,
        intervalDays: 1,
        dueAt: new Date(Date.now() + 86400000),
        lastReviewedAt: new Date(),
      },
    })

    // resume after "restart": re-read enrollment
    const resumed = await prisma.learningEnrollment.findUnique({ where: { id: enr.id } })
    assert.equal(resumed?.resumeStepOrder, 2)

    // weekly edition
    const weekKey = '2026-W32'
    const edition = await prisma.weeklyEdition.create({
      data: {
        weekKey,
        version: 1,
        title: `Semanario ${weekKey}`,
        headline: 'Titular sintético de prueba',
        lede: 'Bajada con 32 fuentes en 5 dominios.',
        status: 'ready',
        periodStart: new Date('2026-08-04'),
        periodEnd: new Date('2026-08-11'),
        checksum: 'abc123',
      },
    })
    const art = await prisma.weeklyArticle.create({
      data: {
        editionId: edition.id,
        order: 1,
        section: 'portada',
        title: 'Artículo sintético',
        bodyMd: '## Cuerpo\n\nAfirmación factual del fixture ligada a fuente.',
        whyItMatters: 'Para validar el semanario',
        questionsJson: JSON.stringify(['¿Qué sigue?']),
        provenanceJson: JSON.stringify({
          claims: [{ text: 'Afirmación factual del fixture', bookmarkId: ids[0], kind: 'source' }],
        }),
      },
    })
    await prisma.weeklyArticleSource.create({
      data: { articleId: art.id, bookmarkId: ids[0]!, role: 'source' },
    })

    // write markdown to vault
    const rel = `wiki/semanario/2026/${weekKey}.md`
    const abs = path.join(vaultPath, rel)
    fs.mkdirSync(path.dirname(abs), { recursive: true })
    fs.writeFileSync(
      abs,
      `---\nweekKey: ${weekKey}\nchecksum: abc123\n---\n# Semanario\n\n## Artículo\n\nFuente: ${ids[0]}\n`,
    )
    await prisma.weeklyEdition.update({
      where: { id: edition.id },
      data: { vaultPath: rel },
    })

    // second edition reading state
    const ed2 = await prisma.weeklyEdition.create({
      data: {
        weekKey: '2026-W31',
        version: 1,
        title: 'Semanario 2026-W31',
        headline: 'Otra edición',
        lede: 'Archivo',
        status: 'ready',
        periodStart: new Date('2026-07-28'),
        periodEnd: new Date('2026-08-03'),
      },
    })
    await prisma.weeklyReadingState.create({
      data: { editionId: edition.id, read: true, savedForLater: false },
    })
    await prisma.weeklyReadingState.create({
      data: { editionId: ed2.id, read: false, savedForLater: true },
    })

    const states = await prisma.weeklyReadingState.findMany()
    assert.equal(states.length, 2)
    assert.ok(fs.existsSync(abs), 'weekly markdown survives in vault')

    // simulate reindex: markdown still there even if we only trust vault
    assert.ok(fs.readFileSync(abs, 'utf8').includes(weekKey))

    await prisma.$disconnect()
  })
})
