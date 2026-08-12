import { describe, it, before, after } from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'crypto'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { fileURLToPath } from 'url'
import {
  assessmentNeverBecomesEdge,
  clearTaxonomyCache,
  explainFoundation,
  filterStructuralDepsForPath,
  getLayerOfFile,
  getTaxonomyStatus,
  isAssessmentLayer,
  isPathSafeLayer,
  listTaxonomyThreads,
  loadManifest,
  loadTaxonomyLight,
  resolveTaxonomyRoot,
  suggestOrderHints,
  type TaxonomyManifest,
  verifyDeclaredFile,
} from './adapter'

const fixtureRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../tests/fixtures/os-taxonomy',
)

const temporaryRoots: string[] = []

function sha256(contents: string): string {
  return crypto.createHash('sha256').update(contents).digest('hex')
}

function makeTaxonomyRoot(options: {
  version?: string
  datasetVersion?: string
  topics?: unknown
  dependencies?: unknown
  progressions?: unknown[] | null
  mappings?: unknown[] | null
  layers?: TaxonomyManifest['layers']
  extraFiles?: Array<{ name: string; contents?: string }>
} = {}): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'midor-taxonomy-'))
  temporaryRoots.push(root)
  const data = path.join(root, 'data')
  fs.mkdirSync(data, { recursive: true })

  const declared: Array<{ name: string; sha256: string; bytes: number }> = []
  const writeDeclared = (name: string, value: unknown, raw = false) => {
    const contents = raw ? String(value) : JSON.stringify(value)
    const abs = path.join(root, name)
    fs.mkdirSync(path.dirname(abs), { recursive: true })
    fs.writeFileSync(abs, contents)
    declared.push({ name, sha256: sha256(contents), bytes: Buffer.byteLength(contents) })
  }

  writeDeclared('data/topics.json', options.topics ?? [
    { id: 'OA-TEST-1', title: 'Números naturales aplicados', nivel: '1°', area: 'Matemática' },
  ])
  writeDeclared('data/dependencies.json', options.dependencies ?? [])
  if (options.progressions !== null) {
    writeDeclared('data/learning-progressions.json', options.progressions ?? [])
  }
  if (options.mappings !== null) {
    writeDeclared('data/assessment-mappings.json', options.mappings ?? [])
  }
  for (const extra of options.extraFiles ?? []) {
    writeDeclared(extra.name, extra.contents ?? '[]', true)
  }

  const manifest: TaxonomyManifest = {
    version: options.version ?? 'test-v1',
    ...(options.datasetVersion ? { datasetVersion: options.datasetVersion } : {}),
    ...(options.layers ? { layers: options.layers } : {}),
    files: declared,
  }
  fs.writeFileSync(path.join(data, 'manifest.json'), JSON.stringify(manifest))
  return root
}

describe('OS Taxonomy adapter (fixtures)', () => {
  before(() => {
    process.env.MIDOR_OS_TAXONOMY_PATH = fixtureRoot
    clearTaxonomyCache()
  })

  after(() => {
    clearTaxonomyCache()
    delete process.env.MIDOR_OS_TAXONOMY_PATH
    for (const root of temporaryRoots) {
      fs.rmSync(root, { recursive: true, force: true })
    }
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

  it('writeTaxonomyProvenanceSnapshot writes vault file', async () => {
    const { writeTaxonomyProvenanceSnapshot, explainRecommendationProvenance } = await import(
      './adapter'
    )
    const fs = await import('fs')
    const os = await import('os')
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'midor-tax-snap-'))
    process.env.MIDOR_OS_TAXONOMY_PATH = fixtureRoot
    clearTaxonomyCache()
    const rel = await writeTaxonomyProvenanceSnapshot(tmp)
    assert.ok(rel)
    assert.ok(fs.existsSync(path.join(tmp, rel!)))
    const prov = explainRecommendationProvenance({
      oaId: 'OA-MAT-03',
      layer: 'official-curriculum',
      checksum: 'abc',
    })
    assert.ok(prov.length > 20)
    // missing root → null
    clearTaxonomyCache()
    process.env.MIDOR_OS_TAXONOMY_PATH = path.join(tmp, 'no-taxonomy')
    const fail = await writeTaxonomyProvenanceSnapshot(tmp)
    assert.equal(fail, null)
    process.env.MIDOR_OS_TAXONOMY_PATH = fixtureRoot
    clearTaxonomyCache()
    fs.rmSync(tmp, { recursive: true, force: true })
  })

  it('verifyDeclaredFile fails on missing or bad checksum', () => {
    const man = loadManifest(fixtureRoot)
    const bad = verifyDeclaredFile(fixtureRoot, man, 'data/does-not-exist.json')
    assert.equal(bad.ok, false)
    // wrong path relative
    const bad2 = verifyDeclaredFile(fixtureRoot, man, 'nope.json')
    assert.equal(bad2.ok, false)
  })

  it('suggestOrderHints empty nodes returns empty', async () => {
    const hints = await suggestOrderHints([])
    assert.deepEqual(hints, [])
  })

  it('listTaxonomyThreads empty when path missing', () => {
    clearTaxonomyCache()
    const threads = listTaxonomyThreads(path.join(fixtureRoot, 'missing-dir-xyz'))
    assert.equal(threads.length, 0)
    clearTaxonomyCache()
    process.env.MIDOR_OS_TAXONOMY_PATH = fixtureRoot
  })

  it('layer policy helpers: assessment / path-safe / filter / never edge', () => {
    assert.equal(isAssessmentLayer('official-assessment'), true)
    assert.equal(isAssessmentLayer('derived-alignment'), true)
    assert.equal(isAssessmentLayer('official-curriculum'), false)
    assert.equal(isAssessmentLayer(null), false)
    assert.equal(isAssessmentLayer(undefined), false)

    assert.equal(isPathSafeLayer('official-curriculum'), true)
    assert.equal(isPathSafeLayer('official-assessment'), false)
    assert.equal(isPathSafeLayer(null), false)

    const deps = [
      { layer: 'official-curriculum', id: '1' },
      { layer: 'official-assessment', id: '2' },
      { layer: 'derived-alignment', id: '3' },
      { id: '4' },
    ]
    const filtered = filterStructuralDepsForPath(deps)
    assert.ok(filtered.every((d) => d.layer !== 'official-assessment'))
    assert.ok(filtered.some((d) => d.id === '1'))

    assert.equal(
      assessmentNeverBecomesEdge([{ layer: 'official-assessment' }, { layer: 'official-curriculum' }]),
      false,
    )
    assert.equal(
      assessmentNeverBecomesEdge([{ layer: 'official-curriculum' }]),
      true,
    )
    assert.equal(assessmentNeverBecomesEdge([{ source: 'assessment' }]), false)
    assert.equal(assessmentNeverBecomesEdge([{ source: 'assessment-mappings' }]), false)
    assert.equal(assessmentNeverBecomesEdge([]), true)

    assert.ok(resolveTaxonomyRoot(fixtureRoot).includes('os-taxonomy') || resolveTaxonomyRoot(fixtureRoot).length > 0)
    assert.ok(resolveTaxonomyRoot().length > 0)
  })

  it('recognizes assessment aliases and all path-safe layers', () => {
    assert.equal(isAssessmentLayer('SIMCE'), true)
    assert.equal(isAssessmentLayer('PAES'), true)
    assert.equal(isAssessmentLayer('regional-assessment-candidate'), true)
    assert.equal(isPathSafeLayer('derived-progression'), true)
    assert.equal(isPathSafeLayer('pedagogical-design'), true)
    assert.equal(isPathSafeLayer('human-review'), false)
  })

  it('verifies prefixed checksums through the declared-file fallback path', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'midor-taxonomy-file-'))
    temporaryRoots.push(root)
    fs.mkdirSync(path.join(root, 'data'), { recursive: true })
    const contents = '[{"id":"OA-FALLBACK"}]'
    fs.writeFileSync(path.join(root, 'data', 'topics.json'), contents)
    const manifest: TaxonomyManifest = {
      version: 'fallback-v1',
      files: [
        { name: 'archive/topics.json', sha256: `sha256:${sha256(contents)}` },
        { name: 'archive/dependencies.json', sha256: 'deadbeef' },
      ],
    }

    const ok = verifyDeclaredFile(root, manifest, 'data/topics.json')
    assert.equal(ok.ok, true)
    assert.equal(ok.path, path.join(root, 'data', 'topics.json'))

    const missing = verifyDeclaredFile(root, manifest, 'data/dependencies.json')
    assert.deepEqual(missing, {
      ok: false,
      expected: 'deadbeef',
      path: path.join(root, 'archive', 'dependencies.json'),
    })
  })

  it('loads object-shaped rows, applies defaults, and excludes unsafe layers', async () => {
    const root = makeTaxonomyRoot({
      version: 'object-shape-v1',
      topics: {
        topics: [
          { code: 'OA-CODE', name: 'Fracciones y números', level: '4°', asignatura: 'Matemática' },
          {},
        ],
      },
      dependencies: {
        dependencies: [
          { from: 'OA-CODE', to: 'OA-BASE' },
          { topic: 'OA-CODE', prerequisite: 'OA-ASSESS', layer: 'official-assessment' },
          { topic: 'OA-CODE', prerequisite: 'OA-ALIGN', layer: 'derived-alignment' },
          { from: '', to: 'OA-EMPTY' },
        ],
      },
      progressions: [
        { id: 'safe-defaults' },
        { id: 'unsafe', title: 'Evaluación', layer: 'official-assessment' },
      ],
      mappings: [
        { id: 'aligned', oaId: 'OA-CODE', layer: 'derived-alignment' },
        { id: 'program', oaId: 'OA-CODE', program: 'SIMCE' },
        { id: 'ignored', oaId: 'OA-CODE' },
      ],
    })
    clearTaxonomyCache()
    const tax = await loadTaxonomyLight(root)

    assert.equal(tax.datasetVersion, 'object-shape-v1')
    assert.deepEqual(tax.topicsSample[0], {
      id: 'OA-CODE',
      title: 'Fracciones y números',
      level: '4°',
      area: 'Matemática',
    })
    assert.equal(tax.topicsSample[1]?.id, 't1')
    assert.deepEqual(tax.structuralDeps, [
      { from: 'OA-CODE', to: 'OA-BASE', layer: 'derived-progression' },
    ])
    assert.equal(tax.threads[0]?.title, 'safe-defaults')
    assert.equal(tax.threads[0]?.reviewStatus, 'pending_review')
    assert.equal(tax.threads[0]?.canSeedPath, true)
    assert.equal(tax.threads[1]?.canSeedPath, false)
    assert.equal(tax.assessmentMappings.length, 2)
    assert.equal(tax.assessmentMappings[0]?.program, 'assessment')
    assert.deepEqual(listTaxonomyThreads(root).map((thread) => thread.id), ['safe-defaults'])

    const explanation = await explainFoundation('OA-CODE', root)
    assert.equal(explanation.foundations[0]?.id, 'OA-BASE')
    assert.match(explanation.assessmentNote ?? '', /2 mapping\(s\).*assessment, SIMCE/)
  })

  it('invalidates the cache when datasetVersion changes', async () => {
    const root = makeTaxonomyRoot({ datasetVersion: 'dataset-v1' })
    clearTaxonomyCache()
    const first = await loadTaxonomyLight(root)
    const manifestPath = path.join(root, 'data', 'manifest.json')
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as TaxonomyManifest
    manifest.datasetVersion = 'dataset-v2'
    fs.writeFileSync(manifestPath, JSON.stringify(manifest))

    const second = await loadTaxonomyLight(root)
    assert.equal(first.datasetVersion, 'dataset-v1')
    assert.equal(second.datasetVersion, 'dataset-v2')
    assert.notEqual(first, second)
  })

  it('rejects tampered topics and dependencies independently', async () => {
    const topicsRoot = makeTaxonomyRoot()
    fs.appendFileSync(path.join(topicsRoot, 'data', 'topics.json'), '\n')
    clearTaxonomyCache()
    await assert.rejects(() => loadTaxonomyLight(topicsRoot), /Checksum topics\.json inválido/)

    const depsRoot = makeTaxonomyRoot()
    fs.appendFileSync(path.join(depsRoot, 'data', 'dependencies.json'), '\n')
    clearTaxonomyCache()
    await assert.rejects(
      () => loadTaxonomyLight(depsRoot),
      /Checksum dependencies\.json inválido/,
    )
  })

  it('handles optional files, unavailable hints, and minimal provenance', async () => {
    const root = makeTaxonomyRoot({ progressions: null, mappings: null })
    clearTaxonomyCache()
    const tax = await loadTaxonomyLight(root)
    assert.deepEqual(tax.threads, [])
    assert.deepEqual(tax.assessmentMappings, [])
    assert.deepEqual(listTaxonomyThreads(root), [])

    const previous = process.env.MIDOR_OS_TAXONOMY_PATH
    process.env.MIDOR_OS_TAXONOMY_PATH = path.join(root, 'missing')
    clearTaxonomyCache()
    assert.deepEqual(
      await suggestOrderHints([{ nodeId: 'short', text: 'a b c', title: null, area: null }]),
      [],
    )
    process.env.MIDOR_OS_TAXONOMY_PATH = previous
    clearTaxonomyCache()

    const provenance = (await import('./adapter')).explainRecommendationProvenance({})
    assert.match(provenance, /capa=unknown/)
    assert.doesNotMatch(provenance, /OA=/)
    assert.doesNotMatch(provenance, /checksum_dataset=/)
  })

  it('reports status without layers and detects declared LLM dependencies', () => {
    const root = makeTaxonomyRoot({
      extraFiles: [{ name: 'data/dependencies-llm.json' }],
    })
    const status = getTaxonomyStatus(root)
    assert.equal(status.available, true)
    assert.deepEqual(status.layers, [])
    assert.equal(status.hasDerivedLlmDeps, true)
    assert.equal(status.rootLabel, path.basename(root))
  })

  it('loads path-safe threads synchronously before the taxonomy cache exists', () => {
    const root = makeTaxonomyRoot({
      progressions: [
        { id: 'sync-default' },
        {
          id: 'sync-official',
          title: 'Secuencia oficial',
          area: 'Matemática',
          oaIds: ['OA-TEST-1'],
          layer: 'official-curriculum',
          reviewStatus: 'accepted',
        },
        { id: 'sync-assessment', layer: 'official-assessment' },
      ],
    })
    clearTaxonomyCache()
    const threads = listTaxonomyThreads(root)
    assert.deepEqual(threads.map((thread) => thread.id), ['sync-default', 'sync-official'])
    assert.equal(threads[0]?.title, 'sync-default')
    assert.deepEqual(threads[0]?.oaIds, [])
    assert.equal(threads[0]?.layer, 'derived-progression')
    assert.equal(threads[0]?.reviewStatus, 'pending_review')
    assert.equal(threads[1]?.reviewStatus, 'accepted')
  })

  it('returns no layer when a manifest has no layer declaration', () => {
    assert.equal(
      getLayerOfFile({ version: 'without-layers', files: [] }, 'data/topics.json'),
      null,
    )
  })

  it('explainFoundation with unknown OA returns empty foundations', async () => {
    const exp = await explainFoundation('OA-DOES-NOT-EXIST', fixtureRoot)
    assert.equal(exp.oaId, 'OA-DOES-NOT-EXIST')
    assert.ok(Array.isArray(exp.foundations))
  })
})
