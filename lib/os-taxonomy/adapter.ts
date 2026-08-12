/**
 * Read-only, versioned adapter for Currículo Chile (OS taxonomy).
 * Verifies SHA-256 from manifest before loading declared files.
 * Never treats assessment mappings (SIMCE/PAES) as prerequisites.
 * Never treats LLM-derived dependencies as official.
 */

import crypto from 'crypto'
import fs from 'fs'
import path from 'path'

export type TaxonomyLayer =
  | 'official-curriculum'
  | 'official-assessment'
  | 'derived-progression'
  | 'derived-alignment'
  | 'pedagogical-design'
  | 'human-review'

export type TaxonomyManifest = {
  version: string
  datasetVersion?: string
  generatedAt?: string
  source?: string
  note?: string
  layers?: Partial<Record<TaxonomyLayer, string[]>>
  files: Array<{ name: string; sha256: string; bytes?: number }>
}

export type TaxonomyNodeHint = {
  nodeId: string
  title?: string | null
  area?: string | null
  text: string
}

export type OrderHint = {
  nodeId: string
  oaId?: string
  suggestion: string
  kind: 'structural' | 'derived' | 'level'
  layer: TaxonomyLayer
  confidence: number
  status: 'pending_review' | 'accepted'
  reviewStatus: string
}

export type TaxonomyThread = {
  id: string
  title: string
  area?: string
  oaIds: string[]
  layer: TaxonomyLayer
  reviewStatus: string
  /** Never true for assessment mappings */
  canSeedPath: boolean
}

// Optional local dataset. Production must never depend on a developer-specific
// absolute path or silently load the test fixture.
const DEFAULT_ROOT = path.resolve(process.cwd(), 'data', 'os-taxonomy')

/** Layers that may influence path order suggestions (never assessment). */
const PATH_SAFE_LAYERS: TaxonomyLayer[] = [
  'official-curriculum',
  'derived-progression',
  'pedagogical-design',
]

const NEVER_PREREQ_LAYERS: TaxonomyLayer[] = [
  'official-assessment',
  'derived-alignment',
]

/** Assessment / evaluation layers never become curriculum edges. */
export function isAssessmentLayer(layer: string | undefined | null): boolean {
  if (!layer) return false
  return (
    layer === 'official-assessment' ||
    layer === 'derived-alignment' ||
    layer.includes('assessment') ||
    layer === 'SIMCE' ||
    layer === 'PAES'
  )
}

/** Whether a taxonomy layer may seed/order a learning path. */
export function isPathSafeLayer(layer: string | undefined | null): boolean {
  if (!layer) return false
  return PATH_SAFE_LAYERS.includes(layer as TaxonomyLayer)
}

/**
 * Filter dependency rows: drop assessment/alignment so they never become prereqs.
 * Pure; mirrors loadTaxonomyLight structural filter.
 */
export function filterStructuralDepsForPath<T extends { layer?: string }>(deps: T[]): T[] {
  return deps.filter(
    (d) => !isAssessmentLayer(d.layer) && d.layer !== 'derived-alignment' && d.layer !== 'official-assessment',
  )
}

export function assessmentNeverBecomesEdge(
  edges: Array<{ layer?: string; source?: string }>,
): boolean {
  return edges.every(
    (e) =>
      !isAssessmentLayer(e.layer) &&
      e.source !== 'assessment' &&
      e.source !== 'assessment-mappings',
  )
}

void NEVER_PREREQ_LAYERS

let cached: {
  root: string
  manifest: TaxonomyManifest
  datasetVersion: string
  topicsSample: Array<{ id: string; title: string; level?: string; area?: string }>
  structuralDeps: Array<{ from: string; to: string; layer: string }>
  threads: TaxonomyThread[]
  assessmentMappings: Array<{ id: string; program: string; oaId: string }>
  loadedAt: number
} | null = null

/** Track last known checksum to invalidate only derived caches */
let lastDatasetVersion: string | null = null

function sha256File(abs: string): string {
  const hash = crypto.createHash('sha256')
  hash.update(fs.readFileSync(abs))
  return hash.digest('hex')
}

export function resolveTaxonomyRoot(override?: string): string {
  if (override) return path.resolve(override)
  if (process.env.MIDOR_OS_TAXONOMY_PATH) {
    return path.resolve(process.env.MIDOR_OS_TAXONOMY_PATH)
  }
  // A regular install remains unavailable until the user configures or
  // installs the optional dataset under data/os-taxonomy.
  return path.resolve(DEFAULT_ROOT)
}

export function loadManifest(root = resolveTaxonomyRoot()): TaxonomyManifest {
  const manifestPath = path.join(root, 'data', 'manifest.json')
  if (!fs.existsSync(manifestPath)) {
    throw new Error(`OS taxonomy manifest no encontrado: ${manifestPath}`)
  }
  const raw = fs.readFileSync(manifestPath, 'utf8')
  return JSON.parse(raw) as TaxonomyManifest
}

/** Verify SHA-256 for a declared file. Returns false if missing or mismatch. */
export function verifyDeclaredFile(
  root: string,
  manifest: TaxonomyManifest,
  relativeName: string,
): { ok: boolean; expected?: string; actual?: string; path?: string } {
  const entry = manifest.files.find(
    (f) => f.name === relativeName || f.name.endsWith(relativeName.replace(/^data\//, '')),
  )
  if (!entry) return { ok: false }
  const abs = path.join(root, entry.name)
  if (!fs.existsSync(abs)) {
    const alt = path.join(root, relativeName)
    if (!fs.existsSync(alt)) return { ok: false, expected: entry.sha256, path: abs }
  }
  const filePath = fs.existsSync(abs) ? abs : path.join(root, relativeName)
  const actual = sha256File(filePath)
  const expected = entry.sha256.replace(/^sha256:/, '')
  return {
    ok: actual === expected,
    expected,
    actual,
    path: filePath,
  }
}

function safeReadJson<T>(abs: string, maxBytes = 12_000_000): T {
  const st = fs.statSync(abs)
  if (st.size > maxBytes) {
    throw new Error(`Archivo taxonomy demasiado grande: ${abs} (${st.size} bytes)`)
  }
  return JSON.parse(fs.readFileSync(abs, 'utf8')) as T
}

function layerOfFile(manifest: TaxonomyManifest, fileName: string): TaxonomyLayer | null {
  if (!manifest.layers) return null
  const base = fileName.replace(/^data\//, '')
  for (const [layer, files] of Object.entries(manifest.layers)) {
    if (files?.some((f) => f === base || f.endsWith(base))) {
      return layer as TaxonomyLayer
    }
  }
  return null
}

/**
 * Load light sample after checksum verification.
 * Does not load connections.json (huge).
 * Assessment mappings loaded for display only — never as path prereqs.
 */
export async function loadTaxonomyLight(root = resolveTaxonomyRoot()) {
  if (cached && cached.root === root && Date.now() - cached.loadedAt < 10 * 60 * 1000) {
    // Invalidate if dataset version changed on disk
    try {
      const m = loadManifest(root)
      if (m.datasetVersion === cached.datasetVersion) return cached
    } catch {
      /* reload */
    }
  }

  if (!fs.existsSync(path.join(root, 'data', 'manifest.json'))) {
    throw new Error('Currículo Chile no disponible (MIDOR_OS_TAXONOMY_PATH)')
  }

  const manifest = loadManifest(root)
  const datasetVersion = manifest.datasetVersion ?? manifest.version

  // Checksum change: drop cache (derived only — progress lives in Midor SQLite)
  if (lastDatasetVersion && lastDatasetVersion !== datasetVersion) {
    cached = null
  }
  lastDatasetVersion = datasetVersion

  const topicsCheck = verifyDeclaredFile(root, manifest, 'data/topics.json')
  if (!topicsCheck.ok) {
    throw new Error(
      `Checksum topics.json inválido (expected ${topicsCheck.expected}, got ${topicsCheck.actual})`,
    )
  }
  const depsCheck = verifyDeclaredFile(root, manifest, 'data/dependencies.json')
  if (!depsCheck.ok) {
    throw new Error('Checksum dependencies.json inválido')
  }

  type TopicRow = {
    id?: string
    code?: string
    title?: string
    name?: string
    nivel?: string
    level?: string
    area?: string
    asignatura?: string
  }
  const topicsRaw = safeReadJson<TopicRow[] | { topics?: TopicRow[] }>(topicsCheck.path!)
  const topicList = Array.isArray(topicsRaw) ? topicsRaw : topicsRaw.topics ?? []
  const topicsSample = topicList.slice(0, 500).map((t, i) => ({
    id: String(t.id ?? t.code ?? `t${i}`),
    title: String(t.title ?? t.name ?? t.id ?? ''),
    level: t.nivel ?? t.level,
    area: t.area ?? t.asignatura,
  }))

  type DepRow = {
    from?: string
    to?: string
    prerequisite?: string
    topic?: string
    source?: string
    layer?: string
  }
  const depsRaw = safeReadJson<DepRow[] | { dependencies?: DepRow[] }>(depsCheck.path!)
  const depList = Array.isArray(depsRaw) ? depsRaw : depsRaw.dependencies ?? []
  const structuralDeps = depList
    .slice(0, 2000)
    .map((d) => ({
      from: String(d.topic ?? d.from ?? ''),
      to: String(d.prerequisite ?? d.to ?? ''),
      layer: d.layer ?? 'derived-progression',
    }))
    .filter((d) => d.from && d.to)
    // Never treat assessment as structural
    .filter((d) => d.layer !== 'derived-alignment' && d.layer !== 'official-assessment')

  // Threads from learning-progressions (optional file)
  const threads: TaxonomyThread[] = []
  const progCheck = verifyDeclaredFile(root, manifest, 'data/learning-progressions.json')
  if (progCheck.ok && progCheck.path) {
    type Prog = {
      id?: string
      title?: string
      area?: string
      oaIds?: string[]
      layer?: string
      reviewStatus?: string
    }
    const progs = safeReadJson<Prog[]>(progCheck.path)
    for (const p of progs) {
      threads.push({
        id: String(p.id ?? ''),
        title: String(p.title ?? p.id),
        area: p.area,
        oaIds: p.oaIds ?? [],
        layer: (p.layer as TaxonomyLayer) || 'derived-progression',
        reviewStatus: p.reviewStatus ?? 'pending_review',
        canSeedPath: PATH_SAFE_LAYERS.includes(
          (p.layer as TaxonomyLayer) || 'derived-progression',
        ),
      })
    }
  }

  // Assessment mappings — load for provenance UI only
  const assessmentMappings: Array<{ id: string; program: string; oaId: string }> = []
  const mapCheck = verifyDeclaredFile(root, manifest, 'data/assessment-mappings.json')
  if (mapCheck.ok && mapCheck.path) {
    type MapRow = { id?: string; program?: string; oaId?: string; layer?: string }
    const maps = safeReadJson<MapRow[]>(mapCheck.path)
    for (const m of maps) {
      // Explicit: these never become prerequisites
      if (m.layer === 'derived-alignment' || m.program) {
        assessmentMappings.push({
          id: String(m.id ?? ''),
          program: String(m.program ?? 'assessment'),
          oaId: String(m.oaId ?? ''),
        })
      }
    }
  }

  cached = {
    root,
    manifest,
    datasetVersion,
    topicsSample,
    structuralDeps,
    threads,
    assessmentMappings,
    loadedAt: Date.now(),
  }
  return cached
}

/** List curriculum threads/progressions for onboarding (not assessment). */
export function listTaxonomyThreads(root?: string): TaxonomyThread[] {
  try {
    // Sync path: try cache or load sync-ish via deasync alternative — use cached or empty
    const r = root ?? resolveTaxonomyRoot()
    if (cached && cached.root === r) {
      return cached.threads.filter((t) => t.canSeedPath)
    }
    // Best-effort sync load of progressions only
    const manifest = loadManifest(r)
    const progCheck = verifyDeclaredFile(r, manifest, 'data/learning-progressions.json')
    if (!progCheck.ok || !progCheck.path) return []
    type Prog = {
      id?: string
      title?: string
      area?: string
      oaIds?: string[]
      layer?: string
      reviewStatus?: string
    }
    const progs = safeReadJson<Prog[]>(progCheck.path)
    return progs
      .map((p) => ({
        id: String(p.id ?? ''),
        title: String(p.title ?? p.id),
        area: p.area,
        oaIds: p.oaIds ?? [],
        layer: (p.layer as TaxonomyLayer) || 'derived-progression',
        reviewStatus: p.reviewStatus ?? 'pending_review',
        canSeedPath: PATH_SAFE_LAYERS.includes(
          (p.layer as TaxonomyLayer) || 'derived-progression',
        ),
      }))
      .filter((t) => t.canSeedPath)
  } catch {
    return []
  }
}

/**
 * Explain why a foundation OA is recommended before another.
 * Never uses assessment mappings as prereq edges.
 */
export async function explainFoundation(
  oaId: string,
  root = resolveTaxonomyRoot(),
): Promise<{
  oaId: string
  foundations: Array<{ id: string; reason: string; layer: string; reviewStatus: string }>
  assessmentNote: string | null
}> {
  const tax = await loadTaxonomyLight(root)
  const foundations = tax.structuralDeps
    .filter((d) => d.from === oaId)
    .map((d) => ({
      id: d.to,
      reason: `Dependencia estructural (${d.layer}): se recomienda dominar el fundamento antes.`,
      layer: d.layer,
      reviewStatus: d.layer === 'official-curriculum' ? 'official' : 'pending_review',
    }))
  const mapped = tax.assessmentMappings.filter((m) => m.oaId === oaId)
  return {
    oaId,
    foundations,
    assessmentNote: mapped.length
      ? `Hay ${mapped.length} mapping(s) de evaluación (${mapped.map((m) => m.program).join(', ')}). No se usan como prerrequisitos de ruta.`
      : null,
  }
}

/**
 * Suggest order/level hints by naive token overlap with personal nodes.
 * All matches are candidates with pending_review — never forced links.
 * Assessment mappings are never returned as order constraints.
 */
export async function suggestOrderHints(
  nodes: TaxonomyNodeHint[],
): Promise<OrderHint[]> {
  try {
    const tax = await loadTaxonomyLight()
    const hints: OrderHint[] = []

    for (const node of nodes) {
      const tokens = tokenize(`${node.title ?? ''} ${node.area ?? ''} ${node.text.slice(0, 200)}`)
      if (tokens.length < 2) continue

      let best: { id: string; title: string; score: number; level?: string } | null = null
      for (const t of tax.topicsSample) {
        const tt = tokenize(t.title)
        const overlap = tokens.filter((x) => tt.includes(x)).length
        if (overlap < 2) continue
        const score = overlap / Math.max(tokens.length, tt.length)
        if (!best || score > best.score) {
          best = { id: t.id, title: t.title, score, level: t.level }
        }
      }
      if (best && best.score >= 0.15) {
        // Ensure we never cite assessment mapping as foundation
        const isAssessmentOnly = tax.assessmentMappings.some(
          (m) => m.oaId === best!.id && !tax.topicsSample.find((t) => t.id === best!.id),
        )
        if (isAssessmentOnly) continue

        hints.push({
          nodeId: node.nodeId,
          oaId: best.id,
          suggestion: `Candidato OS: "${best.title}"${best.level ? ` (${best.level})` : ''} — coincidencia semántica débil; requiere revisión humana`,
          kind: 'derived',
          layer: 'derived-progression',
          confidence: Math.min(0.85, best.score),
          status: 'pending_review',
          reviewStatus: 'pending_review',
        })
      }
    }

    return hints.slice(0, 20)
  } catch {
    return []
  }
}

function tokenize(s: string): string[] {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .split(/[^a-z0-9áéíóúñü]+/i)
    .filter((w) => w.length > 3)
    .slice(0, 24)
}

/**
 * Optional reproducible snapshot of provenance (not full dataset).
 */
export async function writeTaxonomyProvenanceSnapshot(
  vaultRoot: string,
): Promise<string | null> {
  try {
    const tax = await loadTaxonomyLight()
    const dir = path.join(vaultRoot, 'wiki', 'learning')
    fs.mkdirSync(dir, { recursive: true })
    const out = path.join(dir, 'os-taxonomy-provenance.json')
    const payload = {
      adapterVersion: '2',
      root: tax.root,
      manifestVersion: tax.manifest.version,
      datasetVersion: tax.manifest.datasetVersion,
      source: tax.manifest.source,
      note: tax.manifest.note,
      layers: tax.manifest.layers ?? null,
      topicsSampled: tax.topicsSample.length,
      structuralDepsSampled: tax.structuralDeps.length,
      threads: tax.threads.length,
      assessmentMappingsLoaded: tax.assessmentMappings.length,
      verifiedFiles: ['data/topics.json', 'data/dependencies.json'],
      snapshottedAt: new Date().toISOString(),
      policy: {
        official: ['topics', 'programas', 'structural curriculum'],
        neverPrereq: ['assessment-mappings', 'SIMCE', 'PAES', 'derived-alignment'],
        derivedNeverOfficial: ['dependencies-llm.json', 'connections.json', 'pedagogical layers'],
        personalNodeLinks: 'candidates_pending_review_only',
        checksumChange: 'invalidates_adapter_cache_only_not_user_progress',
      },
    }
    fs.writeFileSync(out, JSON.stringify(payload, null, 2))
    return 'wiki/learning/os-taxonomy-provenance.json'
  } catch {
    return null
  }
}

export function explainRecommendationProvenance(opts: {
  oaId?: string
  layer?: string
  checksum?: string
}): string {
  const parts = [
    `Procedencia Taxonomy: capa=${opts.layer ?? 'unknown'}`,
    opts.oaId ? `OA=${opts.oaId}` : null,
    opts.checksum ? `checksum_dataset=${opts.checksum.slice(0, 16)}…` : null,
    'Los mappings SIMCE/PAES no son prerrequisitos.',
    'Hints derivados requieren revisión humana (pending_review).',
  ]
  return parts.filter(Boolean).join(' · ')
}

export function getTaxonomyStatus(root?: string) {
  try {
    const r = root ?? resolveTaxonomyRoot()
    const manifest = loadManifest(r)
    const topics = verifyDeclaredFile(r, manifest, 'data/topics.json')
    const deps = verifyDeclaredFile(r, manifest, 'data/dependencies.json')
    const depsLlmEntry = manifest.files.find((f) => f.name.includes('dependencies-llm'))
    const layers = manifest.layers
      ? Object.keys(manifest.layers)
      : []
    return {
      available: true,
      // Avoid leaking full home paths in health — basename only for default installs
      rootLabel: path.basename(r) || r,
      version: manifest.version,
      datasetVersion: manifest.datasetVersion,
      topicsOk: topics.ok,
      structuralDepsOk: deps.ok,
      hasDerivedLlmDeps: Boolean(depsLlmEntry),
      layers,
      policy: 'derived_not_official_assessment_never_prereq',
    }
  } catch (e) {
    return {
      available: false,
      error: e instanceof Error ? e.message : String(e),
    }
  }
}

/** Force cache drop (tests / checksum change). */
export function clearTaxonomyCache(): void {
  cached = null
  lastDatasetVersion = null
}

export function getLayerOfFile(manifest: TaxonomyManifest, fileName: string) {
  return layerOfFile(manifest, fileName)
}
