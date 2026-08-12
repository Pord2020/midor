/**
 * Shared fast-check configuration for Midor property tests.
 * Local pure: 10_000 runs; CI (MIDOR_FC_RUNS): typically 1000.
 */
import * as fc from 'fast-check'

export const FC_RUNS = (() => {
  const raw = process.env.MIDOR_FC_RUNS
  if (raw && /^\d+$/.test(raw)) return Math.max(1, Math.min(100_000, Number(raw)))
  return 10_000
})()

export const FC_RUNS_LIGHT = Math.min(FC_RUNS, 1_000)

/** Default params: reproducible seeds, verbose counterexample path. */
export function fcParams(overrides?: fc.Parameters<unknown>): fc.Parameters<unknown> {
  return {
    numRuns: FC_RUNS,
    verbose: true,
    endOnFailure: true,
    ...overrides,
  }
}

export function fcParamsLight(overrides?: fc.Parameters<unknown>): fc.Parameters<unknown> {
  return fcParams({ numRuns: FC_RUNS_LIGHT, ...overrides })
}

export { fc }
