import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import Database from 'better-sqlite3'
import { after, before, describe, it } from 'node:test'
import { NextRequest } from 'next/server'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'midor-onboarding-route-'))
const dbPath = path.join(root, 'onboarding.db')
const appData = path.join(root, 'appdata')
const schemaPath = path.join(process.cwd(), 'prisma', 'schema.full.sql')
const db = new Database(dbPath)
db.exec(fs.readFileSync(schemaPath, 'utf8'))
db.close()

process.env.DATABASE_URL = `file:${dbPath}`
process.env.MIDOR_DB_PATH = dbPath
process.env.MIDOR_APP_DATA = appData
delete process.env.MIDOR_LLM_PROVIDER

const originalFetch = globalThis.fetch
let upstreamCalls = 0

function providerResponse(url: string): Response {
  if (url.includes('api.anthropic.com')) {
    return Response.json({
      id: 'msg_synthetic',
      type: 'message',
      role: 'assistant',
      model: 'claude-haiku-4-5-20251001',
      content: [{ type: 'text', text: 'ok' }],
      stop_reason: 'end_turn',
      stop_sequence: null,
      usage: { input_tokens: 1, output_tokens: 1 },
    })
  }
  return Response.json({
    id: 'chatcmpl-synthetic',
    object: 'chat.completion',
    created: 1,
    model: 'synthetic',
    choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant', content: 'ok' } }],
    usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
  })
}

before(() => {
  globalThis.fetch = async (input, init) => {
    upstreamCalls += 1
    const request = new Request(input, init)
    const auth = `${request.headers.get('authorization') ?? ''} ${request.headers.get('x-api-key') ?? ''}`
    if (auth.includes('invalid-candidate')) {
      return Response.json({ error: { message: 'invalid_api_key' } }, { status: 401 })
    }
    return providerResponse(request.url)
  }
})

after(async () => {
  globalThis.fetch = originalFetch
  const { default: prisma } = await import('@/lib/db')
  await prisma.$disconnect()
  fs.rmSync(root, { recursive: true, force: true })
})

async function post(body: Record<string, unknown>) {
  const { POST } = await import('./route')
  return POST(new NextRequest('http://localhost/api/onboarding', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }))
}

describe('onboarding provider persistence boundary', () => {
  it('does not persist an invalid candidate key or change the active provider', async () => {
    const response = await post({ action: 'provider', provider: 'openai', apiKey: 'invalid-candidate-key' })
    assert.equal(response.status, 409)
    assert.deepEqual(await response.json(), { error: 'La API key no es válida.', code: 'invalid_key' })

    const inspect = new Database(dbPath, { readonly: true })
    const rows = inspect.prepare(`SELECT key FROM Setting WHERE key IN ('openaiApiKey', 'aiProvider', 'onboardingProviderVerified')`).all()
    inspect.close()
    assert.deepEqual(rows, [])
  })

  it('tests exactly once and persists BYOK outside SQLite', async () => {
    const providers = ['openai', 'anthropic', 'xai', 'gemini'] as const
    for (const provider of providers) {
      const beforeCalls = upstreamCalls
      const apiKey = `valid-${provider}-candidate-key`
      const response = await post({ action: 'provider', provider, apiKey })
      assert.equal(response.status, 200, `${provider}: ${await response.clone().text()}`)
      assert.equal(upstreamCalls, beforeCalls + 1, `${provider} must perform one upstream check`)

      const inspect = new Database(dbPath, { readonly: true })
      const settings = new Map(
        (inspect.prepare(`SELECT key, value FROM Setting`).all() as Array<{ key: string; value: string }>)
          .map((row) => [row.key, row.value]),
      )
      inspect.close()
      assert.equal(settings.get('aiProvider'), provider)
      assert.equal(settings.has(`${provider === 'anthropic' ? 'anthropic' : provider}ApiKey`), false)
      const envKey = provider === 'anthropic' ? 'ANTHROPIC_API_KEY'
        : provider === 'openai' ? 'OPENAI_API_KEY'
          : provider === 'xai' ? 'XAI_API_KEY'
            : 'GEMINI_API_KEY'
      const secretFile = fs.readFileSync(path.join(appData, 'secrets.env'), 'utf8')
      assert.match(secretFile, new RegExp(`^${envKey}=${JSON.stringify(apiKey).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'm'))
      assert.match(settings.get('onboardingProviderVerified') ?? '', new RegExp(`^v1:${provider}:`))
    }
  })

  it('migrates a legacy SQLite credential by copy, verify, then delete', async () => {
    const legacy = 'synthetic-oauth-secret-never-real'
    const write = new Database(dbPath)
    write.prepare(`INSERT OR REPLACE INTO Setting (key, value) VALUES (?, ?)`).run('x_oauth_client_secret', legacy)
    write.close()
    delete process.env.X_OAUTH_CLIENT_SECRET

    const { migrateLegacySettingsSecrets, parseEnvFile } = await import('@/lib/desktop-secrets')
    assert.equal(await migrateLegacySettingsSecrets(), 1)

    const inspect = new Database(dbPath, { readonly: true })
    assert.equal(inspect.prepare(`SELECT value FROM Setting WHERE key=?`).get('x_oauth_client_secret'), undefined)
    inspect.close()
    const stored = parseEnvFile(fs.readFileSync(path.join(appData, 'secrets.env'), 'utf8'))
    assert.equal(stored.X_OAUTH_CLIENT_SECRET, legacy)
  })
})
