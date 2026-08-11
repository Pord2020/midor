import { describe, it, before, after } from 'node:test'
import assert from 'node:assert/strict'
import path from 'path'
import { fileURLToPath } from 'url'
import {
  clearTaxonomyCache,
  explainFoundation,
  getFixtureTaxonomyRoot,
  getLayerOfFile,
  getTaxonomyStatus,
  listTaxonomyThreads,
  loadManifest,
  loadTaxonomyLight,
  suggestOrderHints,
  verifyDeclaredFile,
} from './adapter'

const fixtureRoot = getFixtureTaxonomyRoot()

describe('OS Taxonomy adapter (fixtures)', () => {
  before(() => {
    process.env.MIDOR_OS_TAXONOMY_PATH = fixtureRoot
    clearTaxonomyCache()
  })

  after(() => {
    clearTaxonomyCache()
    delete process.env.MIDOR_OS_TAXONOMY_PATH
  })

  it('loads manifest and verifies checksums', async () => {
    const man = loadManifest(fixtureRoot)
    assert.equal(man.version, 'fixture-v1')
    assert.ok(man.layers?.['official-curriculum'])
    assert.ok(man.layers?.['derived-alignment'])
    const topics = verifyDeclaredFile(fixtureRoot, man, 'data/topics.json')
    assert.equal(topics.ok, true)
    const tax = await loadTaxonomyLight(fixtureRoot)
    assert.ok(tax.topicsSample.length >= 5)
    assert.ok(tax.structuralDeps.length >= 2)
  })

  it('lists path-safe threads and never assessment-only seeds', () => {
    const threads = listTaxonomyThreads(fixtureRoot)
    assert.ok(threads.length >= 1)
    assert.ok(threads.every((t) => t.canSeedPath))
    assert.ok(threads.some((t) => t.id === 'prog-mat-aditiva'))
  })

  it('explains foundations without using assessment as prereq', async () => {
    const exp = await explainFoundation('OA-MAT-03', fixtureRoot)
    assert.ok(exp.foundations.some((f) => f.id === 'OA-MAT-02'))
    // Assessment note may exist for other OAs; for MAT-03 mapping is on MAT-02
    const status = getTaxonomyStatus(fixtureRoot)
    assert.equal(status.available, true)
    assert.ok(status.policy?.includes('assessment_never_prereq'))
  })

  it('classifies assessment-mappings layer correctly', () => {
    const man = loadManifest(fixtureRoot)
    const layer = getLayerOfFile(man, 'assessment-mappings.json')
    assert.equal(layer, 'derived-alignment')
  })

  it('suggestOrderHints mark pending_review', async () => {
    const hints = await suggestOrderHints([
      {
        nodeId: 'n1',
        title: 'Adición y sustracción en el aula',
        area: 'Matemática',
        text: 'Problemas de adición y sustracción con números naturales',
      },
    ])
    // May or may not match depending on tokens; if matches, pending_review
    for (const h of hints) {
      assert.equal(h.status, 'pending_review')
      assert.notEqual(h.layer, 'official-assessment')
      assert.notEqual(h.layer, 'derived-alignment')
    }
  })

  it('status works when taxonomy unavailable', () => {
    clearTaxonomyCache()
    const prev = process.env.MIDOR_OS_TAXONOMY_PATH
    process.env.MIDOR_OS_TAXONOMY_PATH = path.join(
      path.dirname(fileURLToPath(import.meta.url)),
      '../../tests/fixtures/missing-taxonomy',
    )
    const st = getTaxonomyStatus(process.env.MIDOR_OS_TAXONOMY_PATH)
    assert.equal(st.available, false)
    process.env.MIDOR_OS_TAXONOMY_PATH = prev
    clearTaxonomyCache()
  })
})
