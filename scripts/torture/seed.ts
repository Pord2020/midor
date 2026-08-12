/**
 * Bulk seed for torture scale. Uses better-sqlite3 transactions (fast).
 */
import type Database from 'better-sqlite3'
import type { ScaleConfig } from './config'
import { tortureId } from './env'

const DOMAINS = ['ia', 'sistemas', 'educacion', 'producto', 'historia'] as const

export type SeedStats = {
  bookmarks: number
  cards: number
  paths: number
  weeklies: number
  enrollments: number
  durationMs: number
}

export function seedScale(db: Database.Database, cfg: ScaleConfig): SeedStats {
  const t0 = performance.now()
  const now = new Date().toISOString()

  const insertBm = db.prepare(`
    INSERT INTO "Bookmark" (
      "id","sourceId","sourceType","title","content","text","area","source",
      "vaultPath","status","importedAt","updatedAt"
    ) VALUES (
      @id,@sourceId,@sourceType,@title,@content,@text,@area,'vault',
      @vaultPath,'procesado',@now,@now
    )
  `)

  const insertCard = db.prepare(`
    INSERT INTO "LearningCard" (
      "id","bookmarkId","front","back","cardType","easeFactor","intervalDays",
      "repetitions","dueAt","createdAt","source"
    ) VALUES (
      @id,@bookmarkId,@front,@back,'qa',2.5,0,0,@now,@now,'manual'
    )
  `)

  const insertGoal = db.prepare(`
    INSERT INTO "LearningGoal" (
      "id","title","level","minutesPerDay","status","seedIdsJson","createdAt","updatedAt"
    ) VALUES (
      @id,@title,'intermedio',20,'active',@seedIds,@now,@now
    )
  `)

  const insertPath = db.prepare(`
    INSERT INTO "LearningPath" (
      "id","goalId","title","summary","level","status","version","familyKey",
      "createdAt","updatedAt"
    ) VALUES (
      @id,@goalId,@title,@summary,'intermedio','ready',@version,@familyKey,@now,@now
    )
  `)

  const insertStep = db.prepare(`
    INSERT INTO "LearningPathStep" (
      "id","pathId","order","phase","title","bookmarkId","reason","evidenceKind","estimatedMin"
    ) VALUES (
      @id,@pathId,@order,@phase,@title,@bookmarkId,'seed torture','manual',15
    )
  `)

  const insertEnr = db.prepare(`
    INSERT INTO "LearningEnrollment" (
      "id","pathId","status","resumeStepOrder","masteryScore","startedAt","updatedAt"
    ) VALUES (
      @id,@pathId,'active',1,0,@now,@now
    )
  `)

  const insertProg = db.prepare(`
    INSERT INTO "LearningStepProgress" (
      "id","enrollmentId","stepId","status","lessonsDone","lessonsTotal",
      "quizCorrect","quizTotal","evidenceScore","errorStreak","lastActivityAt"
    ) VALUES (
      @id,@enrollmentId,@stepId,'not_started',0,0,0,0,0,0,@now
    )
  `)

  const insertWeekly = db.prepare(`
    INSERT INTO "WeeklyEdition" (
      "id","weekKey","version","title","headline","lede","status",
      "periodStart","periodEnd","generatedAt","createdAt","updatedAt"
    ) VALUES (
      @id,@weekKey,@version,@title,@headline,@lede,'ready',
      @periodStart,@periodEnd,@now,@now,@now
    )
  `)

  const insertArticle = db.prepare(`
    INSERT INTO "WeeklyArticle" (
      "id","editionId","order","section","title","bodyMd","createdAt"
    ) VALUES (
      @id,@editionId,@order,@section,@title,@bodyMd,@now
    )
  `)

  let enrollments = 0
  db.exec('BEGIN')
  try {
    // ── Bookmarks ──────────────────────────────────────────────
    const bookmarkIds: string[] = []
    const batchBm = db.transaction((n: number) => {
      for (let i = 0; i < n; i++) {
        const id = tortureId('bm')
        const area = DOMAINS[i % DOMAINS.length]!
        const sourceType = i % 3 === 0 ? 'concepto' : 'fuente'
        const slug = `wiki/${area}-tort-${String(i + 1).padStart(6, '0')}.md`
        insertBm.run({
          id,
          sourceId: slug,
          sourceType,
          title: `${area} torture ${i + 1}`,
          content: `Contenido largo torture ${i} dominio ${area}. `.repeat(3),
          text: `Resumen ${area} idea ${i + 1}. Afirmación factual del fixture torture.`,
          area,
          vaultPath: slug,
          now,
        })
        bookmarkIds.push(id)
      }
    })
    batchBm(cfg.bookmarks)

    // ── Cards (subset of bookmarks) ────────────────────────────
    const cardN = Math.min(cfg.cards, bookmarkIds.length)
    const batchCards = db.transaction((n: number) => {
      for (let i = 0; i < n; i++) {
        insertCard.run({
          id: tortureId('card'),
          bookmarkId: bookmarkIds[i % bookmarkIds.length]!,
          front: `Pregunta torture ${i + 1}?`,
          back: `Respuesta torture ${i + 1}`,
          now,
        })
      }
    })
    batchCards(cardN)

    // ── Paths with 3–5 steps + enrollment ──────────────────────
    const batchPaths = db.transaction((n: number) => {
      for (let i = 0; i < n; i++) {
        const goalId = tortureId('goal')
        const pathId = tortureId('path')
        const familyKey = `tort_family_${i}`
        const seedBm = bookmarkIds[i % bookmarkIds.length]!
        insertGoal.run({
          id: goalId,
          title: `Meta torture ${i + 1}`,
          seedIds: JSON.stringify([seedBm]),
          now,
        })
        insertPath.run({
          id: pathId,
          goalId,
          title: `Ruta torture ${i + 1}`,
          summary: 'Ruta sintética de resiliencia',
          version: 1,
          familyKey,
          now,
        })
        const stepCount = 3 + (i % 3)
        const stepIds: string[] = []
        for (let s = 0; s < stepCount; s++) {
          const stepId = tortureId('step')
          stepIds.push(stepId)
          const bm = bookmarkIds[(i + s) % bookmarkIds.length]!
          insertStep.run({
            id: stepId,
            pathId,
            order: s + 1,
            phase: s === 0 ? 'foundation' : s === stepCount - 1 ? 'deep' : 'intermediate',
            title: `Paso ${s + 1} ruta ${i + 1}`,
            bookmarkId: bm,
          })
        }
        const enrId = tortureId('enr')
        insertEnr.run({ id: enrId, pathId, now })
        enrollments++
        for (const stepId of stepIds) {
          insertProg.run({
            id: tortureId('prog'),
            enrollmentId: enrId,
            stepId,
            now,
          })
        }
      }
    })
    batchPaths(cfg.paths)

    // ── Weeklies ───────────────────────────────────────────────
    const batchWeek = db.transaction((n: number) => {
      for (let i = 0; i < n; i++) {
        // Spread across ISO weeks of 2025–2026
        const week = (i % 52) + 1
        const year = i < 52 ? 2025 : 2026
        const weekKey = `${year}-W${String(week).padStart(2, '0')}`
        const id = tortureId('wk')
        // period: rough Monday of that week (not perfect ISO, only seed data)
        const periodStart = `${year}-01-01T00:00:00.000Z`
        const periodEnd = `${year}-12-31T23:59:59.999Z`
        insertWeekly.run({
          id,
          weekKey,
          version: 1,
          title: `Semanario ${weekKey}`,
          headline: `Titular torture ${weekKey}`,
          lede: `Lede sintético edición ${i + 1}`,
          periodStart,
          periodEnd,
          now,
        })
        for (let a = 0; a < 3; a++) {
          insertArticle.run({
            id: tortureId('art'),
            editionId: id,
            order: a + 1,
            section: a === 0 ? 'portada' : a === 1 ? 'panorama' : 'archivo',
            title: `Artículo ${a + 1} ${weekKey}`,
            bodyMd: `Cuerpo sintético del artículo ${a + 1}.\n`,
            now,
          })
        }
      }
    })
    batchWeek(cfg.weeklies)

    db.exec('COMMIT')
  } catch (e) {
    db.exec('ROLLBACK')
    throw e
  }

  return {
    bookmarks: cfg.bookmarks,
    cards: Math.min(cfg.cards, cfg.bookmarks),
    paths: cfg.paths,
    weeklies: cfg.weeklies,
    enrollments,
    durationMs: performance.now() - t0,
  }
}

/** Count rows helper */
export function countTable(db: Database.Database, table: string): number {
  const row = db.prepare(`SELECT COUNT(*) AS c FROM "${table}"`).get() as { c: number }
  return row.c
}
