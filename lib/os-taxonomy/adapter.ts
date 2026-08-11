/**
 * Read-only, versioned adapter for Currículo Chile (OS taxonomy).
 * Verifies SHA-256 from manifest before loading declared files.
 * Never treats LLM-derived dependencies as official.
 */

import crypto from 'crypto'
import fs from 'fs'
import path from 'path'

export type TaxonomyManifest = {
  version: string
  datasetVersion?: string
  generatedAt?: string
  source?: string
  note?: string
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
  confidence: number
  status: 'pending_review'
}

const DEFAULT_ROOT =
  process.env.MIDOR_OS_TAXONOMY_PATH ??
  '/Users/witi/curriculo-chile'

let cached: {
  root: string
  manifest: TaxonomyManifest
  topicsSample: Array<{ id: string; title: string; level?: string; area?: string }>
  structuralDeps: Array<{ from: string; to: string }>
  loadedAt: number
} | null = null

function sha256File(abs: string): string {
  const hash = crypto.createHash('sha256')
  hash.update(fs.readFileSync(abs))
  return hash.digest('hex')
}

export function resolveTaxonomyRoot(override?: string): string {
  return path.resolve(override || DEFAULT_ROOT)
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
  // manifest names are like "data/topics.json"
  const abs = path.join(root, entry.name)
  if (!fs.existsSync(abs)) {
    // try relative without data/ prefix duplication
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

/**
 * Load a light sample of topics + structural deps after checksum verification.
 * Does not load connections.json (huge) or materials.
 */
export async function loadTaxonomyLight(root = resolveTaxonomyRoot()) {
  if (cached && cached.root === root && Date.now() - cached.loadedAt < 10 * 60 * 1000) {
    return cached
  }

  if (!fs.existsSync(path.join(root, 'data', 'manifest.json'))) {
    throw new Error('Currículo Chile no disponible (MIDOR_OS_TAXONOMY_PATH)')
  }

  const manifest = loadManifest(root)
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

  // topics.json can be large — sample first N with titles
  type TopicRow = { id?: string; code?: string; title?: string; name?: string; nivel?: string; level?: string; area?: string; asignatura?: string }
  const topicsRaw = safeReadJson<TopicRow[] | { topics?: TopicRow[] }>(topicsCheck.path!)
  const topicList = Array.isArray(topicsRaw) ? topicsRaw : topicsRaw.topics ?? []
  const topicsSample = topicList.slice(0, 500).map((t, i) => ({
    id: String(t.id ?? t.code ?? `t${i}`),
    title: String(t.title ?? t.name ?? t.id ?? ''),
    level: t.nivel ?? t.level,
    area: t.area ?? t.asignatura,
  }))

  type DepRow = { from?: string; to?: string; prerequisite?: string; topic?: string; source?: string }
  const depsRaw = safeReadJson<DepRow[] | { dependencies?: DepRow[] }>(depsCheck.path!)
  const depList = Array.isArray(depsRaw) ? depsRaw : depsRaw.dependencies ?? []
  const structuralDeps = depList.slice(0, 2000).map((d) => ({
    from: String(d.topic ?? d.from ?? ''),
    to: String(d.prerequisite ?? d.to ?? ''),
  })).filter((d) => d.from && d.to)

  cached = {
    root,
    manifest,
    topicsSample,
    structuralDeps,
    loadedAt: Date.now(),
  }
  return cached
}

/**
 * Suggest order/level hints by naive token overlap with personal nodes.
 * All matches are candidates with pending_review — never forced links.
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
        hints.push({
          nodeId: node.nodeId,
          oaId: best.id,
          suggestion: `Candidato OS: "${best.title}"${best.level ? ` (${best.level})` : ''} — coincidencia semántica débil; requiere revisión`,
          kind: 'derived',
          confidence: Math.min(0.85, best.score),
          status: 'pending_review',
        })
      }
    }

    // Structural: if two nodes map to OAs with a structural dep, mention unlock order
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
 * Writes a small JSON under the Midor vault if allowed.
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
      adapterVersion: '1',
      root: tax.root,
      manifestVersion: tax.manifest.version,
      datasetVersion: tax.manifest.datasetVersion,
      source: tax.manifest.source,
      note: tax.manifest.note,
      topicsSampled: tax.topicsSample.length,
      structuralDepsSampled: tax.structuralDeps.length,
      verifiedFiles: ['data/topics.json', 'data/dependencies.json'],
      snapshottedAt: new Date().toISOString(),
      policy: {
        official: ['topics', 'structural dependencies'],
        derivedNeverOfficial: ['dependencies-llm.json', 'connections.json', 'pedagogical layers'],
        personalNodeLinks: 'candidates_pending_review_only',
      },
    }
    fs.writeFileSync(out, JSON.stringify(payload, null, 2))
    return 'wiki/learning/os-taxonomy-provenance.json'
  } catch {
    return null
  }
}

export function getTaxonomyStatus() {
  try {
    const root = resolveTaxonomyRoot()
    const manifest = loadManifest(root)
    const topics = verifyDeclaredFile(root, manifest, 'data/topics.json')
    const deps = verifyDeclaredFile(root, manifest, 'data/dependencies.json')
    const depsLlmEntry = manifest.files.find((f) => f.name.includes('dependencies-llm'))
    return {
      available: true,
      root,
      version: manifest.version,
      datasetVersion: manifest.datasetVersion,
      topicsOk: topics.ok,
      structuralDepsOk: deps.ok,
      hasDerivedLlmDeps: Boolean(depsLlmEntry),
      policy: 'derived_not_official',
    }
  } catch (e) {
    return {
      available: false,
      error: e instanceof Error ? e.message : String(e),
    }
  }
}
