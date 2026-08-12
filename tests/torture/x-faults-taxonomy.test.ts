/**
 * X API resilience, kill/restart, fault injection, taxonomy, MCP extremes, timezone.
 */
import { describe, it, before, after } from 'node:test'
import assert from 'node:assert/strict'
import {
  createIsolatedEnv,
  scenarioXApiResilience,
  scenarioKillRestart,
  scenarioFaultInjection,
  scenarioTaxonomy,
  scenarioMcpImportExtremes,
  scenarioTimezone,
  type IsolatedEnv,
} from '../../scripts/torture/index'

describe('torture x / faults / taxonomy / timezone', () => {
  let env: IsolatedEnv

  before(() => {
    env = createIsolatedEnv({ label: 'midor-tort-xf', setProcessEnv: true })
  })

  after(() => {
    env.cleanup()
  })

  it('X pages: dups, 401/403/429/500/503, timeout, truncated JSON, bad Retry-After, cancel', async () => {
    const r = await scenarioXApiResilience()
    assert.equal(r.ok, true, r.error)
  })

  it('kill/restart at atomic vault write, migration frontier, import, weekly', () => {
    const r = scenarioKillRestart(env)
    assert.equal(r.ok, true, r.error)
  })

  it('SQLITE_BUSY, DB readonly, FS readonly, vault missing, traversal denied', () => {
    const r = scenarioFaultInjection(env)
    assert.equal(r.ok, true, r.error)
  })

  it('taxonomy absent / corrupt / checksum / cycles via prod validators', async () => {
    const r = await scenarioTaxonomy(env)
    assert.equal(r.ok, true, r.error)
  })

  it('MCP/import extreme payloads without corruption or secrets', () => {
    const r = scenarioMcpImportExtremes(env)
    assert.equal(r.ok, true, r.error)
  })

  it('timezone Chile/UTC + week 52/53 via prod isoWeekKeyFromDate', async () => {
    const r = await scenarioTimezone()
    assert.equal(r.ok, true, r.error)
  })
})
