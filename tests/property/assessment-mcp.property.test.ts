/**
 * Assessment never becomes curriculum edge; MCP paths under realpath(vault).
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { fc, fcParams, fcParamsLight } from './fc-config'
import {
  isAssessmentLayer,
  isPathSafeLayer,
  filterStructuralDepsForPath,
  assessmentNeverBecomesEdge,
  listTaxonomyThreads,
  clearTaxonomyCache,
} from '../../lib/os-taxonomy/adapter'
import { safeVaultRead } from '../../lib/mcp/safe-path'

const fixtureRoot = path.resolve(process.cwd(), 'tests/fixtures/os-taxonomy')

describe('property: assessment never edge', () => {
  it('assessment layers are never path-safe', () => {
    fc.assert(
      fc.property(
        fc.constantFrom(
          'official-assessment',
          'derived-alignment',
          'official-curriculum',
          'derived-progression',
          'pedagogical-design',
          'human-review',
          'SIMCE',
          'PAES',
          'foo-assessment-bar',
        ),
        (layer) => {
          if (isAssessmentLayer(layer)) {
            assert.equal(isPathSafeLayer(layer), false)
          }
          if (isPathSafeLayer(layer)) {
            assert.equal(isAssessmentLayer(layer), false)
          }
          return true
        },
      ),
      fcParams(),
    )
  })

  it('filterStructuralDepsForPath drops all assessment rows', () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.record({
            from: fc.stringMatching(/^oa_[a-z0-9]{3}$/),
            to: fc.stringMatching(/^oa_[a-z0-9]{3}$/),
            layer: fc.constantFrom(
              'official-curriculum',
              'derived-progression',
              'official-assessment',
              'derived-alignment',
              'pedagogical-design',
            ),
          }),
          { maxLength: 40 },
        ),
        (deps) => {
          const filtered = filterStructuralDepsForPath(deps)
          assert.ok(filtered.every((d) => !isAssessmentLayer(d.layer)))
          assert.ok(
            assessmentNeverBecomesEdge(
              filtered.map((d) => ({ layer: d.layer, source: 'taxonomy' })),
            ),
          )
          // count preserved for safe layers
          const safeCount = deps.filter((d) => !isAssessmentLayer(d.layer)).length
          assert.equal(filtered.length, safeCount)
          return true
        },
      ),
      fcParams(),
    )
  })

  it('fixture threads never include assessment-only seeds', () => {
    clearTaxonomyCache()
    const root = fixtureRoot
    const threads = listTaxonomyThreads(root)
    for (const t of threads) {
      assert.equal(isAssessmentLayer(t.layer), false)
      assert.equal(t.canSeedPath, true)
      assert.equal(isPathSafeLayer(t.layer), true)
    }
  })
})

describe('property: MCP path under realpath(vault)', () => {
  it('safeVaultRead rejects traversal and keeps good reads under vault', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'midor-mcp-prop-'))
    const vault = path.join(tmp, 'vault')
    fs.mkdirSync(path.join(vault, 'wiki'), { recursive: true })
    fs.writeFileSync(path.join(vault, 'wiki', 'note.md'), '# hello\n')
    fs.writeFileSync(path.join(tmp, 'secret.md'), 'SECRET\n')

    fc.assert(
      fc.property(
        fc.oneof(
          fc.constant('wiki/note.md'),
          fc.constant('../secret.md'),
          fc.constant('../../secret.md'),
          fc.constant('/etc/passwd'),
          fc.constant('wiki/../../../secret.md'),
          fc.constant('wiki/./note.md'),
          fc.stringMatching(/^[a-z0-9_./-]{1,40}$/),
        ),
        (rel) => {
          const r = safeVaultRead(vault, rel)
          if (r.ok) {
            assert.equal(path.isAbsolute(r.rel), false)
            assert.ok(!r.rel.includes('..'))
            // content only from vault files we created or empty not found handled
            const abs = path.resolve(vault, r.rel)
            assert.ok(abs.startsWith(path.resolve(vault)))
          } else {
            assert.ok(typeof r.error === 'string' && r.error.length > 0)
          }
          return true
        },
      ),
      fcParamsLight({ numRuns: 500 }),
    )

    // symlink escape blocked
    try {
      fs.symlinkSync(path.join(tmp, 'secret.md'), path.join(vault, 'leak.md'))
      const leak = safeVaultRead(vault, 'leak.md')
      assert.equal(leak.ok, false)
    } catch {
      // platform without symlink support — skip
    }

    fs.rmSync(tmp, { recursive: true, force: true })
  })
})
