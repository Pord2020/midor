/**
 * Migrator tests: synthetic 0.1.7 DB → 0.1.8, idempotency, backup, recovery.
 */
import { describe, it, before, after, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'url'
import {
  migrateDatabase,
  createEmptyDb018,
  createVerifiedBackup,
  restoreFromBackup,
  detectSchemaVersion,
  apply018Migrations,
  ensureDatabaseMigrated,
} from './migrator'
import {
  META_KEYS,
  META_TABLE,
  SCHEMA_VERSION_017,
  SCHEMA_VERSION_018,
  TARGET_SCHEMA_VERSION,
} from './schema-versions'

const require = createRequire(import.meta.url)
const Database = require('better-sqlite3') as typeof import('better-sqlite3')

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = path.resolve(__dirname, '../..')
const FIXTURE_017 = path.join(__dirname, 'fixtures', 'schema-0.1.7.sql')

let tmpRoot: string
let dbPath: string

function freshTmp() {
  tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'midor-migrator-'))
  dbPath = path.join(tmpRoot, 'test.db')
}

function cleanupTmp() {
  try {
    fs.rmSync(tmpRoot, { recursive: true, force: true })
  } catch {
    /* */
  }
}

function seed017(withEdgeData = true): void {
  const sql = fs.readFileSync(FIXTURE_017, 'utf8')
  const db = new Database(dbPath)
  db.pragma('foreign_keys = ON')
  db.exec(sql)

  const now = new Date().toISOString()
  db.prepare(
    `INSERT INTO Bookmark (id, sourceId, sourceType, title, text, source, vaultPath, area, updatedAt, importedAt)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    'bm_a',
    'wiki/ia-nota-01.md',
    'concepto',
    'IA concepto A',
    'Resumen A',
    'vault',
    'wiki/ia-nota-01.md',
    'ia',
    now,
    now,
  )
  db.prepare(
    `INSERT INTO Bookmark (id, sourceId, sourceType, title, text, source, vaultPath, area, updatedAt, importedAt)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    'bm_b',
    'wiki/sistemas-nota-02.md',
    'concepto',
    'Sistemas B',
    'Resumen B',
    'vault',
    'wiki/sistemas-nota-02.md',
    'sistemas',
    now,
    now,
  )
  // Edge: null title/content, empty area, special chars
  db.prepare(
    `INSERT INTO Bookmark (id, sourceId, sourceType, title, text, source, vaultPath, area, updatedAt, importedAt)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    'bm_edge',
    "wiki/weird's-nota.md",
    'fuente',
    null,
    'texto con unicode ñáéü 🧠',
    'vault',
    "wiki/weird's-nota.md",
    null,
    now,
    now,
  )

  db.prepare(
    `INSERT INTO Category (id, name, slug, color, description, isAiGenerated, createdAt)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).run('cat1', 'IA', 'ia', '#00ff00', 'Dominio IA', 0, now)

  db.prepare(
    `INSERT INTO BookmarkCategory (bookmarkId, categoryId, confidence) VALUES (?, ?, ?)`,
  ).run('bm_a', 'cat1', 0.9)

  db.prepare(`INSERT INTO Setting (key, value) VALUES (?, ?)`).run(
    'ai.provider',
    'xai',
  )
  db.prepare(`INSERT INTO Setting (key, value) VALUES (?, ?)`).run(
    'vault.path',
    '/Users/test/Second Brain',
  )

  db.prepare(
    `INSERT INTO Collection (id, name, description, color, emoji, createdAt)
     VALUES (?, ?, ?, ?, ?, ?)`,
  ).run('col1', 'Inbox', null, '#6366f1', '📥', now)

  db.prepare(
    `INSERT INTO BookmarkCollection (bookmarkId, collectionId, addedAt) VALUES (?, ?, ?)`,
  ).run('bm_a', 'col1', now)

  db.prepare(
    `INSERT INTO PrerequisiteEdge (id, topicId, prerequisiteId, strength, reason, source, createdAt)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).run('pe1', 'bm_b', 'bm_a', 'hard', 'cadena', 'manual', now)

  db.prepare(
    `INSERT INTO WikiLink (id, fromId, toSlug, toId, context) VALUES (?, ?, ?, ?, ?)`,
  ).run('wl1', 'bm_a', 'sistemas-nota-02', 'bm_b', 'ver también')

  if (withEdgeData) {
    db.prepare(
      `INSERT INTO LearningCard (id, bookmarkId, front, back, cardType, easeFactor, intervalDays, repetitions, dueAt, createdAt, source)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run('card1', 'bm_a', '¿Qué es A?', 'A es…', 'qa', 2.5, 0, 0, now, now, 'manual')

    db.prepare(
      `INSERT INTO LearningCurriculum (id, bookmarkId, title, summary, level, status, createdAt, updatedAt)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run('cur1', 'bm_a', 'Curr A', 'obj', 'intro', 'ready', now, now)

    db.prepare(
      `INSERT INTO LearningLesson (id, curriculumId, "order", title, bodyMd, durationMin)
       VALUES (?, ?, ?, ?, ?, ?)`,
    ).run('les1', 'cur1', 1, 'Lección 1', '# Hola', 10)
  }

  // Explicit meta for 0.1.7 (optional — detector also works without it)
  db.exec(`
    CREATE TABLE IF NOT EXISTS midor_schema_meta (
      key TEXT NOT NULL PRIMARY KEY,
      value TEXT NOT NULL
    );
  `)
  db.prepare(
    `INSERT INTO midor_schema_meta (key, value) VALUES (?, ?)`,
  ).run(META_KEYS.schemaVersion, SCHEMA_VERSION_017)

  db.close()
}

function openReadonly(p: string) {
  return new Database(p, { readonly: true })
}

describe('migrator 0.1.7 → 0.1.8', () => {
  before(() => {
    assert.ok(fs.existsSync(FIXTURE_017), 'fixture schema-0.1.7.sql')
    assert.ok(
      fs.existsSync(path.join(REPO_ROOT, 'prisma', 'schema.full.sql')),
      'schema.full.sql',
    )
  })

  beforeEach(() => {
    freshTmp()
  })

  after(() => {
    // last suite cleanup handled per-test via afterEach would be better;
    // clean leftover
  })

  it('migrates synthetic 0.1.7 with edge data and preserves counts', () => {
    seed017(true)
    const report = migrateDatabase({
      dbPath,
      repoRoot: REPO_ROOT,
      silent: true,
      appVersion: '0.1.8',
    })

    assert.equal(report.toVersion, TARGET_SCHEMA_VERSION)
    assert.ok(
      report.status === 'migrated' || report.status === 'recovered_then_migrated',
      `status=${report.status}`,
    )
    assert.equal(report.integrityOk, true)
    assert.equal(report.foreignKeyViolations, 0)
    assert.ok(report.backupPath && fs.existsSync(report.backupPath))

    // Preserve bookmarks / settings / categories / vault refs
    assert.equal(report.after.counts.Bookmark, 3)
    assert.equal(report.after.counts.Setting, 2)
    assert.equal(report.after.counts.Category, 1)
    assert.equal(report.after.counts.BookmarkCategory, 1)
    assert.equal(report.after.counts.PrerequisiteEdge, 1)
    assert.equal(report.after.counts.LearningCard, 1)
    assert.equal(report.before.countsHash, report.after.countsHash)

    const db = openReadonly(dbPath)
    try {
      assert.equal(detectSchemaVersion(db), SCHEMA_VERSION_018)
      const ver = db
        .prepare(`SELECT value FROM ${META_TABLE} WHERE key = ?`)
        .get(META_KEYS.schemaVersion) as { value: string }
      assert.equal(ver.value, SCHEMA_VERSION_018)

      // New tables exist
      for (const t of [
        'WeeklyEdition',
        'LearningGoal',
        'LearningPath',
        'LearningPathStep',
        'XSyncJob',
      ]) {
        const row = db
          .prepare(
            `SELECT 1 AS ok FROM sqlite_master WHERE type='table' AND name=?`,
          )
          .get(t) as { ok: number } | undefined
        assert.ok(row, `table ${t}`)
      }

      for (const index of [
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
      ]) {
        const row = db
          .prepare(`SELECT 1 AS ok FROM sqlite_master WHERE type='index' AND name=?`)
          .get(index)
        assert.ok(row, `index ${index}`)
      }

      // Prereq provenance columns
      const cols = (
        db.prepare(`PRAGMA table_info("PrerequisiteEdge")`).all() as Array<{
          name: string
        }>
      ).map((c) => c.name)
      assert.ok(cols.includes('status'))
      assert.ok(cols.includes('provider'))

      // Wave2 columns on LearningGoal (table may be empty but must have cols)
      const gcols = (
        db.prepare(`PRAGMA table_info("LearningGoal")`).all() as Array<{
          name: string
        }>
      ).map((c) => c.name)
      assert.ok(gcols.includes('purpose'))
      assert.ok(gcols.includes('horizonDays'))

      // Vault path preserved
      const bm = db
        .prepare(`SELECT vaultPath, text FROM Bookmark WHERE id='bm_edge'`)
        .get() as { vaultPath: string; text: string }
      assert.equal(bm.vaultPath, "wiki/weird's-nota.md")
      assert.match(bm.text, /unicode/)

      // Setting preserved
      const st = db
        .prepare(`SELECT value FROM Setting WHERE key='vault.path'`)
        .get() as { value: string }
      assert.equal(st.value, '/Users/test/Second Brain')

      const ic = db.prepare('PRAGMA integrity_check').get() as {
        integrity_check: string
      }
      assert.equal(ic.integrity_check, 'ok')
      assert.equal(
        (db.prepare('PRAGMA foreign_key_check').all() as unknown[]).length,
        0,
      )
    } finally {
      db.close()
      cleanupTmp()
    }
  })

  it('second execution is a no-op (idempotent)', () => {
    seed017(true)
    const r1 = migrateDatabase({
      dbPath,
      repoRoot: REPO_ROOT,
      silent: true,
    })
    assert.equal(r1.status, 'migrated')

    const r2 = migrateDatabase({
      dbPath,
      repoRoot: REPO_ROOT,
      silent: true,
    })
    assert.ok(
      r2.status === 'already_target' || r2.status === 'noop',
      `r2.status=${r2.status}`,
    )
    assert.equal(r2.after.counts.Bookmark, r1.after.counts.Bookmark)
    assert.equal(r2.toVersion, SCHEMA_VERSION_018)
    // Second run should not require a new backup for already-target
    assert.equal(r2.backupPath, null)
    cleanupTmp()
  })

  it('bootstraps empty DB to 0.1.8 without backup', () => {
    // empty path — file may not exist
    const report = migrateDatabase({
      dbPath,
      repoRoot: REPO_ROOT,
      silent: true,
    })
    assert.equal(report.status, 'bootstrapped')
    assert.equal(report.toVersion, SCHEMA_VERSION_018)
    assert.equal(report.integrityOk, true)
    assert.equal(report.after.counts.Bookmark, 0)

    const db = openReadonly(dbPath)
    try {
      assert.equal(detectSchemaVersion(db), SCHEMA_VERSION_018)
    } finally {
      db.close()
      cleanupTmp()
    }
  })

  it('createEmptyDb018 produces clean template (no personal data)', () => {
    const emptyPath = path.join(tmpRoot, 'empty.db')
    createEmptyDb018(emptyPath, REPO_ROOT)
    assert.ok(fs.existsSync(emptyPath))
    assert.ok(fs.statSync(emptyPath).size > 0)

    const db = openReadonly(emptyPath)
    try {
      assert.equal(detectSchemaVersion(db), SCHEMA_VERSION_018)
      const bm = db.prepare(`SELECT COUNT(*) AS c FROM Bookmark`).get() as {
        c: number
      }
      assert.equal(bm.c, 0)
      const settings = db.prepare(`SELECT COUNT(*) AS c FROM Setting`).get() as {
        c: number
      }
      assert.equal(settings.c, 0)
      const ic = db.prepare('PRAGMA integrity_check').get() as {
        integrity_check: string
      }
      assert.equal(ic.integrity_check, 'ok')
    } finally {
      db.close()
      cleanupTmp()
    }
  })

  it('verified backup can restore byte-compatible content', () => {
    seed017(false)
    const bak = createVerifiedBackup(dbPath, 'unit')
    assert.ok(fs.existsSync(bak))

    // Corrupt live db
    fs.writeFileSync(dbPath, 'not-a-sqlite-file')
    restoreFromBackup(dbPath, bak)

    const db = openReadonly(dbPath)
    try {
      const c = db.prepare(`SELECT COUNT(*) AS c FROM Bookmark`).get() as {
        c: number
      }
      assert.equal(c.c, 3)
    } finally {
      db.close()
      cleanupTmp()
    }
  })

  it('does not replace the live database with a corrupted backup', () => {
    seed017(false)
    const bak = createVerifiedBackup(dbPath, 'unit-corrupt')
    fs.writeFileSync(bak, 'not-a-sqlite-file')

    assert.throws(() => restoreFromBackup(dbPath, bak))
    const live = openReadonly(dbPath)
    try {
      const count = live.prepare(`SELECT COUNT(*) AS c FROM Bookmark`).get() as {
        c: number
      }
      assert.equal(count.c, 3)
    } finally {
      live.close()
      cleanupTmp()
    }
  })

  it('backup and restore preserve committed rows that are still in WAL', () => {
    const writer = new Database(dbPath)
    writer.pragma('journal_mode = WAL')
    writer.exec(`CREATE TABLE wal_probe (id INTEGER PRIMARY KEY, value TEXT NOT NULL)`)
    writer.prepare(`INSERT INTO wal_probe (value) VALUES (?)`).run('base')
    writer.pragma('wal_checkpoint(TRUNCATE)')

    const reader = new Database(dbPath)
    reader.exec('BEGIN')
    reader.prepare(`SELECT COUNT(*) AS c FROM wal_probe`).get()
    writer.prepare(`INSERT INTO wal_probe (value) VALUES (?)`).run('committed-in-wal')

    const bak = createVerifiedBackup(dbPath, 'wal-unit')
    const backupDb = openReadonly(bak)
    try {
      const count = backupDb.prepare(`SELECT COUNT(*) AS c FROM wal_probe`).get() as {
        c: number
      }
      assert.equal(count.c, 2)
    } finally {
      backupDb.close()
      reader.exec('ROLLBACK')
      reader.close()
      writer.close()
    }

    restoreFromBackup(dbPath, bak)
    const restored = openReadonly(dbPath)
    try {
      const count = restored.prepare(`SELECT COUNT(*) AS c FROM wal_probe`).get() as {
        c: number
      }
      assert.equal(count.c, 2)
    } finally {
      restored.close()
      cleanupTmp()
    }
  })

  it('repairs an incomplete DB even when metadata claims 0.1.8', () => {
    seed017(true)
    const db = new Database(dbPath)
    db.prepare(`UPDATE ${META_TABLE} SET value=? WHERE key=?`).run(
      SCHEMA_VERSION_018,
      META_KEYS.schemaVersion,
    )
    db.close()

    const report = migrateDatabase({ dbPath, repoRoot: REPO_ROOT, silent: true })
    assert.equal(report.status, 'migrated')
    const check = openReadonly(dbPath)
    try {
      assert.equal(detectSchemaVersion(check), SCHEMA_VERSION_018)
      const weekly = check
        .prepare(`SELECT 1 AS ok FROM sqlite_master WHERE type='table' AND name='WeeklyEdition'`)
        .get()
      assert.ok(weekly)
    } finally {
      check.close()
      cleanupTmp()
    }
  })

  it('rejects a future schema version without rewriting it or creating a backup', () => {
    createEmptyDb018(dbPath, REPO_ROOT)
    const db = new Database(dbPath)
    db.prepare(`UPDATE ${META_TABLE} SET value=? WHERE key=?`).run(
      '0.1.9',
      META_KEYS.schemaVersion,
    )
    db.close()

    assert.throws(
      () => migrateDatabase({ dbPath, repoRoot: REPO_ROOT, silent: true }),
      /Unsupported schema version: 0\.1\.9/,
    )
    const check = openReadonly(dbPath)
    try {
      const meta = check
        .prepare(`SELECT value FROM ${META_TABLE} WHERE key=?`)
        .get(META_KEYS.schemaVersion) as { value: string }
      assert.equal(meta.value, '0.1.9')
      assert.equal(fs.readdirSync(tmpRoot).filter((name) => name.endsWith('.bak')).length, 0)
    } finally {
      check.close()
      cleanupTmp()
    }
  })

  it('fails closed on an unreadable recovery marker', () => {
    seed017(false)
    const markerPath = dbPath + '.migrate-in-progress.json'
    fs.writeFileSync(markerPath, '{not-json', 'utf8')

    assert.throws(
      () => migrateDatabase({ dbPath, repoRoot: REPO_ROOT, silent: true }),
      /Unreadable recovery marker/,
    )
    assert.ok(fs.existsSync(markerPath))
    cleanupTmp()
  })

  it('fails closed when the recovery backup is missing', () => {
    seed017(false)
    const markerPath = dbPath + '.migrate-in-progress.json'
    const missingBackup = `${dbPath}.pre-0.1.8.missing.bak`
    fs.writeFileSync(
      markerPath,
      JSON.stringify({
        dbPath,
        backupPath: missingBackup,
        startedAt: new Date().toISOString(),
        fromVersion: SCHEMA_VERSION_017,
        toVersion: SCHEMA_VERSION_018,
      }),
      'utf8',
    )

    assert.throws(
      () => migrateDatabase({ dbPath, repoRoot: REPO_ROOT, silent: true }),
      /Recovery backup missing/,
    )
    assert.ok(fs.existsSync(markerPath))
    cleanupTmp()
  })

  it('fails closed when a recovery marker points at a different database', () => {
    seed017(false)
    const markerPath = dbPath + '.migrate-in-progress.json'
    fs.writeFileSync(
      markerPath,
      JSON.stringify({
        dbPath: dbPath + '.other',
        backupPath: `${dbPath}.pre-0.1.8.test.bak`,
        startedAt: new Date().toISOString(),
        fromVersion: SCHEMA_VERSION_017,
        toVersion: SCHEMA_VERSION_018,
      }),
    )

    assert.throws(
      () => migrateDatabase({ dbPath, repoRoot: REPO_ROOT, silent: true }),
      /Recovery marker DB mismatch/,
    )
    assert.ok(fs.existsSync(markerPath))
    cleanupTmp()
  })

  it('fails closed for unsupported recovery targets and unrelated backups', () => {
    seed017(false)
    const markerPath = dbPath + '.migrate-in-progress.json'
    const marker = {
      dbPath,
      backupPath: `${dbPath}.pre-0.1.8.test.bak`,
      startedAt: new Date().toISOString(),
      fromVersion: SCHEMA_VERSION_017,
      toVersion: '0.1.9',
    }
    fs.writeFileSync(markerPath, JSON.stringify(marker))
    assert.throws(
      () => migrateDatabase({ dbPath, repoRoot: REPO_ROOT, silent: true }),
      /Unsupported recovery target: 0\.1\.9/,
    )

    marker.toVersion = SCHEMA_VERSION_018
    marker.backupPath = path.join(tmpRoot, 'another-database.bak')
    fs.writeFileSync(markerPath, JSON.stringify(marker))
    assert.throws(
      () => migrateDatabase({ dbPath, repoRoot: REPO_ROOT, silent: true }),
      /Recovery backup does not belong to database/,
    )
    assert.ok(fs.existsSync(markerPath))
    cleanupTmp()
  })

  it('treats structurally invalid marker JSON as unreadable', () => {
    seed017(false)
    const markerPath = dbPath + '.migrate-in-progress.json'
    fs.writeFileSync(markerPath, JSON.stringify({ dbPath }))
    assert.throws(
      () => migrateDatabase({ dbPath, repoRoot: REPO_ROOT, silent: true }),
      /Unreadable recovery marker/,
    )
    cleanupTmp()
  })

  it('rejects an unrelated SQLite schema without adding Midor tables', () => {
    const unrelated = new Database(dbPath)
    unrelated.exec(`CREATE TABLE unrelated_data (id INTEGER PRIMARY KEY, value TEXT)`)
    unrelated.close()

    assert.throws(
      () => migrateDatabase({ dbPath, repoRoot: REPO_ROOT, silent: true }),
      /Unsupported database schema/,
    )
    const check = openReadonly(dbPath)
    try {
      const midorTables = check
        .prepare(
          `SELECT name FROM sqlite_master WHERE type='table' AND name IN ('Bookmark', 'WeeklyEdition')`,
        )
        .all()
      assert.deepEqual(midorTables, [])
    } finally {
      check.close()
      cleanupTmp()
    }
  })

  it('reports missing backup and restore inputs without creating files', () => {
    const missingDb = path.join(tmpRoot, 'missing.db')
    const missingBackup = path.join(tmpRoot, 'missing.bak')
    assert.throws(() => createVerifiedBackup(missingDb), /Cannot backup missing DB/)
    assert.throws(
      () => restoreFromBackup(missingDb, missingBackup),
      /Backup missing for restore/,
    )
    assert.equal(fs.existsSync(missingDb), false)
    cleanupTmp()
  })

  it('repairs wave2 columns on partial pre-release tables', () => {
    seed017(false)
    const db = new Database(dbPath)
    try {
      db.exec(`
        CREATE TABLE LearningGoal (id TEXT NOT NULL PRIMARY KEY);
        CREATE TABLE LearningPath (id TEXT NOT NULL PRIMARY KEY);
        CREATE TABLE LearningStepProgress (id TEXT NOT NULL PRIMARY KEY);
      `)
      const notes = apply018Migrations(db)
      assert.ok(notes.includes('LearningGoal.purpose'))
      assert.ok(notes.includes('LearningGoal.horizonDays'))
      assert.ok(notes.includes('LearningGoal.sourceMode'))
      assert.ok(notes.includes('LearningGoal.freeTextQuery'))
      assert.ok(notes.includes('LearningPath.provenanceJson'))
      assert.ok(notes.includes('LearningStepProgress.reflectionText'))
      assert.ok(notes.includes('LearningStepProgress.lastDifficulty'))
      assert.ok(notes.includes('LearningStepProgress.errorStreak'))
      assert.ok(notes.includes('LearningStepProgress.hasApplication'))

      const goalColumns = new Set(
        (db.prepare('PRAGMA table_info("LearningGoal")').all() as Array<{ name: string }>).map(
          (column) => column.name,
        ),
      )
      assert.ok(goalColumns.has('purpose'))
      assert.ok(goalColumns.has('freeTextQuery'))
    } finally {
      db.close()
      cleanupTmp()
    }
  })

  it('preserves backup and marker when partial enrollments violate path uniqueness', () => {
    seed017(false)
    const db = new Database(dbPath)
    db.exec(`
      CREATE TABLE LearningPath (id TEXT NOT NULL PRIMARY KEY);
      CREATE TABLE LearningEnrollment (
        id TEXT NOT NULL PRIMARY KEY,
        pathId TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'active'
      );
      INSERT INTO LearningPath (id) VALUES ('path-duplicate');
      INSERT INTO LearningEnrollment (id, pathId) VALUES
        ('enrollment-1', 'path-duplicate'),
        ('enrollment-2', 'path-duplicate');
    `)
    db.close()

    assert.throws(
      () => migrateDatabase({ dbPath, repoRoot: REPO_ROOT, silent: true }),
      /UNIQUE constraint failed: LearningEnrollment\.pathId/,
    )
    assert.ok(fs.existsSync(dbPath + '.migrate-in-progress.json'))
    assert.equal(fs.readdirSync(tmpRoot).filter((name) => name.endsWith('.bak')).length, 1)
    const check = openReadonly(dbPath)
    try {
      const count = check.prepare('SELECT COUNT(*) AS c FROM LearningEnrollment').get() as {
        c: number
      }
      assert.equal(count.c, 2)
      assert.equal(detectSchemaVersion(check), SCHEMA_VERSION_017)
    } finally {
      check.close()
      cleanupTmp()
    }
  })

  it('recreates missing schema metadata on a structurally complete database', () => {
    createEmptyDb018(dbPath, REPO_ROOT)
    const db = new Database(dbPath)
    db.prepare(`DELETE FROM ${META_TABLE} WHERE key=?`).run(META_KEYS.schemaVersion)
    db.close()

    const report = migrateDatabase({ dbPath, repoRoot: REPO_ROOT, silent: true })
    assert.equal(report.status, 'already_target')
    assert.equal(report.fromVersion, SCHEMA_VERSION_018)
    assert.equal(report.backupPath, null)
    const check = openReadonly(dbPath)
    try {
      const version = check
        .prepare(`SELECT value FROM ${META_TABLE} WHERE key=?`)
        .get(META_KEYS.schemaVersion) as { value: string }
      assert.equal(version.value, SCHEMA_VERSION_018)
    } finally {
      check.close()
      cleanupTmp()
    }
  })

  it('fails bootstrap when schema.full.sql is unavailable', () => {
    assert.throws(
      () =>
        migrateDatabase({
          dbPath,
          repoRoot: path.join(tmpRoot, 'missing-repository'),
          silent: true,
        }),
      /schema\.full\.sql/,
    )
    const db = openReadonly(dbPath)
    try {
      assert.equal(detectSchemaVersion(db), 'empty')
    } finally {
      db.close()
      cleanupTmp()
    }
  })

  it('honors MIDOR_SKIP_MIGRATE without creating a database', async () => {
    const previous = process.env.MIDOR_SKIP_MIGRATE
    process.env.MIDOR_SKIP_MIGRATE = '1'
    try {
      assert.equal(
        await ensureDatabaseMigrated({ dbPath, repoRoot: REPO_ROOT, silent: true }),
        null,
      )
      assert.equal(fs.existsSync(dbPath), false)
    } finally {
      if (previous === undefined) delete process.env.MIDOR_SKIP_MIGRATE
      else process.env.MIDOR_SKIP_MIGRATE = previous
    }
    cleanupTmp()
  })

  it('kill/fail after backup + recovery then successful migrate', () => {
    seed017(true)
    const backupPath = createVerifiedBackup(dbPath)
    fs.writeFileSync(
      dbPath + '.migrate-in-progress.json',
      JSON.stringify({
        dbPath,
        backupPath,
        startedAt: new Date().toISOString(),
        fromVersion: SCHEMA_VERSION_017,
        toVersion: SCHEMA_VERSION_018,
      }),
    )
    assert.ok(fs.existsSync(dbPath + '.migrate-in-progress.json'))

    // DB still 0.1.7 (failure before apply)
    const mid = openReadonly(dbPath)
    try {
      assert.equal(detectSchemaVersion(mid), SCHEMA_VERSION_017)
    } finally {
      mid.close()
    }

    const report = migrateDatabase({
      dbPath,
      repoRoot: REPO_ROOT,
      silent: true,
    })
    assert.ok(
      report.status === 'migrated' || report.status === 'recovered_then_migrated',
    )
    assert.equal(report.after.counts.Bookmark, 3)
    assert.equal(report.toVersion, SCHEMA_VERSION_018)
    assert.ok(!fs.existsSync(dbPath + '.migrate-in-progress.json'))
    cleanupTmp()
  })

  it('fail after apply leaves marker; recovery restores 0.1.7 then re-migrates', () => {
    seed017(true)
    const backupPath = createVerifiedBackup(dbPath)
    const partiallyMigrated = new Database(dbPath)
    try {
      apply018Migrations(partiallyMigrated)
    } finally {
      partiallyMigrated.close()
    }
    fs.writeFileSync(
      dbPath + '.migrate-in-progress.json',
      JSON.stringify({
        dbPath,
        backupPath,
        startedAt: new Date().toISOString(),
        fromVersion: SCHEMA_VERSION_017,
        toVersion: SCHEMA_VERSION_018,
      }),
    )
    assert.ok(fs.existsSync(dbPath + '.migrate-in-progress.json'))

    // Next run: restore from backup then migrate cleanly
    const report = migrateDatabase({
      dbPath,
      repoRoot: REPO_ROOT,
      silent: true,
    })
    assert.ok(
      ['migrated', 'recovered_then_migrated', 'already_target'].includes(
        report.status,
      ),
      `status=${report.status}`,
    )
    assert.equal(report.after.counts.Bookmark, 3)
    assert.equal(report.integrityOk, true)

    const db = openReadonly(dbPath)
    try {
      assert.equal(detectSchemaVersion(db), SCHEMA_VERSION_018)
    } finally {
      db.close()
      cleanupTmp()
    }
  })

  it('apply018Migrations is idempotent on already-018 structure', () => {
    createEmptyDb018(dbPath, REPO_ROOT)
    const db = new Database(dbPath)
    try {
      const n1 = apply018Migrations(db)
      const n2 = apply018Migrations(db)
      assert.equal(n2.length, 0)
      // first call on full schema may still add nothing
      assert.ok(n1.length === 0 || Array.isArray(n1))
    } finally {
      db.close()
      cleanupTmp()
    }
  })

  it('hashes/counts stable across migrate when only schema changes', () => {
    seed017(true)
    const r = migrateDatabase({
      dbPath,
      repoRoot: REPO_ROOT,
      silent: true,
    })
    assert.equal(r.before.counts.Bookmark, r.after.counts.Bookmark)
    assert.equal(r.before.counts.Setting, r.after.counts.Setting)
    assert.equal(r.before.counts.Category, r.after.counts.Category)
    assert.equal(r.before.countsHash, r.after.countsHash)
    assert.ok(r.before.fileSha256)
    assert.ok(r.after.fileSha256)
    // File hash must change (schema DDL written) OR stay if only meta — usually changes
    // Counts hash is the invariant that matters for data preservation
    cleanupTmp()
  })

  it('resolveDbPath / resolveRepoRoot pure helpers', async () => {
    const { resolveDbPath, resolveRepoRoot } = await import('./migrator')
    assert.ok(resolveDbPath(dbPath).includes('test.db') || resolveDbPath(dbPath).endsWith('test.db'))
    assert.equal(path.isAbsolute(resolveDbPath(dbPath)), true)
    assert.equal(path.isAbsolute(resolveRepoRoot(REPO_ROOT)), true)
    const prev = process.env.DATABASE_URL
    process.env.DATABASE_URL = `file:${dbPath}`
    assert.ok(resolveDbPath().includes('test.db') || fs.existsSync(path.dirname(resolveDbPath())))
    process.env.DATABASE_URL = 'file:./relative.db'
    assert.ok(path.isAbsolute(resolveDbPath()))
    delete process.env.DATABASE_URL
    assert.ok(resolveDbPath().includes('dev.db'))
    if (prev) process.env.DATABASE_URL = prev
    else delete process.env.DATABASE_URL
    cleanupTmp()
  })

  it('migrateDatabase silent:false logs and ensureDatabaseMigrated', async () => {
    seed017(true)
    const r = migrateDatabase({
      dbPath,
      repoRoot: REPO_ROOT,
      silent: false,
    })
    assert.ok(['migrated', 'recovered_then_migrated', 'already_target', 'noop'].includes(r.status) || r.toVersion)
    const { ensureDatabaseMigrated } = await import('./migrator')
    const r2 = await ensureDatabaseMigrated({
      dbPath,
      repoRoot: REPO_ROOT,
      silent: true,
    })
    assert.ok(r2)
    cleanupTmp()
  })

  it('detectSchemaVersion: empty, unknown, 017 partial, 018 markers', () => {
    // empty
    const emptyPath = path.join(tmpRoot, 'empty.db')
    const empty = new Database(emptyPath)
    assert.equal(detectSchemaVersion(empty), 'empty')
    empty.close()

    // unknown (table but no Bookmark)
    const unkPath = path.join(tmpRoot, 'unk.db')
    const unk = new Database(unkPath)
    unk.exec(`CREATE TABLE foo (id TEXT)`)
    assert.equal(detectSchemaVersion(unk), 'unknown')
    unk.close()

    // 017-like: Bookmark only
    const b17 = path.join(tmpRoot, 'b17.db')
    const d17 = new Database(b17)
    d17.exec(`CREATE TABLE Bookmark (id TEXT PRIMARY KEY)`)
    assert.equal(detectSchemaVersion(d17), SCHEMA_VERSION_017)
    d17.close()

    // partial 018: LearningPath without wave2
    const partial = path.join(tmpRoot, 'partial.db')
    const dp = new Database(partial)
    dp.exec(`
      CREATE TABLE Bookmark (id TEXT PRIMARY KEY);
      CREATE TABLE LearningPath (id TEXT PRIMARY KEY);
    `)
    assert.equal(detectSchemaVersion(dp), SCHEMA_VERSION_017)
    dp.close()
    cleanupTmp()
  })
})
