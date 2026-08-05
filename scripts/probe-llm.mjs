#!/usr/bin/env node
/**
 * Read-only HCNSEC/OpenAI-compatible probe.
 * It never prints API keys or response bodies; it prints catalog IDs and
 * response-contract/timing metadata only.
 */
import fs from 'node:fs'

function loadLocalEnv() {
  const out = { ...process.env }
  try {
    for (const raw of fs.readFileSync(new URL('../.env.local', import.meta.url), 'utf8').split(/\r?\n/)) {
      const line = raw.trim()
      const match = line.match(/^([A-Z0-9_]+)=(.*)$/)
      if (!match || out[match[1]]) continue
      out[match[1]] = match[2].replace(/^['"]|['"]$/g, '')
    }
  } catch {
    /* .env.local is optional; deployment variables may already be present. */
  }
  return out
}

const env = loadLocalEnv()
const base = (env.MIDOR_LLM_BASE_URL || '').replace(/\/$/, '')
const key = env.MIDOR_LLM_API_KEY || ''
if (!base || !key) {
  console.error('MIDOR_LLM_BASE_URL y MIDOR_LLM_API_KEY son necesarios')
  process.exit(2)
}

const headers = { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }
const response = await fetch(`${base}/models`, {
  headers,
  signal: AbortSignal.timeout(20_000),
})
const catalog = await response.json().catch(() => ({}))
const catalogIds = Array.isArray(catalog.data)
  ? catalog.data.map((model) => model?.id).filter(Boolean)
  : []
console.log(JSON.stringify({ type: 'catalog', status: response.status, count: catalogIds.length, models: catalogIds }))

const requested = process.env.MIDOR_PROBE_MODELS?.split(',').map((model) => model.trim()).filter(Boolean)
const models = requested?.length
  ? requested
  : ['DeepSeek-V4-Pro', 'DeepSeek-V4-Flash', 'MiniMax-M3', 'MiniMax-M2.7', 'glm-5.1', 'glm-5.2', 'auto']

for (const model of models) {
  const started = Date.now()
  try {
    const result = await fetch(`${base}/chat/completions`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model,
        messages: [{ role: 'user', content: 'Reply only with OK.' }],
        max_tokens: 32,
        temperature: 0,
      }),
      signal: AbortSignal.timeout(Number(env.MIDOR_PROBE_TIMEOUT_MS || 90_000)),
    })
    const body = await result.json().catch(() => ({}))
    const choice = body?.choices?.[0]
    const message = choice?.message || {}
    console.log(JSON.stringify({
      type: 'probe',
      model,
      status: result.status,
      ms: Date.now() - started,
      content: typeof message.content === 'string',
      reasoningContent: typeof message.reasoning_content === 'string',
      finishReason: choice?.finish_reason,
      errorCode: body?.error?.code,
      hasError: Boolean(body?.error),
    }))
  } catch (error) {
    console.log(JSON.stringify({ type: 'probe', model, status: 'network_error', ms: Date.now() - started, error: String(error).slice(0, 160) }))
  }
}
