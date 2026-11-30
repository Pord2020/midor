import { after, before, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'midor-cli-budget-'))
const dbPath = path.join(root, 'budget.db')
process.env.DATABASE_URL = `file:${dbPath}`
process.env.MIDOR_APP_DATA = path.join(root, 'appdata')

{
  const Database = require('better-sqlite3') as typeof import('better-sqlite3')
  const db = new Database(dbPath)
  db.exec(fs.readFileSync(path.join(process.cwd(), 'prisma/schema.full.sql'), 'utf8'))
  db.close()
}

describe('experimental CLI budget boundary', () => {
  let prisma: (typeof import('@/lib/db'))['default']
  let claudePrompt: (typeof import('./claude-cli'))['claudePrompt']
  let codexPrompt: (typeof import('./codex-cli'))['codexPrompt']

  before(async () => {
    prisma = (await import('@/lib/db')).default
    claudePrompt = (await import('./claude-cli')).claudePrompt
    codexPrompt = (await import('./codex-cli')).codexPrompt
    process.env.MIDOR_ENABLE_EXPERIMENTAL_CLI = '1'
    process.env.MIDOR_AI_DAILY_REQUEST_LIMIT = '1'
    const day = new Date().toISOString().slice(0, 10)
    await prisma.setting.create({ data: { key: `usage:${day}:ai_requests`, value: '1' } })
  })

  after(async () => {
    delete process.env.MIDOR_ENABLE_EXPERIMENTAL_CLI
    delete process.env.MIDOR_AI_DAILY_REQUEST_LIMIT
    await prisma.$disconnect()
    fs.rmSync(root, { recursive: true, force: true })
  })

  it('blocks Claude before spawning when the durable budget is exhausted', async () => {
    await assert.rejects(() => claudePrompt('synthetic'), { name: 'UsageBudgetExceededError' })
  })

  it('blocks Codex before spawning when the durable budget is exhausted', async () => {
    await assert.rejects(() => codexPrompt('synthetic'), { name: 'UsageBudgetExceededError' })
  })
})
