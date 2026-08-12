import { Given, When, Then } from '@cucumber/cucumber'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import BetterSqlite3 from 'better-sqlite3'
import type { MidorWorld } from '../support/world'
import { REPO_ROOT, gherkinPaths } from '../support/env-bootstrap'
import { detectSchemaVersion, migrateDatabase } from '../../../lib/db/migrator'
import { SCHEMA_VERSION_018 } from '../../../lib/db/schema-versions'

type MigrationState = {
  dbPath: string
  first?: ReturnType<typeof migrateDatabase>
  second?: ReturnType<typeof migrateDatabase>
}

Given('una base sintética que simula instalación 0.1.7', function (this: MidorWorld) {
  const dbPath = path.join(gherkinPaths.tmpRoot, `migration-${randomUUID()}.db`)
  const fixture = fs.readFileSync(
    path.join(REPO_ROOT, 'lib/db/fixtures/schema-0.1.7.sql'),
    'utf8',
  )
  const db = new BetterSqlite3(dbPath)
  try {
    db.exec(fixture)
    db.exec(`
      CREATE TABLE IF NOT EXISTS midor_schema_meta (
        key TEXT NOT NULL PRIMARY KEY,
        value TEXT NOT NULL
      );
    `)
    db.prepare(`INSERT INTO midor_schema_meta (key, value) VALUES (?, ?)`).run(
      'schema_version',
      '0.1.7',
    )
  } finally {
    db.close()
  }
  this.lastResult = { dbPath } satisfies MigrationState
})

When(
  'busco e invoco el migrador 0.1.7 a 0.1.8 si existe',
  function (this: MidorWorld) {
    const state = this.lastResult as MigrationState
    state.first = migrateDatabase({
      dbPath: state.dbPath,
      repoRoot: REPO_ROOT,
      appVersion: '0.1.8',
      silent: true,
    })
    state.second = migrateDatabase({
      dbPath: state.dbPath,
      repoRoot: REPO_ROOT,
      appVersion: '0.1.8',
      silent: true,
    })
    this.lastResult = state
  },
)

Then('el migrador reporta éxito o se documenta como pendiente', function (this: MidorWorld) {
  const state = this.lastResult as MigrationState
  assert.equal(state.first?.status, 'migrated')
  assert.ok(state.first.backupPath && fs.existsSync(state.first.backupPath))
  assert.equal(state.first.integrityOk, true)
  assert.equal(state.first.foreignKeyViolations, 0)
  assert.equal(state.second?.status, 'already_target')
  assert.equal(state.second.backupPath, null)

  const db = new BetterSqlite3(state.dbPath, { readonly: true })
  try {
    assert.equal(detectSchemaVersion(db), SCHEMA_VERSION_018)
  } finally {
    db.close()
  }
})
