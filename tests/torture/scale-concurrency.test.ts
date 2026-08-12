/**
 * Scale seed + concurrent readers/writers + random progress.
 * Light by default (MIDOR_TORTURE=light); full via env.
 */
import { describe, it, before, after } from 'node:test'
import assert from 'node:assert/strict'
import {
  createIsolatedEnv,
  getScaleConfig,
  scenarioScale,
  scenarioConcurrentRw,
  scenarioRandomProgress,
  scenarioIdempotentCreates,
  countTable,
  type IsolatedEnv,
} from '../../scripts/torture/index'

describe('torture scale + concurrency', () => {
  let env: IsolatedEnv
  const cfg = getScaleConfig()

  before(() => {
    env = createIsolatedEnv({ label: 'midor-tort-scale', setProcessEnv: true })
  })

  after(() => {
    env.cleanup()
  })

  it(
    `scale seed ${cfg.mode}: ${cfg.bookmarks} bm / ${cfg.paths} paths / ${cfg.weeklies} weeklies`,
    { timeout: cfg.mode === 'full' ? 600_000 : 120_000 },
    () => {
      const r = scenarioScale(env, cfg)
      assert.equal(r.ok, true, r.error)
      const db = env.openDb()
      try {
        assert.equal(countTable(db, 'Bookmark'), cfg.bookmarks)
        assert.equal(countTable(db, 'LearningPath'), cfg.paths)
        assert.equal(countTable(db, 'WeeklyEdition'), cfg.weeklies)
        assert.ok(countTable(db, 'LearningCard') >= Math.min(cfg.cards, cfg.bookmarks))
      } finally {
        db.close()
      }
      if (r.metrics && typeof r.metrics.seedMs === 'number') {
        console.log(`[metrics] scale seedMs=${r.metrics.seedMs.toFixed?.(0) ?? r.metrics.seedMs}`)
      }
    },
  )

  it(
    'concurrent readers + writers preserve invariants',
    { timeout: cfg.mode === 'full' ? 300_000 : 90_000 },
    async () => {
      const r = await scenarioConcurrentRw(env, cfg)
      assert.equal(r.ok, true, r.error)
      if (r.metrics?.read && typeof r.metrics.read === 'object' && 'p95' in r.metrics.read) {
        console.log(`[metrics] read p95=${(r.metrics.read as { p95: number }).p95.toFixed(1)}ms`)
      }
      if (r.metrics?.write && typeof r.metrics.write === 'object' && 'p95' in r.metrics.write) {
        console.log(`[metrics] write p95=${(r.metrics.write as { p95: number }).p95.toFixed(1)}ms`)
      }
    },
  )

  it(
    'identical path/weekly creates stay unique; regenerations version',
    { timeout: 60_000 },
    async () => {
      // dedicated env so familyKey collisions don't fight scale seed
      const e2 = createIsolatedEnv({ label: 'midor-tort-ident', setProcessEnv: false })
      try {
        const r = await scenarioIdempotentCreates(e2, cfg)
        assert.equal(r.ok, true, r.error)
      } finally {
        e2.cleanup()
      }
    },
  )

  it(
    'random multi-path progress keeps non-negative bounded scores',
    { timeout: cfg.mode === 'full' ? 300_000 : 90_000 },
    () => {
      const r = scenarioRandomProgress(env, cfg)
      assert.equal(r.ok, true, r.error)
      if (r.metrics?.action && typeof r.metrics.action === 'object' && 'p95' in r.metrics.action) {
        console.log(`[metrics] progress p95=${(r.metrics.action as { p95: number }).p95.toFixed(1)}ms`)
      }
    },
  )
})
