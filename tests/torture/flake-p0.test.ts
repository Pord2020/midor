/**
 * Flake gate: P0 scenarios × 20 (light/full share flakeRuns=20).
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  createIsolatedEnv,
  getScaleConfig,
  scenarioFlakeP0,
} from '../../scripts/torture/index'

describe('torture flake P0', () => {
  it(
    'P0 scenarios pass 20 consecutive isolated runs',
    { timeout: 600_000 },
    async () => {
      // Ensure DATABASE_URL exists for prod weekly import inside timezone scenario
      const boot = createIsolatedEnv({ label: 'midor-tort-flake-boot', setProcessEnv: true })
      try {
        const cfg = getScaleConfig()
        const r = await scenarioFlakeP0(
          () => createIsolatedEnv({ label: 'midor-flake', setProcessEnv: false }),
          cfg,
        )
        assert.equal(r.ok, true, r.error)
        console.log(
          `[metrics] flake runs=${r.metrics?.runs} failures=${r.metrics?.failures} durationMs=${r.durationMs.toFixed(0)}`,
        )
      } finally {
        boot.cleanup()
      }
    },
  )
})
