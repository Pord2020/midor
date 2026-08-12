'use client'

import { useCallback, useEffect, useState, Suspense } from 'react'
import { useSearchParams } from 'next/navigation'
import Link from 'next/link'
import {
  GitBranch,
  Loader2,
  Map,
  Route,
  Sparkles,
  Target,
  Download,
  Check,
  Brain,
  BookOpen,
} from 'lucide-react'
import PathsGraph, { type GraphDep, type GraphTopic } from '@/components/paths-graph'

interface Seed {
  id: string
  title: string | null
  area: string | null
  text: string
}

interface PathStep {
  step: number
  id: string
  title: string | null
  text: string
  area: string | null
  sourceType: string
  isTarget: boolean
}

function PathsPageInner() {
  const searchParams = useSearchParams()
  const seedFromUrl = searchParams.get('seed') ?? ''

  const [seeds, setSeeds] = useState<Seed[]>([])
  const [selected, setSelected] = useState<string>(seedFromUrl)
  const [path, setPath] = useState<PathStep[]>([])
  const [topics, setTopics] = useState<GraphTopic[]>([])
  const [edges, setEdges] = useState<GraphDep[]>([])
  const [loading, setLoading] = useState(true)
  const [inferring, setInferring] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [exportPath, setExportPath] = useState<string | null>(null)
  const [pathLoading, setPathLoading] = useState(false)
  const [query, setQuery] = useState('')
  const [tab, setTab] = useState<'path' | 'graph' | 'deps'>('path')

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const [seedsRes, graphRes] = await Promise.all([
        fetch('/api/learn/paths'),
        fetch('/api/learn/paths?graph=1'),
      ])
      const seedsData = await seedsRes.json()
      const graphData = await graphRes.json()
      setSeeds(seedsData.seeds ?? [])
      setTopics(graphData.topics ?? [])
      setEdges(graphData.dependencies ?? [])
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const loadPath = useCallback(async (seedId: string) => {
    setSelected(seedId)
    setPathLoading(true)
    setTab('path')
    try {
      const res = await fetch(`/api/learn/paths?seedId=${seedId}`)
      const data = await res.json()
      setPath(data.path ?? [])
    } finally {
      setPathLoading(false)
    }
  }, [])

  useEffect(() => {
    if (seedFromUrl) void loadPath(seedFromUrl)
  }, [seedFromUrl, loadPath])

  async function infer() {
    setInferring(true)
    try {
      await fetch('/api/learn/paths', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'infer', limit: 40 }),
      })
      await load()
      if (selected) await loadPath(selected)
    } finally {
      setInferring(false)
    }
  }

  async function exportTaxonomy() {
    setExporting(true)
    setExportPath(null)
    try {
      const res = await fetch('/api/learn/paths', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'export' }),
      })
      const data = await res.json()
      setExportPath(data.path ?? null)
    } finally {
      setExporting(false)
    }
  }

  const filtered = seeds.filter((s) => {
    if (!query.trim()) return true
    const q = query.toLowerCase()
    return (
      (s.title ?? '').toLowerCase().includes(q) ||
      (s.area ?? '').toLowerCase().includes(q) ||
      s.text.toLowerCase().includes(q)
    )
  })

  const pathIds = path.map((p) => p.id)

  return (
    <div className="midor-page max-w-7xl">
      <header className="midor-page-hero flex flex-col md:flex-row md:items-start md:justify-between gap-4">
        <div className="min-w-0">
          <p className="midor-section-label" style={{ color: 'var(--apple-purple)' }}>
            <Route size={14} strokeWidth={1.75} aria-hidden />
            Rutas
          </p>
          <h1 className="midor-title">Rutas de aprendizaje</h1>
          <p className="midor-subtitle">
            Elige un concepto meta y verás, en orden, qué debes dominar antes. Las dependencias se
            arman con wikilinks del vault y el proveedor de IA activo (también puedes declararlas
            en el frontmatter).
          </p>
        </div>
        <div className="flex flex-wrap gap-2 shrink-0">
          <Link href="/paths/universe" className="apple-btn apple-btn-secondary">
            Universo 3D
          </Link>
          <button
            onClick={exportTaxonomy}
            disabled={exporting}
            className="apple-btn apple-btn-secondary disabled:opacity-50"
            title="Exporta el grafo a wiki/learning/taxonomy.json"
          >
            {exporting ? <Loader2 size={16} className="animate-spin" /> : <Download size={16} />}
            Guardar grafo en vault
          </button>
          <button
            onClick={infer}
            disabled={inferring}
            className="apple-btn apple-btn-ask disabled:opacity-50"
          >
            {inferring ? <Loader2 size={16} className="animate-spin" /> : <Sparkles size={16} />}
            Sugerir dependencias (IA)
          </button>
        </div>
      </header>

      {exportPath && (
        <div className="mb-4 flex items-center gap-2 text-sm text-[var(--apple-green)] glass-card px-4 py-3">
          <Check size={16} className="relative z-10 shrink-0" />
          <span className="relative z-10">
            Exportado a <code className="text-[12px] opacity-90">{exportPath}</code>
          </span>
        </div>
      )}

      <div className="grid md:grid-cols-5 gap-6">
        <div className="md:col-span-2 space-y-3">
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filtrar conceptos…"
            className="w-full px-3 py-2 rounded-[12px] glass-thin text-sm text-zinc-100 placeholder:text-[var(--apple-label-tertiary)] focus:outline-none focus:border-violet-500"
          />
          <div className="glass-card max-h-[55vh] overflow-y-auto !rounded-[var(--radius-lg)]">
            <div className="relative z-10">
            {loading ? (
              <div className="p-8 text-center midor-body text-sm">
                <Loader2 className="animate-spin inline mr-2" size={16} /> Cargando
              </div>
            ) : filtered.length === 0 ? (
              <div className="p-8 text-center midor-body text-sm">
                Sin conceptos. Sincroniza el vault primero.
              </div>
            ) : (
              filtered.map((s) => (
                <button
                  key={s.id}
                  onClick={() => loadPath(s.id)}
                  className={`w-full text-left px-4 py-3 border-b border-[var(--apple-separator)] transition-colors duration-200 ${
                    selected === s.id
                      ? 'bg-[var(--apple-blue-soft)] border-l-2 border-l-[var(--apple-purple)]'
                      : 'hover:bg-[var(--apple-fill)]'
                  }`}
                >
                  <div className="text-[15px] font-medium text-[var(--apple-label)] tracking-[-0.015em] line-clamp-1">
                    {s.title}
                  </div>
                  <div className="text-[11px] text-[var(--apple-label-tertiary)] mt-0.5">
                    {s.area ?? 'sin área'}
                  </div>
                </button>
              ))
            )}
            </div>
          </div>
          <p className="text-[11px] text-[var(--apple-label-tertiary)] flex items-center gap-1">
            <GitBranch size={12} /> {edges.length} dependencias · {topics.length} nodos
          </p>
        </div>

        <div className="md:col-span-3 space-y-4">
          <div className="flex gap-1 p-1 rounded-full glass-thin w-fit">
            {(
              [
                ['path', 'Orden de estudio'],
                ['graph', 'Mapa visual'],
                ['deps', 'Dependencias'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                onClick={() => setTab(id)}
                className={`px-3.5 py-1.5 rounded-full text-xs font-medium transition-all duration-300 ${
                  tab === id
                    ? 'bg-indigo-700 text-white shadow-sm'
                    : 'text-[var(--apple-label-secondary)] hover:text-[var(--apple-label)]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {tab === 'graph' && (
            <PathsGraph
              topics={topics}
              dependencies={edges}
              highlightPath={pathIds}
              onSelect={(id) => void loadPath(id)}
            />
          )}

          {tab === 'deps' && (
            <div className="glass-card max-h-[55vh] overflow-y-auto">
              <div className="relative z-10">
              {edges.length === 0 ? (
                <div className="p-8 text-center midor-body text-sm">
                  Aún no hay dependencias. Pulsa &quot;Sugerir dependencias (IA)&quot;.
                </div>
              ) : (
                edges.slice(0, 200).map((e, i) => (
                  <div
                    key={`${e.topicId}-${e.prerequisiteId}-${i}`}
                    className="px-4 py-3 border-b border-[var(--apple-separator)] text-sm apple-lift-sm"
                  >
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-zinc-300 font-medium">
                        {e.prerequisiteName ?? e.prerequisiteId.slice(0, 8)}
                      </span>
                      <span className="text-zinc-600">→</span>
                      <span className="text-zinc-100 font-medium">
                        {e.topicName ?? e.topicId.slice(0, 8)}
                      </span>
                      <span
                        className={`text-[10px] px-1.5 py-0.5 rounded ${
                          e.strength === 'hard'
                            ? 'bg-orange-500/15 text-orange-400'
                            : 'bg-zinc-800 text-zinc-400'
                        }`}
                      >
                        {e.strength}
                      </span>
                    </div>
                    {e.reason && (
                      <p className="text-xs text-zinc-500 mt-1">{e.reason}</p>
                    )}
                  </div>
                ))
              )}
              </div>
            </div>
          )}

          {tab === 'path' && (
            <>
              {!selected ? (
                <div className="glass-card p-12 text-center border-dashed">
                  <div className="relative z-10">
                    <Map className="mx-auto text-[var(--apple-label-tertiary)] mb-3" size={32} />
                    <p className="midor-body text-sm">
                      Elige un concepto para ver su ruta ordenada (prerequisitos → meta)
                    </p>
                  </div>
                </div>
              ) : pathLoading ? (
                <div className="flex items-center justify-center py-24 text-[var(--apple-label-tertiary)]">
                  <Loader2 className="animate-spin mr-2" /> Calculando ruta…
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                    <h2 className="text-sm font-semibold text-[var(--apple-label-secondary)] flex items-center gap-2 tracking-[-0.01em]">
                      <Target size={14} className="text-[var(--apple-purple)]" />
                      Orden de estudio ({path.length} pasos)
                    </h2>
                    {path.length > 0 && (
                      <div className="flex flex-wrap gap-2">
                        <Link
                          href={`/feed?focus=${path[0].id}`}
                          className="apple-btn apple-btn-study text-xs"
                        >
                          <Brain size={12} /> Estudiar esta ruta
                        </Link>
                        {selected && (
                          <Link
                            href={`/nodes/${selected}`}
                            className="apple-btn apple-btn-secondary text-xs"
                          >
                            <BookOpen size={12} /> Ficha meta
                          </Link>
                        )}
                      </div>
                    )}
                  </div>
                  {path.map((step) => (
                    <div
                      key={step.id}
                      className={`glass-card apple-lift-sm p-4 ${
                        step.isTarget ? 'ring-1 ring-[var(--apple-purple)]/50' : ''
                      }`}
                    >
                      <div className="relative z-10 flex items-center gap-3">
                        <span className="flex h-7 w-7 items-center justify-center rounded-full glass-thin text-xs font-bold text-[var(--apple-label-secondary)]">
                          {step.step}
                        </span>
                        <div className="min-w-0 flex-1">
                          <Link
                            href={`/nodes/${step.id}`}
                            className="text-[15px] font-semibold text-[var(--apple-label)] tracking-[-0.015em] flex items-center gap-2 hover:text-[var(--apple-purple)]"
                          >
                            {step.title}
                            {step.isTarget && (
                              <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-indigo-700 text-white">
                                meta
                              </span>
                            )}
                          </Link>
                          <div className="text-[11px] text-[var(--apple-label-tertiary)]">
                            {step.area} · {step.sourceType}
                          </div>
                          <p className="text-[13px] text-[var(--apple-label-secondary)] mt-1 line-clamp-2">
                            {step.text}
                          </p>
                        </div>
                      </div>
                    </div>
                  ))}
                  {path.length <= 1 && (
                    <p className="text-xs text-amber-500/80 mt-2">
                      Este concepto aún no tiene dependencias. Pulsa &quot;Sugerir dependencias
                      (IA)&quot; o declara <code>prerequisites</code> en el frontmatter.
                    </p>
                  )}
                  {path.length > 1 && (
                    <button
                      onClick={() => setTab('graph')}
                      className="text-xs text-violet-400 hover:underline"
                    >
                      Ver en el mapa visual →
                    </button>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  )
}

export default function PathsPage() {
  return (
    <Suspense
      fallback={
        <div className="flex items-center justify-center min-h-screen text-[var(--apple-label-tertiary)]">
          <Loader2 className="animate-spin mr-2" /> Cargando rutas…
        </div>
      }
    >
      <PathsPageInner />
    </Suspense>
  )
}
