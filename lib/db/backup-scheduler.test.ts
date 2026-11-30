import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, describe, it } from 'node:test'
import { createEmptyDb018 } from './migrator'
import { runAutomaticBackup } from './backup-scheduler'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'midor-backup-scheduler-'))
after(() => fs.rmSync(root, { recursive: true, force: true }))

describe('automatic backup scheduler', () => {
  it('creates at most one verified snapshot inside the interval', async () => {
    const dbPath = path.join(root, 'midor.db')
    const backupDir = path.join(root, 'backups')
    await createEmptyDb018(dbPath)
    assert.equal(runAutomaticBackup({ dbPath, backupDir, intervalMs: 60_000, nowMs: Date.now() }), true)
    assert.equal(runAutomaticBackup({ dbPath, backupDir, intervalMs: 60_000, nowMs: Date.now() }), false)
    assert.equal(fs.readdirSync(backupDir).filter((name) => name.endsWith('.manifest.json')).length, 1)
  })
})
