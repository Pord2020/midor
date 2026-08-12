import { BeforeAll, AfterAll, Before } from '@cucumber/cucumber'
import { cleanupGherkinEnv, gherkinPaths } from './env-bootstrap'
import type { MidorWorld } from './world'

/** Shared seed of nodes + prereq chain (once per process). */
let seeded = false

BeforeAll({ timeout: 120_000 }, async function () {
  // Dynamic import AFTER env-bootstrap set DATABASE_URL
  const { PrismaClient } = await import('../../../app/generated/prisma/client')
  const { PrismaBetterSqlite3 } = await import('@prisma/adapter-better-sqlite3')
  const adapter = new PrismaBetterSqlite3({ url: `file:${gherkinPaths.dbPath}` })
  const prisma = new PrismaClient({ adapter })

  if (!seeded) {
    const domains = ['ia', 'sistemas', 'educacion', 'producto', 'historia']
    const fixtureIndexedAt = new Date('2026-07-01T12:00:00.000Z')
    for (let i = 0; i < 36; i++) {
      const area = domains[i % domains.length]!
      await prisma.bookmark.create({
        data: {
          sourceId: `wiki/${area}-nota-${String(i + 1).padStart(2, '0')}.md`,
          sourceType: i % 3 === 0 ? 'concepto' : 'fuente',
          title: `${area} concepto ${i + 1}`,
          text: `Resumen del dominio ${area} idea ${i + 1}. recuperación aumentada sistemas. Afirmación factual del fixture.`,
          content: `Contenido ${i} ${area}`,
          area,
          source: 'vault',
          vaultPath: `wiki/${area}-nota-${String(i + 1).padStart(2, '0')}.md`,
          status: 'procesado',
          importedAt: fixtureIndexedAt,
          updatedAt: fixtureIndexedAt,
        },
      })
    }

    const concepts = await prisma.bookmark.findMany({
      where: { sourceType: 'concepto' },
      take: 6,
      orderBy: { title: 'asc' },
    })
    for (let i = 1; i < Math.min(4, concepts.length); i++) {
      await prisma.prerequisiteEdge.create({
        data: {
          topicId: concepts[i]!.id,
          prerequisiteId: concepts[i - 1]!.id,
          strength: 'hard',
          reason: 'cadena gherkin sintética',
          source: 'manual',
          status: 'accepted',
        },
      })
    }
    seeded = true
  }

  await prisma.$disconnect()
})

Before(function (this: MidorWorld) {
  this.resetScenarioState()
})

AfterAll(function () {
  cleanupGherkinEnv()
})
