#!/usr/bin/env npx tsx
/**
 * CLI torture runner. Always uses isolated tmp DB/vault.
 *
 *   npx tsx scripts/torture/runner.ts
 *   MIDOR_TORTURE=full npx tsx scripts/torture/runner.ts
 *   MIDOR_TORTURE=light npx tsx scripts/torture/runner.ts --skip-flake
 */
import fs from 'fs'
import path from 'path'
import { getScaleConfig, getTortureMode } from './config'
import { createIsolatedEnv, projectRoot } from './env'
import { formatPercentiles, type ScenarioResult } from './metrics'
import { runAllScenarios } from './scenarios'
import { findSecretsInText } from './invariants'

async function main() {
  const mode = getTortureMode()
  const cfg = getScaleConfig(mode)
  const skipFlake = process.argv.includes('--skip-flake')
  const skipScale = process.argv.includes('--skip-scale')

  console.log(`[torture] mode=${mode} bookmarks=${cfg.bookmarks} paths=${cfg.paths} weeklies=${cfg.weeklies}`)
  console.log(`[torture] flakeRuns=${cfg.flakeRuns} skipFlake=${skipFlake} skipScale=${skipScale}`)

  const env = createIsolatedEnv({ label: 'midor-torture-cli', setProcessEnv: true })
  console.log(`[torture] tmp=${env.tmpRoot}`)

  let results: ScenarioResult[] = []
  const t0 = performance.now()
  try {
    results = await runAllScenarios(env, cfg, { skipFlake, skipScale })
  } finally {
    // Keep tmp on failure for inspection if MIDOR_TORTURE_KEEP=1
    if (process.env.MIDOR_TORTURE_KEEP === '1') {
      console.log(`[torture] KEEP tmp at ${env.tmpRoot}`)
    } else {
      env.cleanup()
    }
  }

  const totalMs = performance.now() - t0
  let failed = 0
  for (const r of results) {
    const mark = r.ok ? 'PASS' : 'FAIL'
    if (!r.ok) failed++
    console.log(`[${mark}] ${r.name} (${r.durationMs.toFixed(0)}ms)${r.error ? ' — ' + r.error : ''}`)
    if (r.metrics) {
      for (const [k, v] of Object.entries(r.metrics)) {
        if (v && typeof v === 'object' && 'p95' in v) {
          console.log(`       metric ${k}: ${formatPercentiles(v)}`)
        } else {
          console.log(`       metric ${k}: ${JSON.stringify(v)}`)
        }
      }
    }
  }

  const summary = {
    mode,
    totalMs,
    passed: results.filter((r) => r.ok).length,
    failed,
    results: results.map((r) => ({
      name: r.name,
      ok: r.ok,
      durationMs: Math.round(r.durationMs),
      error: r.error,
      metrics: r.metrics,
    })),
    projectRoot: projectRoot(),
    generatedAt: new Date().toISOString(),
  }

  const outText = JSON.stringify(summary, null, 2)
  const secrets = findSecretsInText(outText)
  if (secrets.length) {
    console.error('[torture] GATE FAIL: secret-like patterns in output', secrets)
    process.exitCode = 2
    return
  }

  const outDir = path.join(projectRoot(), 'docs/audits')
  fs.mkdirSync(outDir, { recursive: true })
  // machine-readable sidecar (audit md is human-written)
  const jsonPath = path.join(outDir, 'v0.1.8-agent-torture.last.json')
  fs.writeFileSync(jsonPath, outText)
  console.log(`[torture] wrote ${jsonPath}`)
  console.log(`[torture] done total=${(totalMs / 1000).toFixed(1)}s passed=${summary.passed} failed=${failed}`)

  if (failed > 0) process.exitCode = 1
}

main().catch((e) => {
  console.error('[torture] fatal', e)
  process.exitCode = 1
})
