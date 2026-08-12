/**
 * Midor startup SQLite migrator (0.1.7 → 0.1.8).
 *
 * Design (D2):
 * - Own SQL path — does NOT run `prisma migrate deploy` (legacy Siftly history).
 * - Idempotent: second run is a no-op when schema_version == TARGET.
 * - Backup + integrity verify before mutating a pre-0.1.8 DB.
 * - Recovery marker restores from backup if a previous run was interrupted.
 * - Transactional where SQLite allows (DDL + meta writes).
 *
 * Hook: call `ensureDatabaseMigrated()` from instrumentation / migrate-startup.
 */

import BetterSqlite3 from 'better-sqlite3'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'fs'
import { createHash } from 'crypto'
import path from 'path'
import {
  META_KEYS,
  META_TABLE,
  PRESERVE_TABLES,
  SCHEMA_VERSION_017,
  SCHEMA_VERSION_018,
  TARGET_SCHEMA_VERSION,
  type SchemaVersion,
} from './schema-versions'

export type MigrateStatus =
  | 'noop'
  | 'migrated'
  | 'bootstrapped'
  | 'recovered_then_migrated'
  | 'already_target'

export type MigrateReport = {
  status: MigrateStatus
  dbPath: string
  fromVersion: string | null
  toVersion: string
  backupPath: string | null
  before: Snapshot
  after: Snapshot
  integrityOk: boolean
  foreignKeyViolations: number
  durationMs: number
  notes: string[]
}

export type Snapshot = {
  schemaVersion: string | null
  counts: Record<string, number>
  /** sha256 of sorted "table:count" lines for stable compare */
  countsHash: string
  fileBytes: number | null
  fileSha256: string | null
}

export type MigrateOptions = {
  dbPath?: string
  /** Repo root for schema.full.sql resolution */
  repoRoot?: string
  /** App version string written to meta */
  appVersion?: string
  /** Quiet console */
  silent?: boolean
}

const RECOVERY_SUFFIX = '.migrate-in-progress.json'

function log(silent: boolean | undefined, msg: string) {
  if (!silent) console.info(`[migrator] ${msg}`)
}

export function resolveDbPath(explicit?: string): string {
  if (explicit) return path.resolve(explicit)
  const url = process.env.DATABASE_URL
  if (url) {
    const p = url.replace(/^file:/, '')
    return path.isAbsolute(p) ? p : path.resolve(process.cwd(), p)
  }
  return path.resolve(process.cwd(), 'prisma', 'dev.db')
}

export function resolveRepoRoot(explicit?: string): string {
  if (explicit) return path.resolve(explicit)
  return process.cwd()
}

function openDb(dbPath: string): BetterSqlite3.Database {
  mkdirSync(path.dirname(dbPath), { recursive: true })
  const db = new BetterSqlite3(dbPath)
  db.pragma('foreign_keys = ON')
  db.pragma('journal_mode = WAL')
  db.pragma('busy_timeout = 5000')
  return db
}

function tableExists(db: BetterSqlite3.Database, name: string): boolean {
  const row = db
    .prepare(
      `SELECT 1 AS ok FROM sqlite_master WHERE type IN ('table','view') AND name = ? LIMIT 1`,
    )
    .get(name) as { ok: number } | undefined
  return Boolean(row)
}

function columnNames(db: BetterSqlite3.Database, table: string): Set<string> {
  if (!tableExists(db, table)) return new Set()
  const rows = db.prepare(`PRAGMA table_info("${table}")`).all() as Array<{ name: string }>
  return new Set(rows.map((r) => r.name))
}

function indexExists(db: BetterSqlite3.Database, name: string): boolean {
  const row = db
    .prepare(`SELECT 1 AS ok FROM sqlite_master WHERE type='index' AND name = ? LIMIT 1`)
    .get(name) as { ok: number } | undefined
  return Boolean(row)
}

function ensureMetaTable(db: BetterSqlite3.Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS "${META_TABLE}" (
      "key" TEXT NOT NULL PRIMARY KEY,
      "value" TEXT NOT NULL
    );
  `)
}

function getMeta(db: BetterSqlite3.Database, key: string): string | null {
  if (!tableExists(db, META_TABLE)) return null
  const row = db
    .prepare(`SELECT value FROM "${META_TABLE}" WHERE key = ?`)
    .get(key) as { value: string } | undefined
  return row?.value ?? null
}

function setMeta(db: BetterSqlite3.Database, key: string, value: string): void {
  ensureMetaTable(db)
  db.prepare(
    `INSERT INTO "${META_TABLE}" ("key", "value") VALUES (?, ?)
     ON CONFLICT("key") DO UPDATE SET "value" = excluded."value"`,
  ).run(key, value)
}

function countTable(db: BetterSqlite3.Database, table: string): number {
  if (!tableExists(db, table)) return 0
  const row = db.prepare(`SELECT COUNT(*) AS c FROM "${table}"`).get() as { c: number }
  return Number(row.c) || 0
}

function snapshotCounts(db: BetterSqlite3.Database): Record<string, number> {
  const counts: Record<string, number> = {}
  for (const t of PRESERVE_TABLES) {
    counts[t] = countTable(db, t)
  }
  // Also track new 0.1.8 tables when present
  for (const t of [
    'WeeklyEdition',
    'LearningGoal',
    'LearningPath',
    'LearningPathStep',
    'LearningEnrollment',
    'XSyncJob',
  ]) {
    counts[t] = countTable(db, t)
  }
  return counts
}

function hashCounts(counts: Record<string, number>): string {
  const lines = Object.keys(counts)
    .sort()
    .map((k) => `${k}:${counts[k]}`)
    .join('\n')
  return createHash('sha256').update(lines).digest('hex')
}

function fileSha256(filePath: string): string | null {
  if (!existsSync(filePath)) return null
  const buf = readFileSync(filePath)
  return createHash('sha256').update(buf).digest('hex')
}

function takeSnapshot(db: BetterSqlite3.Database, dbPath: string): Snapshot {
  const counts = snapshotCounts(db)
  const st = existsSync(dbPath) ? statSync(dbPath) : null
  return {
    schemaVersion: getMeta(db, META_KEYS.schemaVersion),
    counts,
    countsHash: hashCounts(counts),
    fileBytes: st?.size ?? null,
    fileSha256: fileSha256(dbPath),
  }
}

function integrityCheck(db: BetterSqlite3.Database): { ok: boolean; detail: string } {
  const row = db.prepare('PRAGMA integrity_check').get() as { integrity_check: string }
  const detail = row?.integrity_check ?? 'unknown'
  return { ok: detail === 'ok', detail }
}

function foreignKeyViolations(db: BetterSqlite3.Database): number {
  const rows = db.prepare('PRAGMA foreign_key_check').all() as unknown[]
  return rows.length
}

/**
 * Detect logical schema version from structure when meta is missing.
 */
export function detectSchemaVersion(db: BetterSqlite3.Database): SchemaVersion | 'empty' | 'unknown' {
  if (!tableExists(db, 'Bookmark')) {
    const any = db
      .prepare(`SELECT COUNT(*) AS c FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'`)
      .get() as { c: number }
    if (!any.c) return 'empty'
    return 'unknown'
  }

  // 0.1.8 markers: LearningPath + WeeklyEdition + prereq status + wave2 cols
  const required018Tables = [
    'WeeklyEdition',
    'WeeklyArticle',
    'WeeklyArticleSource',
    'WeeklyReadingState',
    'LearningGoal',
    'LearningPath',
    'LearningPathStep',
    'LearningEnrollment',
    'LearningStepProgress',
    'LearningAttempt',
    'LearningEvent',
    'XSyncJob',
  ]
  const hasRequiredTables = required018Tables.every((table) => tableExists(db, table))
  const hasLearningPath = tableExists(db, 'LearningPath')
  const hasWeekly = tableExists(db, 'WeeklyEdition')
  const hasX = tableExists(db, 'XSyncJob')
  const peCols = columnNames(db, 'PrerequisiteEdge')
  const goalCols = columnNames(db, 'LearningGoal')
  const stepProgCols = columnNames(db, 'LearningStepProgress')
  const pathCols = columnNames(db, 'LearningPath')

  const hasPrereqProv = peCols.has('status')
  const hasWave2 =
    goalCols.has('purpose') &&
    pathCols.has('provenanceJson') &&
    stepProgCols.has('reflectionText') &&
    stepProgCols.has('lastDifficulty') &&
    stepProgCols.has('errorStreak') &&
    stepProgCols.has('hasApplication')

  const hasTargetIndexes = [
    'Bookmark_enrichedAt_idx',
    'Bookmark_readingStatus_idx',
    'Bookmark_reminderAt_idx',
    'Bookmark_sourceType_idx',
    'Bookmark_tweetCreatedAt_idx',
    'LearningCard_dueAt_idx',
    'LearningCurriculum_status_idx',
    'LearningEnrollment_pathId_key',
    'LearningLesson_curriculumId_order_key',
    'MediaItem_url_idx',
    'WikiLink_toId_idx',
    'WikiLink_toSlug_idx',
  ].every((name) => indexExists(db, name))

  if (
    hasRequiredTables &&
    hasLearningPath &&
    hasWeekly &&
    hasX &&
    hasPrereqProv &&
    hasWave2 &&
    hasTargetIndexes
  ) {
    return SCHEMA_VERSION_018
  }

  // Partial 0.1.8 (learning migration without wave2) still needs upgrade → treat as 0.1.7-ish
  if (!hasLearningPath && !hasWeekly) {
    return SCHEMA_VERSION_017
  }

  // Has some 0.1.8 tables but incomplete → still migrate (idempotent adds)
  if (hasLearningPath || hasWeekly || hasPrereqProv) {
    return SCHEMA_VERSION_017
  }

  return SCHEMA_VERSION_017
}

function addColumnIfMissing(
  db: BetterSqlite3.Database,
  table: string,
  column: string,
  ddlType: string,
): boolean {
  if (!tableExists(db, table)) return false
  const cols = columnNames(db, table)
  if (cols.has(column)) return false
  db.exec(`ALTER TABLE "${table}" ADD COLUMN "${column}" ${ddlType}`)
  return true
}

function createIndexIfMissing(db: BetterSqlite3.Database, name: string, sql: string): boolean {
  if (indexExists(db, name)) return false
  db.exec(sql)
  return true
}

/**
 * Additive SQL from prisma/migrations/20260811000000 + 000001, made idempotent.
 */
export function apply018Migrations(db: BetterSqlite3.Database): string[] {
  const notes: string[] = []

  const ensureIndex = (name: string, sql: string): void => {
    if (createIndexIfMissing(db, name, sql)) notes.push(name)
  }

  // Align indexes that were absent from the synthetic/legacy 0.1.7 layout but
  // are part of the current Prisma schema. The lesson index is also a data
  // invariant: duplicate lesson order must stop migration and preserve backup.
  for (const [table, name, sql] of [
    [
      'Bookmark',
      'Bookmark_enrichedAt_idx',
      `CREATE INDEX "Bookmark_enrichedAt_idx" ON "Bookmark"("enrichedAt")`,
    ],
    [
      'Bookmark',
      'Bookmark_readingStatus_idx',
      `CREATE INDEX "Bookmark_readingStatus_idx" ON "Bookmark"("readingStatus")`,
    ],
    [
      'Bookmark',
      'Bookmark_reminderAt_idx',
      `CREATE INDEX "Bookmark_reminderAt_idx" ON "Bookmark"("reminderAt")`,
    ],
    [
      'Bookmark',
      'Bookmark_sourceType_idx',
      `CREATE INDEX "Bookmark_sourceType_idx" ON "Bookmark"("sourceType")`,
    ],
    [
      'Bookmark',
      'Bookmark_tweetCreatedAt_idx',
      `CREATE INDEX "Bookmark_tweetCreatedAt_idx" ON "Bookmark"("tweetCreatedAt")`,
    ],
    [
      'LearningCard',
      'LearningCard_dueAt_idx',
      `CREATE INDEX "LearningCard_dueAt_idx" ON "LearningCard"("dueAt")`,
    ],
    [
      'LearningCurriculum',
      'LearningCurriculum_status_idx',
      `CREATE INDEX "LearningCurriculum_status_idx" ON "LearningCurriculum"("status")`,
    ],
    [
      'LearningLesson',
      'LearningLesson_curriculumId_order_key',
      `CREATE UNIQUE INDEX "LearningLesson_curriculumId_order_key" ON "LearningLesson"("curriculumId", "order")`,
    ],
    ['MediaItem', 'MediaItem_url_idx', `CREATE INDEX "MediaItem_url_idx" ON "MediaItem"("url")`],
    ['WikiLink', 'WikiLink_toId_idx', `CREATE INDEX "WikiLink_toId_idx" ON "WikiLink"("toId")`],
    ['WikiLink', 'WikiLink_toSlug_idx', `CREATE INDEX "WikiLink_toSlug_idx" ON "WikiLink"("toSlug")`],
  ] as const) {
    if (tableExists(db, table)) ensureIndex(name, sql)
  }

  // ── PrerequisiteEdge provenance ──────────────────────────────────────────
  if (tableExists(db, 'PrerequisiteEdge')) {
    if (addColumnIfMissing(db, 'PrerequisiteEdge', 'status', `TEXT NOT NULL DEFAULT 'accepted'`)) {
      notes.push('PrerequisiteEdge.status')
    }
    if (addColumnIfMissing(db, 'PrerequisiteEdge', 'provider', 'TEXT')) notes.push('PrerequisiteEdge.provider')
    if (addColumnIfMissing(db, 'PrerequisiteEdge', 'model', 'TEXT')) notes.push('PrerequisiteEdge.model')
    if (addColumnIfMissing(db, 'PrerequisiteEdge', 'version', 'TEXT')) notes.push('PrerequisiteEdge.version')
    if (addColumnIfMissing(db, 'PrerequisiteEdge', 'confidence', 'REAL')) {
      notes.push('PrerequisiteEdge.confidence')
    }
    ensureIndex(
      'PrerequisiteEdge_status_idx',
      `CREATE INDEX IF NOT EXISTS "PrerequisiteEdge_status_idx" ON "PrerequisiteEdge"("status")`,
    )
  }

  // ── Weekly ───────────────────────────────────────────────────────────────
  if (!tableExists(db, 'WeeklyEdition')) {
    db.exec(`
CREATE TABLE IF NOT EXISTS "WeeklyEdition" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "weekKey" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "number" INTEGER,
    "title" TEXT NOT NULL,
    "headline" TEXT NOT NULL,
    "lede" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ready',
    "periodStart" DATETIME NOT NULL,
    "periodEnd" DATETIME NOT NULL,
    "checksum" TEXT,
    "vaultPath" TEXT,
    "rawJson" TEXT,
    "generatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS "WeeklyEdition_weekKey_version_key" ON "WeeklyEdition"("weekKey", "version");
CREATE INDEX IF NOT EXISTS "WeeklyEdition_weekKey_idx" ON "WeeklyEdition"("weekKey");
CREATE INDEX IF NOT EXISTS "WeeklyEdition_status_idx" ON "WeeklyEdition"("status");
CREATE INDEX IF NOT EXISTS "WeeklyEdition_generatedAt_idx" ON "WeeklyEdition"("generatedAt");
`)
    notes.push('WeeklyEdition')
  }

  if (!tableExists(db, 'WeeklyArticle')) {
    db.exec(`
CREATE TABLE IF NOT EXISTS "WeeklyArticle" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "editionId" TEXT NOT NULL,
    "order" INTEGER NOT NULL,
    "section" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "dek" TEXT,
    "bodyMd" TEXT NOT NULL,
    "whyItMatters" TEXT,
    "questionsJson" TEXT,
    "provenanceJson" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "WeeklyArticle_editionId_fkey" FOREIGN KEY ("editionId") REFERENCES "WeeklyEdition" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "WeeklyArticle_editionId_idx" ON "WeeklyArticle"("editionId");
CREATE UNIQUE INDEX IF NOT EXISTS "WeeklyArticle_editionId_order_key" ON "WeeklyArticle"("editionId", "order");
`)
    notes.push('WeeklyArticle')
  }

  if (!tableExists(db, 'WeeklyArticleSource')) {
    db.exec(`
CREATE TABLE IF NOT EXISTS "WeeklyArticleSource" (
    "articleId" TEXT NOT NULL,
    "bookmarkId" TEXT NOT NULL,
    "role" TEXT NOT NULL DEFAULT 'source',
    PRIMARY KEY ("articleId", "bookmarkId"),
    CONSTRAINT "WeeklyArticleSource_articleId_fkey" FOREIGN KEY ("articleId") REFERENCES "WeeklyArticle" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "WeeklyArticleSource_bookmarkId_fkey" FOREIGN KEY ("bookmarkId") REFERENCES "Bookmark" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "WeeklyArticleSource_bookmarkId_idx" ON "WeeklyArticleSource"("bookmarkId");
`)
    notes.push('WeeklyArticleSource')
  }

  if (!tableExists(db, 'WeeklyReadingState')) {
    db.exec(`
CREATE TABLE IF NOT EXISTS "WeeklyReadingState" (
    "editionId" TEXT NOT NULL PRIMARY KEY,
    "read" BOOLEAN NOT NULL DEFAULT false,
    "savedForLater" BOOLEAN NOT NULL DEFAULT false,
    "scrollPct" REAL NOT NULL DEFAULT 0,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "WeeklyReadingState_editionId_fkey" FOREIGN KEY ("editionId") REFERENCES "WeeklyEdition" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
`)
    notes.push('WeeklyReadingState')
  }

  // ── Learning paths ───────────────────────────────────────────────────────
  if (!tableExists(db, 'LearningGoal')) {
    db.exec(`
CREATE TABLE IF NOT EXISTS "LearningGoal" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "purpose" TEXT,
    "horizonDays" INTEGER,
    "sourceMode" TEXT,
    "freeTextQuery" TEXT,
    "level" TEXT NOT NULL DEFAULT 'intermedio',
    "minutesPerDay" INTEGER NOT NULL DEFAULT 25,
    "status" TEXT NOT NULL DEFAULT 'active',
    "seedIdsJson" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);
CREATE INDEX IF NOT EXISTS "LearningGoal_status_idx" ON "LearningGoal"("status");
`)
    notes.push('LearningGoal')
  } else {
    // Wave2 columns on existing LearningGoal
    if (addColumnIfMissing(db, 'LearningGoal', 'purpose', 'TEXT')) notes.push('LearningGoal.purpose')
    if (addColumnIfMissing(db, 'LearningGoal', 'horizonDays', 'INTEGER')) {
      notes.push('LearningGoal.horizonDays')
    }
    if (addColumnIfMissing(db, 'LearningGoal', 'sourceMode', 'TEXT')) {
      notes.push('LearningGoal.sourceMode')
    }
    if (addColumnIfMissing(db, 'LearningGoal', 'freeTextQuery', 'TEXT')) {
      notes.push('LearningGoal.freeTextQuery')
    }
  }

  if (!tableExists(db, 'LearningPath')) {
    db.exec(`
CREATE TABLE IF NOT EXISTS "LearningPath" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "goalId" TEXT,
    "title" TEXT NOT NULL,
    "summary" TEXT,
    "level" TEXT NOT NULL DEFAULT 'intermedio',
    "status" TEXT NOT NULL DEFAULT 'draft',
    "version" INTEGER NOT NULL DEFAULT 1,
    "familyKey" TEXT NOT NULL,
    "minutesBudget" INTEGER,
    "vaultPath" TEXT,
    "rawJson" TEXT,
    "provenanceJson" TEXT,
    "errorMessage" TEXT,
    "provider" TEXT,
    "model" TEXT,
    "generatingSince" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "LearningPath_goalId_fkey" FOREIGN KEY ("goalId") REFERENCES "LearningGoal" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "LearningPath_familyKey_version_key" ON "LearningPath"("familyKey", "version");
CREATE INDEX IF NOT EXISTS "LearningPath_status_idx" ON "LearningPath"("status");
CREATE INDEX IF NOT EXISTS "LearningPath_goalId_idx" ON "LearningPath"("goalId");
CREATE INDEX IF NOT EXISTS "LearningPath_familyKey_idx" ON "LearningPath"("familyKey");
`)
    notes.push('LearningPath')
  } else if (addColumnIfMissing(db, 'LearningPath', 'provenanceJson', 'TEXT')) {
    notes.push('LearningPath.provenanceJson')
  }

  if (!tableExists(db, 'LearningPathStep')) {
    db.exec(`
CREATE TABLE IF NOT EXISTS "LearningPathStep" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "pathId" TEXT NOT NULL,
    "order" INTEGER NOT NULL,
    "phase" TEXT NOT NULL DEFAULT 'intermediate',
    "title" TEXT NOT NULL,
    "objective" TEXT,
    "bookmarkId" TEXT,
    "curriculumId" TEXT,
    "reason" TEXT,
    "evidenceSource" TEXT,
    "evidenceKind" TEXT,
    "estimatedMin" INTEGER NOT NULL DEFAULT 15,
    CONSTRAINT "LearningPathStep_pathId_fkey" FOREIGN KEY ("pathId") REFERENCES "LearningPath" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "LearningPathStep_bookmarkId_fkey" FOREIGN KEY ("bookmarkId") REFERENCES "Bookmark" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "LearningPathStep_pathId_order_key" ON "LearningPathStep"("pathId", "order");
CREATE INDEX IF NOT EXISTS "LearningPathStep_pathId_idx" ON "LearningPathStep"("pathId");
CREATE INDEX IF NOT EXISTS "LearningPathStep_bookmarkId_idx" ON "LearningPathStep"("bookmarkId");
`)
    notes.push('LearningPathStep')
  }

  if (!tableExists(db, 'LearningEnrollment')) {
    db.exec(`
CREATE TABLE IF NOT EXISTS "LearningEnrollment" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "pathId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'active',
    "resumeStepOrder" INTEGER NOT NULL DEFAULT 1,
    "lastUnitTab" TEXT,
    "masteryScore" REAL NOT NULL DEFAULT 0,
    "startedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    "completedAt" DATETIME,
    CONSTRAINT "LearningEnrollment_pathId_fkey" FOREIGN KEY ("pathId") REFERENCES "LearningPath" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "LearningEnrollment_status_idx" ON "LearningEnrollment"("status");
CREATE UNIQUE INDEX IF NOT EXISTS "LearningEnrollment_pathId_key" ON "LearningEnrollment"("pathId");
`)
    notes.push('LearningEnrollment')
  }
  ensureIndex(
    'LearningEnrollment_pathId_key',
    `CREATE UNIQUE INDEX "LearningEnrollment_pathId_key" ON "LearningEnrollment"("pathId")`,
  )
  if (indexExists(db, 'LearningEnrollment_pathId_idx')) {
    db.exec(`DROP INDEX "LearningEnrollment_pathId_idx"`)
    notes.push('drop:LearningEnrollment_pathId_idx')
  }

  if (!tableExists(db, 'LearningStepProgress')) {
    db.exec(`
CREATE TABLE IF NOT EXISTS "LearningStepProgress" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "enrollmentId" TEXT NOT NULL,
    "stepId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'not_started',
    "lessonsDone" INTEGER NOT NULL DEFAULT 0,
    "lessonsTotal" INTEGER NOT NULL DEFAULT 0,
    "quizCorrect" INTEGER NOT NULL DEFAULT 0,
    "quizTotal" INTEGER NOT NULL DEFAULT 0,
    "evidenceScore" REAL NOT NULL DEFAULT 0,
    "reflectionText" TEXT,
    "lastDifficulty" TEXT,
    "errorStreak" INTEGER NOT NULL DEFAULT 0,
    "hasApplication" BOOLEAN NOT NULL DEFAULT false,
    "lastActivityAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "LearningStepProgress_enrollmentId_fkey" FOREIGN KEY ("enrollmentId") REFERENCES "LearningEnrollment" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "LearningStepProgress_stepId_fkey" FOREIGN KEY ("stepId") REFERENCES "LearningPathStep" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "LearningStepProgress_enrollmentId_stepId_key" ON "LearningStepProgress"("enrollmentId", "stepId");
CREATE INDEX IF NOT EXISTS "LearningStepProgress_enrollmentId_idx" ON "LearningStepProgress"("enrollmentId");
CREATE INDEX IF NOT EXISTS "LearningStepProgress_stepId_idx" ON "LearningStepProgress"("stepId");
`)
    notes.push('LearningStepProgress')
  } else {
    if (addColumnIfMissing(db, 'LearningStepProgress', 'reflectionText', 'TEXT')) {
      notes.push('LearningStepProgress.reflectionText')
    }
    if (addColumnIfMissing(db, 'LearningStepProgress', 'lastDifficulty', 'TEXT')) {
      notes.push('LearningStepProgress.lastDifficulty')
    }
    if (addColumnIfMissing(db, 'LearningStepProgress', 'errorStreak', 'INTEGER NOT NULL DEFAULT 0')) {
      notes.push('LearningStepProgress.errorStreak')
    }
    if (addColumnIfMissing(db, 'LearningStepProgress', 'hasApplication', 'BOOLEAN NOT NULL DEFAULT false')) {
      notes.push('LearningStepProgress.hasApplication')
    }
  }

  if (!tableExists(db, 'LearningAttempt')) {
    db.exec(`
CREATE TABLE IF NOT EXISTS "LearningAttempt" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "enrollmentId" TEXT NOT NULL,
    "stepId" TEXT,
    "kind" TEXT NOT NULL,
    "targetId" TEXT,
    "correct" BOOLEAN,
    "response" TEXT,
    "feedback" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "LearningAttempt_enrollmentId_fkey" FOREIGN KEY ("enrollmentId") REFERENCES "LearningEnrollment" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "LearningAttempt_enrollmentId_createdAt_idx" ON "LearningAttempt"("enrollmentId", "createdAt");
`)
    notes.push('LearningAttempt')
  }

  if (!tableExists(db, 'LearningEvent')) {
    db.exec(`
CREATE TABLE IF NOT EXISTS "LearningEvent" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "pathId" TEXT,
    "kind" TEXT NOT NULL,
    "payload" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "LearningEvent_pathId_fkey" FOREIGN KEY ("pathId") REFERENCES "LearningPath" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "LearningEvent_pathId_createdAt_idx" ON "LearningEvent"("pathId", "createdAt");
CREATE INDEX IF NOT EXISTS "LearningEvent_kind_idx" ON "LearningEvent"("kind");
`)
    notes.push('LearningEvent')
  }

  if (!tableExists(db, 'XSyncJob')) {
    db.exec(`
CREATE TABLE IF NOT EXISTS "XSyncJob" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "kind" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "windowDays" INTEGER NOT NULL DEFAULT 7,
    "cursor" TEXT,
    "cutoffAt" DATETIME,
    "found" INTEGER NOT NULL DEFAULT 0,
    "created" INTEGER NOT NULL DEFAULT 0,
    "duplicated" INTEGER NOT NULL DEFAULT 0,
    "updated" INTEGER NOT NULL DEFAULT 0,
    "inaccessible" INTEGER NOT NULL DEFAULT 0,
    "errors" INTEGER NOT NULL DEFAULT 0,
    "errorMessage" TEXT,
    "estimateReads" INTEGER,
    "cancelRequested" BOOLEAN NOT NULL DEFAULT false,
    "startedAt" DATETIME,
    "finishedAt" DATETIME,
    "rawMeta" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);
CREATE INDEX IF NOT EXISTS "XSyncJob_status_idx" ON "XSyncJob"("status");
CREATE INDEX IF NOT EXISTS "XSyncJob_kind_idx" ON "XSyncJob"("kind");
`)
    notes.push('XSyncJob')
  }

  return notes
}

/**
 * Bootstrap empty DB from prisma/schema.full.sql (reproducible 0.1.8 template).
 */
export function bootstrapFromFullSchema(
  db: BetterSqlite3.Database,
  repoRoot: string,
): void {
  const sqlPath = path.join(repoRoot, 'prisma', 'schema.full.sql')
  if (!existsSync(sqlPath)) {
    throw new Error(`Missing ${sqlPath} — cannot bootstrap clean 0.1.8 schema`)
  }
  const sql = readFileSync(sqlPath, 'utf8')
  db.exec(sql)
  // schema.full.sql already includes wave2 columns; ensure meta
  ensureMetaTable(db)
}

export type RecoveryMarker = {
  dbPath: string
  backupPath: string
  startedAt: string
  fromVersion: string | null
  toVersion: string
}

function recoveryMarkerPath(dbPath: string): string {
  return dbPath + RECOVERY_SUFFIX
}

function writeRecoveryMarker(marker: RecoveryMarker): void {
  writeFileSync(recoveryMarkerPath(marker.dbPath), JSON.stringify(marker, null, 2), 'utf8')
}

function readRecoveryMarker(dbPath: string): RecoveryMarker | null {
  const p = recoveryMarkerPath(dbPath)
  if (!existsSync(p)) return null
  try {
    const value = JSON.parse(readFileSync(p, 'utf8')) as Partial<RecoveryMarker> | null
    if (
      !value ||
      typeof value.dbPath !== 'string' ||
      typeof value.backupPath !== 'string' ||
      typeof value.startedAt !== 'string' ||
      (typeof value.fromVersion !== 'string' && value.fromVersion !== null) ||
      typeof value.toVersion !== 'string'
    ) {
      return null
    }
    return value as RecoveryMarker
  } catch {
    return null
  }
}

function clearRecoveryMarker(dbPath: string): void {
  rmSync(recoveryMarkerPath(dbPath), { force: true })
}

/**
 * Verifiable backup: consistent SQLite snapshot + integrity_check + size > 0.
 */
export function createVerifiedBackup(dbPath: string, label = 'pre-0.1.8'): string {
  if (!existsSync(dbPath)) {
    throw new Error(`Cannot backup missing DB: ${dbPath}`)
  }
  const ts = new Date().toISOString().replace(/[:.]/g, '-')
  const backupPath = `${dbPath}.${label}.${ts}.bak`
  const source = new BetterSqlite3(dbPath)
  try {
    source.pragma('busy_timeout = 5000')
    // VACUUM INTO creates one consistent, self-contained snapshot including
    // committed WAL content. A plain file copy can silently omit WAL rows.
    const escapedBackupPath = backupPath.replaceAll("'", "''")
    source.exec(`VACUUM INTO '${escapedBackupPath}'`)
  } finally {
    source.close()
  }

  if (!existsSync(backupPath) || statSync(backupPath).size === 0) {
    throw new Error(`Backup verification failed (empty): ${backupPath}`)
  }

  const check = new BetterSqlite3(backupPath, { readonly: true })
  try {
    const ic = integrityCheck(check)
    if (!ic.ok) {
      throw new Error(`Backup integrity_check failed: ${ic.detail}`)
    }
  } finally {
    check.close()
  }

  return backupPath
}

/**
 * Restore DB file from backup (used on interrupted migration).
 */
export function restoreFromBackup(dbPath: string, backupPath: string): void {
  if (!existsSync(backupPath)) {
    throw new Error(`Backup missing for restore: ${backupPath}`)
  }

  // Validate a temporary copy before replacing the live database. If a backup
  // was truncated or corrupted after creation, recovery must leave the live DB
  // untouched instead of replacing it with an unusable file.
  const restoreCandidate = `${dbPath}.restore-${process.pid}-${Date.now()}.tmp`
  copyFileSync(backupPath, restoreCandidate)
  try {
    const verify = new BetterSqlite3(restoreCandidate, { readonly: true })
    try {
      const ic = integrityCheck(verify)
      if (!ic.ok) throw new Error(`Backup integrity_check failed before restore: ${ic.detail}`)
    } finally {
      verify.close()
    }

    for (const p of [dbPath + '-wal', dbPath + '-shm']) {
      rmSync(p, { force: true })
    }
    renameSync(restoreCandidate, dbPath)
  } finally {
    rmSync(restoreCandidate, { force: true })
  }

  const verify = new BetterSqlite3(dbPath)
  try {
    const ic = integrityCheck(verify)
    if (!ic.ok) throw new Error(`Restored DB integrity_check failed: ${ic.detail}`)
  } finally {
    verify.close()
  }
}

/**
 * Create a clean empty 0.1.8 SQLite file (no personal data).
 * Used by desktop packaging instead of shipping missing prisma/empty.db.
 */
export function createEmptyDb018(destPath: string, repoRoot?: string): void {
  const root = resolveRepoRoot(repoRoot)
  mkdirSync(path.dirname(destPath), { recursive: true })
  rmSync(destPath, { force: true })
  rmSync(destPath + '-wal', { force: true })
  rmSync(destPath + '-shm', { force: true })

  const db = openDb(destPath)
  try {
    bootstrapFromFullSchema(db, root)
    // schema.full may not include wave2 if outdated — apply additive anyway
    apply018Migrations(db)
    if (detectSchemaVersion(db) !== TARGET_SCHEMA_VERSION) {
      throw new Error('empty.db structural validation failed: incomplete 0.1.8 schema')
    }
    ensureMetaTable(db)
    setMeta(db, META_KEYS.schemaVersion, SCHEMA_VERSION_018)
    setMeta(db, META_KEYS.migratedAt, new Date().toISOString())
    setMeta(db, META_KEYS.appVersion, SCHEMA_VERSION_018)
    const ic = integrityCheck(db)
    if (!ic.ok) throw new Error(`empty.db integrity_check failed: ${ic.detail}`)
    const fk = foreignKeyViolations(db)
    if (fk > 0) throw new Error(`empty.db foreign_key_check violations: ${fk}`)
    db.pragma('wal_checkpoint(TRUNCATE)')
  } finally {
    db.close()
  }
}

/**
 * Main entry: ensure DB is at TARGET_SCHEMA_VERSION.
 */
export function migrateDatabase(options: MigrateOptions = {}): MigrateReport {
  const started = Date.now()
  const dbPath = resolveDbPath(options.dbPath)
  const repoRoot = resolveRepoRoot(options.repoRoot)
  const notes: string[] = []
  let status: MigrateStatus = 'noop'
  let backupPath: string | null = null
  let fromVersion: string | null = null
  let before: Snapshot = {
    schemaVersion: null,
    counts: {},
    countsHash: hashCounts({}),
    fileBytes: null,
    fileSha256: null,
  }
  let recovered = false

  // ── Recovery from interrupted previous run ───────────────────────────────
  const markerFile = recoveryMarkerPath(dbPath)
  const marker = readRecoveryMarker(dbPath)
  if (existsSync(markerFile) && !marker) {
    throw new Error(`Unreadable recovery marker: ${markerFile}`)
  }
  if (marker && path.resolve(marker.dbPath) !== dbPath) {
    throw new Error(`Recovery marker DB mismatch: ${marker.dbPath}`)
  }
  if (marker && marker.toVersion !== TARGET_SCHEMA_VERSION) {
    throw new Error(`Unsupported recovery target: ${marker.toVersion}`)
  }
  if (
    marker &&
    (!path.resolve(marker.backupPath).startsWith(`${dbPath}.pre-0.1.8.`) ||
      !marker.backupPath.endsWith('.bak'))
  ) {
    throw new Error(`Recovery backup does not belong to database: ${marker.backupPath}`)
  }
  if (marker?.backupPath && existsSync(marker.backupPath)) {
    log(options.silent, `recovery marker found → restore ${marker.backupPath}`)
    restoreFromBackup(dbPath, marker.backupPath)
    clearRecoveryMarker(dbPath)
    notes.push(`recovered_from_backup:${marker.backupPath}`)
    recovered = true
  } else if (marker) {
    throw new Error(`Recovery backup missing: ${marker.backupPath}`)
  }

  const dbExists = existsSync(dbPath)
  const db = openDb(dbPath)

  try {
    before = takeSnapshot(db, dbPath)
    const detected = detectSchemaVersion(db)
    if (
      before.schemaVersion &&
      before.schemaVersion !== SCHEMA_VERSION_017 &&
      before.schemaVersion !== SCHEMA_VERSION_018
    ) {
      throw new Error(`Unsupported schema version: ${before.schemaVersion}`)
    }
    if (detected === 'unknown') {
      throw new Error('Unsupported database schema: expected Midor 0.1.7 or an empty database')
    }
    fromVersion =
      before.schemaVersion ??
      (detected === 'empty' ? null : detected)

    if (detected === TARGET_SCHEMA_VERSION || before.schemaVersion === TARGET_SCHEMA_VERSION) {
      // Confirm structure is complete even if meta says 0.1.8
      const again = detectSchemaVersion(db)
      if (again === TARGET_SCHEMA_VERSION) {
        // Ensure meta is written
        ensureMetaTable(db)
        if (getMeta(db, META_KEYS.schemaVersion) !== TARGET_SCHEMA_VERSION) {
          setMeta(db, META_KEYS.schemaVersion, TARGET_SCHEMA_VERSION)
        }
        const ic = integrityCheck(db)
        const fk = foreignKeyViolations(db)
        const after = takeSnapshot(db, dbPath)
        return {
          status: recovered ? 'recovered_then_migrated' : 'already_target',
          dbPath,
          fromVersion: fromVersion ?? TARGET_SCHEMA_VERSION,
          toVersion: TARGET_SCHEMA_VERSION,
          backupPath: null,
          before,
          after,
          integrityOk: ic.ok,
          foreignKeyViolations: fk,
          durationMs: Date.now() - started,
          notes: [...notes, 'no-op: already at target'],
        }
      }
    }

    // ── Empty DB: bootstrap full schema ────────────────────────────────────
    if (detected === 'empty' || !dbExists || !tableExists(db, 'Bookmark')) {
      log(options.silent, 'empty DB → bootstrap schema.full.sql @ 0.1.8')
      bootstrapFromFullSchema(db, repoRoot)
      apply018Migrations(db)
      ensureMetaTable(db)
      setMeta(db, META_KEYS.schemaVersion, TARGET_SCHEMA_VERSION)
      setMeta(db, META_KEYS.migratedAt, new Date().toISOString())
      if (options.appVersion) setMeta(db, META_KEYS.appVersion, options.appVersion)
      status = 'bootstrapped'
      notes.push('bootstrapped_from_schema.full.sql')
    } else {
      // ── Existing pre-target: backup then migrate ─────────────────────────
      db.close()
      // better-sqlite3 must not hold the file while we copy
      backupPath = createVerifiedBackup(dbPath)
      notes.push(`backup:${backupPath}`)
      writeRecoveryMarker({
        dbPath,
        backupPath,
        startedAt: new Date().toISOString(),
        fromVersion,
        toVersion: TARGET_SCHEMA_VERSION,
      })

      const db2 = openDb(dbPath)
      try {
        // Prefer a single transaction for meta + as much DDL as SQLite allows
        const applyNotes = db2.transaction(() => {
          const n = apply018Migrations(db2)
          ensureMetaTable(db2)
          setMeta(db2, META_KEYS.schemaVersion, TARGET_SCHEMA_VERSION)
          setMeta(db2, META_KEYS.migratedAt, new Date().toISOString())
          setMeta(db2, META_KEYS.migrationFrom, fromVersion ?? SCHEMA_VERSION_017)
          if (backupPath) setMeta(db2, META_KEYS.lastBackup, backupPath)
          if (options.appVersion) setMeta(db2, META_KEYS.appVersion, options.appVersion)
          return n
        })()
        notes.push(...applyNotes.map((n) => `applied:${n}`))

        if (detectSchemaVersion(db2) !== TARGET_SCHEMA_VERSION) {
          if (backupPath) {
            db2.close()
            restoreFromBackup(dbPath, backupPath)
            clearRecoveryMarker(dbPath)
          }
          throw new Error('Post-migration structural validation failed: incomplete 0.1.8 schema')
        }

        // integrity on same connection
        const ic = integrityCheck(db2)
        const fk = foreignKeyViolations(db2)
        if (!ic.ok) {
          if (backupPath) {
            db2.close()
            restoreFromBackup(dbPath, backupPath)
            clearRecoveryMarker(dbPath)
          }
          throw new Error(`Post-migration integrity_check failed: ${ic.detail}`)
        }
        if (fk > 0) {
          if (backupPath) {
            db2.close()
            restoreFromBackup(dbPath, backupPath)
            clearRecoveryMarker(dbPath)
          }
          throw new Error(`Post-migration foreign_key_check violations: ${fk}`)
        }

        const after = takeSnapshot(db2, dbPath)
        // Preserve user data: counts for PRESERVE_TABLES must match
        for (const t of PRESERVE_TABLES) {
          const b = before.counts[t] ?? 0
          const a = after.counts[t] ?? 0
          if (b !== a) {
            if (backupPath) {
              db2.close()
              restoreFromBackup(dbPath, backupPath)
              clearRecoveryMarker(dbPath)
            }
            throw new Error(`Preserve check failed for ${t}: before=${b} after=${a}`)
          }
        }

        clearRecoveryMarker(dbPath)
        status = recovered ? 'recovered_then_migrated' : 'migrated'

        return {
          status,
          dbPath,
          fromVersion,
          toVersion: TARGET_SCHEMA_VERSION,
          backupPath,
          before,
          after,
          integrityOk: true,
          foreignKeyViolations: 0,
          durationMs: Date.now() - started,
          notes,
        }
      } finally {
        try {
          if (db2.open) db2.close()
        } catch {
          /* already closed before restore */
        }
      }
    }

    // Bootstrap path: verify + return
    const ic = integrityCheck(db)
    const fk = foreignKeyViolations(db)
    if (detectSchemaVersion(db) !== TARGET_SCHEMA_VERSION) {
      throw new Error('Bootstrap structural validation failed: incomplete 0.1.8 schema')
    }
    if (!ic.ok) throw new Error(`Bootstrap integrity_check failed: ${ic.detail}`)
    const after = takeSnapshot(db, dbPath)
    return {
      status,
      dbPath,
      fromVersion,
      toVersion: TARGET_SCHEMA_VERSION,
      backupPath,
      before,
      after,
      integrityOk: ic.ok,
      foreignKeyViolations: fk,
      durationMs: Date.now() - started,
      notes,
    }
  } finally {
    try {
      if (db.open) db.close()
    } catch {
      /* already closed */
    }
  }
}

/**
 * Safe wrapper for app boot: never throws into Next if MIDOR_SKIP_MIGRATE=1.
 * Throws on real migration failure (caller may catch and log).
 */
export async function ensureDatabaseMigrated(
  options: MigrateOptions = {},
): Promise<MigrateReport | null> {
  if (process.env.MIDOR_SKIP_MIGRATE === '1') {
    return null
  }
  return migrateDatabase(options)
}
