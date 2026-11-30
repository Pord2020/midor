import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import {
  chmodSync,
  existsSync,
  readFileSync,
  readdirSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, it } from 'node:test'
import { mkdtempSync, rmSync } from 'node:fs'
import BetterSqlite3 from 'better-sqlite3'
import {
  createOperationalBackup,
  restoreOperationalBackup,
  type BackupManifest,
} from './backup'

const roots: string[] = []

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

function fixture(): { root: string; dbPath: string; backupDir: string; db: BetterSqlite3.Database } {
  const root = mkdtempSync(path.join(os.tmpdir(), 'midor-backup-test-'))
  roots.push(root)
  const dbPath = path.join(root, 'midor.db')
  const backupDir = path.join(root, 'backups')
  const db = new BetterSqlite3(dbPath)
  db.pragma('journal_mode = WAL')
  db.pragma('wal_autocheckpoint = 0')
  db.exec('CREATE TABLE Bookmark (id TEXT PRIMARY KEY, url TEXT NOT NULL)')
  return { root, dbPath, backupDir, db }
}

function readManifest(manifestPath: string): BackupManifest {
  return JSON.parse(readFileSync(manifestPath, 'utf8')) as BackupManifest
}

describe('operational SQLite backup', () => {
  it('captures committed WAL rows and writes a verified 0600 snapshot plus atomic manifest', () => {
    const { dbPath, backupDir, db } = fixture()
    db.prepare('INSERT INTO Bookmark (id, url) VALUES (?, ?)').run('wal-row', 'https://example.com')
    assert.equal(existsSync(`${dbPath}-wal`), true)

    const result = createOperationalBackup({
      dbPath,
      backupDir,
      keep: 3,
      now: new Date('2026-09-01T12:00:00.000Z'),
    })
    db.close()

    const snapshot = new BetterSqlite3(result.backupPath, { readonly: true })
    try {
      const row = snapshot.prepare('SELECT COUNT(*) AS n FROM Bookmark').get() as { n: number }
      assert.equal(row.n, 1)
      assert.equal(snapshot.pragma('integrity_check', { simple: true }), 'ok')
    } finally {
      snapshot.close()
    }

    const manifest = readManifest(result.manifestPath)
    const digest = createHash('sha256').update(readFileSync(result.backupPath)).digest('hex')
    assert.equal(manifest.sha256, digest)
    assert.equal(manifest.bytes, statSync(result.backupPath).size)
    assert.equal(manifest.schemaVersion, '0.1.7')
    assert.equal(manifest.sourceFile, 'midor.db')
    assert.equal(manifest.integrityCheck, 'ok')
    assert.equal(path.dirname(result.backupPath), backupDir)
    assert.deepEqual(readdirSync(backupDir).filter((name) => name.includes('.tmp-')), [])
    if (process.platform !== 'win32') {
      assert.equal(statSync(result.backupPath).mode & 0o777, 0o600)
      assert.equal(statSync(result.manifestPath).mode & 0o777, 0o600)
    }
  })

  it('retains only the newest complete backup sets and leaves unrelated files alone', () => {
    const { dbPath, backupDir, db } = fixture()
    db.prepare('INSERT INTO Bookmark (id, url) VALUES (?, ?)').run('one', 'https://one.example')
    const first = createOperationalBackup({
      dbPath,
      backupDir,
      keep: 2,
      now: new Date('2026-09-01T10:00:00.000Z'),
    })
    writeFileSync(path.join(backupDir, 'keep-me.txt'), 'unrelated')
    const second = createOperationalBackup({
      dbPath,
      backupDir,
      keep: 2,
      now: new Date('2026-09-01T11:00:00.000Z'),
    })
    const third = createOperationalBackup({
      dbPath,
      backupDir,
      keep: 2,
      now: new Date('2026-09-01T12:00:00.000Z'),
    })
    db.close()

    assert.equal(existsSync(first.backupPath), false)
    assert.equal(existsSync(first.manifestPath), false)
    assert.equal(existsSync(second.backupPath), true)
    assert.equal(existsSync(third.backupPath), true)
    assert.equal(existsSync(path.join(backupDir, 'keep-me.txt')), true)
    assert.deepEqual(third.removed.map((entry) => entry.manifestPath), [first.manifestPath])
  })

  it('restores a matching verified backup only after explicit stopped-app confirmation', () => {
    const { dbPath, backupDir, db } = fixture()
    db.prepare('INSERT INTO Bookmark (id, url) VALUES (?, ?)').run('before', 'https://before.example')
    const backup = createOperationalBackup({ dbPath, backupDir })
    db.prepare('INSERT INTO Bookmark (id, url) VALUES (?, ?)').run('after', 'https://after.example')
    db.close()

    assert.throws(
      () => restoreOperationalBackup({ dbPath, manifestPath: backup.manifestPath }),
      /confirmAppStopped/,
    )

    const restored = restoreOperationalBackup({
      dbPath,
      manifestPath: backup.manifestPath,
      confirmAppStopped: true,
    })
    assert.equal(restored.sha256, backup.manifest.sha256)

    const verify = new BetterSqlite3(dbPath, { readonly: true })
    try {
      assert.deepEqual(
        verify.prepare('SELECT id FROM Bookmark ORDER BY id').all(),
        [{ id: 'before' }],
      )
    } finally {
      verify.close()
    }
    if (process.platform !== 'win32') assert.equal(statSync(dbPath).mode & 0o777, 0o600)
  })

  it('fails closed on checksum corruption and leaves the live database byte-for-byte unchanged', () => {
    const { dbPath, backupDir, db } = fixture()
    db.prepare('INSERT INTO Bookmark (id, url) VALUES (?, ?)').run('live', 'https://live.example')
    const backup = createOperationalBackup({ dbPath, backupDir })
    db.close()

    const liveBefore = readFileSync(dbPath)
    const corrupted = readFileSync(backup.backupPath)
    corrupted[corrupted.length - 1] ^= 0xff
    writeFileSync(backup.backupPath, corrupted)
    chmodSync(backup.backupPath, 0o600)

    assert.throws(
      () =>
        restoreOperationalBackup({
          dbPath,
          manifestPath: backup.manifestPath,
          confirmAppStopped: true,
        }),
      /checksum/i,
    )
    assert.deepEqual(readFileSync(dbPath), liveBefore)
  })

  it('refuses a manifest for a different database filename without touching the target', () => {
    const { root, dbPath, backupDir, db } = fixture()
    db.prepare('INSERT INTO Bookmark (id, url) VALUES (?, ?)').run('source', 'https://source.example')
    const backup = createOperationalBackup({ dbPath, backupDir })
    db.close()

    const otherPath = path.join(root, 'other.db')
    writeFileSync(otherPath, 'do-not-replace')
    const before = readFileSync(otherPath)
    assert.throws(
      () =>
        restoreOperationalBackup({
          dbPath: otherPath,
          manifestPath: backup.manifestPath,
          confirmAppStopped: true,
        }),
      /different database/i,
    )
    assert.deepEqual(readFileSync(otherPath), before)
  })

  it('rejects a traversing backup filename from a tampered manifest', () => {
    const { dbPath, backupDir, db } = fixture()
    db.prepare('INSERT INTO Bookmark (id, url) VALUES (?, ?)').run('live', 'https://live.example')
    const backup = createOperationalBackup({ dbPath, backupDir })
    db.close()

    const liveBefore = readFileSync(dbPath)
    const manifest = readManifest(backup.manifestPath)
    writeFileSync(
      backup.manifestPath,
      `${JSON.stringify({ ...manifest, backupFile: '../midor.db' }, null, 2)}\n`,
    )
    assert.throws(
      () =>
        restoreOperationalBackup({
          dbPath,
          manifestPath: backup.manifestPath,
          confirmAppStopped: true,
        }),
      /invalid or unsupported backup manifest/i,
    )
    assert.deepEqual(readFileSync(dbPath), liveBefore)
  })
})
