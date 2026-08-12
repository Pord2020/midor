import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, it } from 'node:test'
import { resolveAnthropicClient } from './claude-cli-auth'
import { claudePrompt, getCliAvailability } from './claude-cli'
import { codexPrompt, getCodexCliAvailability } from './codex-cli'
import { GEMINI_OPENAI_BASE_URL, resolveGeminiClient } from './gemini-auth'
import { normalizeXaiModel, resolveXAIClient, XAI_BASE_URL } from './xai-auth'
import { providerApiKeySetting, providerSecretEnvKeys } from './provider-config'
import { parseEnvFile, secretsEnvPath, writeSecretsFile } from './desktop-secrets'
import { resolveOpenAIClient } from './openai-auth'

const ENV_KEYS = [
  'ANTHROPIC_API_KEY',
  'ANTHROPIC_CLI_KEY',
  'ANTHROPIC_BASE_URL',
  'GEMINI_API_KEY',
  'XAI_API_KEY',
  'GROK_API_KEY',
  'MIDOR_ENABLE_EXPERIMENTAL_CLI',
  'MIDOR_APP_DATA',
  'OPENAI_API_KEY',
  'OPENAI_BASE_URL',
  'MIDOR_LLM_PROVIDER',
  'MIDOR_LLM_API_KEY',
  'MIDOR_LLM_BASE_URL',
] as const

const initial = Object.fromEntries(ENV_KEYS.map((key) => [key, process.env[key]]))

afterEach(() => {
  for (const key of ENV_KEYS) {
    const value = initial[key]
    if (value === undefined) delete process.env[key]
    else process.env[key] = value
  }
})

describe('provider authentication boundaries', () => {
  it('maps every provider to its own persisted API key', () => {
    assert.deepEqual(
      ['anthropic', 'openai', 'xai', 'gemini'].map((provider) =>
        providerApiKeySetting(provider as 'anthropic' | 'openai' | 'xai' | 'gemini'),
      ),
      ['anthropicApiKey', 'openaiApiKey', 'xaiApiKey', 'geminiApiKey'],
    )
    assert.deepEqual(providerSecretEnvKeys('anthropicApiKey'), ['ANTHROPIC_API_KEY'])
    assert.deepEqual(providerSecretEnvKeys('openaiApiKey'), ['OPENAI_API_KEY'])
    assert.deepEqual(providerSecretEnvKeys('xaiApiKey'), ['XAI_API_KEY', 'GROK_API_KEY'])
    assert.deepEqual(providerSecretEnvKeys('geminiApiKey'), ['GEMINI_API_KEY'])
  })

  it('migrates retired xAI model selections to the current stable model', () => {
    assert.equal(normalizeXaiModel('grok-3'), 'grok-4.5')
    assert.equal(normalizeXaiModel('grok-4.5'), 'grok-4.5')
  })

  it('removes all four provider key families from local secrets without touching unrelated values', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'midor-provider-secrets-'))
    process.env.MIDOR_APP_DATA = root
    try {
      writeSecretsFile({
        ANTHROPIC_API_KEY: 'synthetic-anthropic',
        OPENAI_API_KEY: 'synthetic-openai',
        XAI_API_KEY: 'synthetic-xai',
        GROK_API_KEY: 'synthetic-grok-alias',
        GEMINI_API_KEY: 'synthetic-gemini',
        MIDOR_VAULT_PATH: '/synthetic/vault',
      })
      for (const setting of ['anthropicApiKey', 'openaiApiKey', 'xaiApiKey', 'geminiApiKey'] as const) {
        writeSecretsFile(Object.fromEntries(providerSecretEnvKeys(setting).map((key) => [key, undefined])))
      }
      const remaining = parseEnvFile(fs.readFileSync(secretsEnvPath(), 'utf8'))
      assert.deepEqual(remaining, { MIDOR_VAULT_PATH: '/synthetic/vault' })
      assert.equal(fs.statSync(secretsEnvPath()).mode & 0o777, 0o600)
    } finally {
      fs.rmSync(root, { recursive: true, force: true })
    }
  })

  it('uses the fixed official Gemini OpenAI-compatible endpoint', () => {
    const client = resolveGeminiClient({ dbKey: 'synthetic-gemini-key' })
    assert.equal(client.baseURL, GEMINI_OPENAI_BASE_URL)
    assert.equal(client.maxRetries, 1)
    assert.ok(client.timeout >= 10_000)
  })

  it('uses bounded xAI client retries and timeout', () => {
    const client = resolveXAIClient({ dbKey: 'synthetic-xai-key' })
    assert.equal(client.baseURL, XAI_BASE_URL)
    assert.equal(client.maxRetries, 1)
    assert.ok(client.timeout >= 10_000)
  })

  it('never accepts a Claude CLI OAuth token as Anthropic API authentication', () => {
    delete process.env.ANTHROPIC_API_KEY
    delete process.env.ANTHROPIC_BASE_URL
    process.env.ANTHROPIC_CLI_KEY = 'synthetic-cli-oauth-token'
    assert.throws(
      () => resolveAnthropicClient(),
      /No Anthropic API key found/,
    )
  })

  it('never treats a private Codex session as OpenAI SDK authentication', () => {
    delete process.env.OPENAI_API_KEY
    delete process.env.OPENAI_BASE_URL
    delete process.env.MIDOR_LLM_PROVIDER
    delete process.env.MIDOR_LLM_API_KEY
    delete process.env.MIDOR_LLM_BASE_URL
    assert.throws(
      () => resolveOpenAIClient(),
      /No OpenAI API key found/,
    )
  })

  it('keeps local CLI bridges disabled unless explicitly opted in', async () => {
    delete process.env.MIDOR_ENABLE_EXPERIMENTAL_CLI
    assert.equal(await getCliAvailability(), false)
    assert.equal(await getCodexCliAvailability(), false)
    assert.deepEqual(await claudePrompt('synthetic prompt'), {
      success: false,
      error: 'Experimental Claude CLI bridge is disabled.',
    })
    assert.deepEqual(await codexPrompt('synthetic prompt'), {
      success: false,
      error: 'Experimental Codex CLI bridge is disabled.',
    })
  })
})
