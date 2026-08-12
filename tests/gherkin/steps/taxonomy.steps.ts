import { Given, When, Then } from '@cucumber/cucumber'
import assert from 'node:assert/strict'
import type { MidorWorld } from '../support/world'
import { gherkinPaths } from '../support/env-bootstrap'

Given('el fixture de taxonomía OS en tests\\/fixtures\\/os-taxonomy', async function (this: MidorWorld) {
  const { clearTaxonomyCache } = await import('../../../lib/os-taxonomy/adapter')
  process.env.MIDOR_OS_TAXONOMY_PATH = gherkinPaths.taxonomy
  clearTaxonomyCache()
})

When('cargo el manifiesto y verifico checksums', async function (this: MidorWorld) {
  const {
    loadManifest,
    verifyDeclaredFile,
    loadTaxonomyLight,
    getTaxonomyStatus,
  } = await import('../../../lib/os-taxonomy/adapter')
  const root = gherkinPaths.taxonomy
  const man = loadManifest(root)
  assert.ok(man.version)
  const topics = verifyDeclaredFile(root, man, 'data/topics.json')
  assert.equal(
    topics.ok,
    true,
    topics.ok === false ? String((topics as { error?: string }).error ?? 'topics verify failed') : '',
  )
  const tax = await loadTaxonomyLight(root)
  assert.ok(tax.topicsSample.length >= 1)
  const st = getTaxonomyStatus(root)
  this.taxonomyAvailable = st.available
  this.lastResult = st
})

Then('la taxonomía está disponible con política assessment_never_prereq', function (this: MidorWorld) {
  assert.equal(this.taxonomyAvailable, true)
  const st = this.lastResult as { policy?: string }
  assert.ok(
    st.policy?.includes('assessment_never_prereq'),
    `policy=${st.policy}`,
  )
})

When('listo hilos sembrables de taxonomía', async function (this: MidorWorld) {
  const { listTaxonomyThreads } = await import('../../../lib/os-taxonomy/adapter')
  const threads = listTaxonomyThreads(gherkinPaths.taxonomy)
  this.taxonomyThreads = threads.map((t) => ({ id: t.id, canSeedPath: t.canSeedPath }))
  this.lastResult = threads
})

Then('todos los hilos sembrables tienen canSeedPath verdadero', function (this: MidorWorld) {
  assert.ok(this.taxonomyThreads.length >= 1)
  assert.ok(this.taxonomyThreads.every((t) => t.canSeedPath))
})

Then('ningún hint de orden usa assessment como prerrequisito', async function (this: MidorWorld) {
  const { suggestOrderHints } = await import('../../../lib/os-taxonomy/adapter')
  const hints = await suggestOrderHints([
    {
      nodeId: 'n-gherkin-1',
      title: 'Adición y sustracción en el aula',
      area: 'Matemática',
      text: 'Problemas de adición y sustracción con números naturales',
    },
  ])
  for (const h of hints) {
    assert.equal(h.status, 'pending_review')
    assert.notEqual(h.layer, 'official-assessment')
    assert.notEqual(h.layer, 'derived-alignment')
  }
})
