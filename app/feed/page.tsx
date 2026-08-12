'use client'

import { useCallback, useEffect, useState, Suspense } from 'react'
import { useSearchParams } from 'next/navigation'
import Link from 'next/link'
import {
  Brain,
  ChevronDown,
  ExternalLink,
  Loader2,
  Sparkles,
  ThumbsDown,
  ThumbsUp,
  Youtube,
} from 'lucide-react'
import { displayAuthor, originLabel, parseEntities, typeLabel } from '@/lib/resource'

interface FeedItem {
  id: string
  title: string | null
  text: string
  sourceType: string
  area: string | null
  vaultPath: string | null
  authorHandle: string | null
  authorName: string | null
  entities: string | null
  categories: Array<{ name: string; color: string }>
}

function FeedInner() {
  const searchParams = useSearchParams()
  const focusId = searchParams.get('focus')
  const areaParam = searchParams.get('area') ?? ''

  const [items, setItems] = useState<FeedItem[]>([])
  const [index, setIndex] = useState(0)
  const [loading, setLoading] = useState(true)
  const [filter, setFilter] = useState<'mix' | 'concepto' | 'fuente' | 'deepen'>('mix')
  const [area, setArea] = useState(areaParam)
  const [areas, setAreas] = useState<string[]>([])
  const [expanded, setExpanded] = useState(false)
  const [deepen, setDeepen] = useState<Set<string>>(new Set())
  const [saving, setSaving] = useState(false)

  const loadState = useCallback(async () => {
    try {
      const res = await fetch('/api/feed/state')
      const data = await res.json()
      setDeepen(new Set(data.deepen ?? []))
    } catch {
      /* ignore */
    }
  }, [])

  const load = useCallback(async () => {
    setLoading(true)
    try {
      await loadState()
      const params = new URLSearchParams({ limit: '60', sort: 'newest', source: 'vault' })
      if (filter === 'concepto' || filter === 'fuente') params.set('sourceType', filter)
      const res = await fetch(`/api/bookmarks?${params}`)
      const data = await res.json()
      let list = (data.bookmarks ?? []) as FeedItem[]
      const allAreas = [
        ...new Set(list.map((b) => b.area).filter(Boolean) as string[]),
      ].sort()
      setAreas(allAreas)
      if (area) list = list.filter((b) => b.area === area)
      list = list.filter((b) => b.text && b.text.length > 40)

      // Apply persisted state after we have it from parallel loadState
      const stateRes = await fetch('/api/feed/state')
      const state = await stateRes.json()
      const passedSet = new Set<string>(state.passed ?? [])
      const deepenSet = new Set<string>(state.deepen ?? [])
      setDeepen(deepenSet)

      if (filter === 'deepen') {
        list = list.filter((b) => deepenSet.has(b.id))
      } else {
        // Skip already passed (unless focused)
        list = list.filter((b) => !passedSet.has(b.id) || b.id === focusId)
      }

      if (focusId) {
        const i = list.findIndex((b) => b.id === focusId)
        if (i > 0) {
          const [focused] = list.splice(i, 1)
          list.unshift(focused)
        } else if (i < 0) {
          // focus not in filtered list — fetch single
          const one = await fetch(`/api/nodes/${focusId}`).then((r) => r.json()).catch(() => null)
          if (one?.node) {
            list.unshift({
              id: one.node.id,
              title: one.node.title,
              text: one.node.text,
              sourceType: one.node.sourceType,
              area: one.node.area,
              vaultPath: one.node.vaultPath,
              authorHandle: one.node.authorHandle,
              authorName: one.node.authorName,
              entities: one.node.entities,
              categories: one.node.categories ?? [],
            })
          }
        }
      }

      setItems(list)
      setIndex(0)
      setExpanded(false)
    } finally {
      setLoading(false)
    }
  }, [filter, area, focusId, loadState])

  useEffect(() => {
    void load()
  }, [load])

  // Tendencias / deep-links: ?area=Dominio
  useEffect(() => {
    if (areaParam !== area) setArea(areaParam)
    // only when URL area changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [areaParam])

  const item = items[index]
  const res = item ? parseEntities(item.entities) : null
  const author = item ? displayAuthor(item) : null

  function next() {
    setExpanded(false)
    setIndex((i) => Math.min(i + 1, Math.max(items.length - 1, 0)))
  }

  async function record(action: 'pass' | 'deepen') {
    if (!item || saving) return
    setSaving(true)
    try {
      const r = await fetch('/api/feed/state', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, nodeId: item.id }),
      })
      const data = await r.json()
      setDeepen(new Set(data.deepen ?? []))
      if (action === 'pass') {
        // remove from local list
        setItems((prev) => prev.filter((x) => x.id !== item.id))
        setIndex((i) => Math.min(i, Math.max(0, items.length - 2)))
      } else {
        next()
      }
    } finally {
      setSaving(false)
    }
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-screen text-[var(--apple-label-tertiary)]">
        <Loader2 className="animate-spin mr-2" /> Cargando feed…
      </div>
    )
  }

  return (
    <div className="midor-page max-w-2xl">
      <header className="midor-page-hero">
        <p className="midor-section-label" style={{ color: 'var(--apple-green)' }}>
          <Brain size={14} strokeWidth={1.75} aria-hidden />
          Feed de estudio
        </p>
        <h1 className="midor-title">¿Qué estudiar hoy?</h1>
        <p className="midor-subtitle">
          Timeline de temáticas. Cada nodo puede abrir un <strong>plan de estudios</strong> (clases,
          ejercicios y evaluación), no solo el texto crudo del vault.
          {deepen.size > 0 && (
            <span className="text-[var(--apple-green)]"> · {deepen.size} para profundizar</span>
          )}
        </p>
      </header>

      <div className="flex flex-wrap gap-2 mb-6">
        {(['mix', 'concepto', 'fuente', 'deepen'] as const).map((f) => (
          <button
            key={f}
            onClick={() => setFilter(f)}
            className={`apple-btn text-xs ${
              filter === f
                ? 'apple-btn-study'
                : 'apple-btn-secondary'
            }`}
          >
            {f === 'mix'
              ? 'Mix'
              : f === 'concepto'
                ? 'Conceptos'
                : f === 'fuente'
                  ? 'Fuentes'
                  : `Cola (${deepen.size})`}
          </button>
        ))}
        <select
          aria-label="Filtrar por dominio"
          value={area}
          onChange={(e) => setArea(e.target.value)}
          className="px-3.5 py-2 rounded-full text-xs glass-thin text-[var(--apple-label-secondary)]"
        >
          <option value="">Todos los dominios</option>
          {areas.map((a) => (
            <option key={a} value={a}>
              {a}
            </option>
          ))}
        </select>
      </div>

      {!item ? (
        <div className="glass-card p-12 text-center midor-body border-dashed">
          <div className="relative z-10">
          {filter === 'deepen'
            ? 'Aún no hay nodos en tu cola. Marca “Profundizar” en el feed.'
            : 'No hay nodos en el feed. Sincroniza el vault en Capturar.'}
          </div>
        </div>
      ) : (
        <>
          <div className="text-[11px] text-[var(--apple-label-tertiary)] mb-2 tabular-nums">
            {index + 1} / {items.length}
            {deepen.has(item.id) && (
              <span className="text-[var(--apple-green)] ml-2">· en cola de profundizar</span>
            )}
          </div>

          <article className="glass-card apple-lift-sm p-6 md:p-8">
            <div className="relative z-10">
            <div className="flex items-center gap-2 flex-wrap mb-3">
              <span className="text-[10px] uppercase font-bold tracking-wide px-2 py-0.5 rounded-full glass-thin text-[var(--apple-label-secondary)]">
                {typeLabel(item.sourceType)}
              </span>
              {res?.origin && (
                <span className="text-[10px] text-zinc-500 flex items-center gap-1">
                  {res.origin === 'youtube' && <Youtube size={11} className="text-red-400" />}
                  {originLabel(res.origin)}
                </span>
              )}
              {item.area && <span className="text-[10px] text-zinc-500">{item.area}</span>}
            </div>

            <Link href={`/nodes/${item.id}`}>
              <h2 className="text-xl font-bold text-[var(--apple-label)] leading-snug mb-2 hover:text-emerald-200">
                {item.title}
              </h2>
            </Link>
            {author && <p className="text-sm text-zinc-400 mb-3">{author}</p>}

            <p
              className={`text-sm text-zinc-300 leading-relaxed ${expanded ? '' : 'line-clamp-5'}`}
            >
              {item.text}
            </p>
            {item.text.length > 200 && (
              <button
                onClick={() => setExpanded((e) => !e)}
                className="mt-2 text-xs text-indigo-400 flex items-center gap-1"
              >
                {expanded ? 'Menos' : 'Leer más'}{' '}
                <ChevronDown size={12} className={expanded ? 'rotate-180' : ''} />
              </button>
            )}

            <div className="mt-4 grid grid-cols-1 gap-2">
              <Link
                href={`/learn/${item.id}`}
                className="apple-btn apple-btn-study w-full"
              >
                <Sparkles size={14} />
                Plan de estudios (clases · ejercicios · evaluación)
              </Link>
              {res?.sourceUrl && (
                <a
                  href={res.sourceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="apple-btn apple-btn-primary w-full"
                >
                  <ExternalLink size={14} />
                  Abrir fuente externa
                </a>
              )}
            </div>

            <div className="mt-4 grid grid-cols-2 gap-3">
              <button
                onClick={() => void record('pass')}
                disabled={saving}
                className="apple-btn apple-btn-secondary disabled:opacity-50"
              >
                <ThumbsDown size={15} /> Pasar
              </button>
              <button
                onClick={() => void record('deepen')}
                disabled={saving}
                className="apple-btn apple-btn-study disabled:opacity-50"
              >
                <ThumbsUp size={15} /> Profundizar
              </button>
            </div>

            <div className="mt-3 flex justify-center gap-4 text-xs">
              <Link
                href={`/paths?seed=${item.id}`}
                className="text-[var(--apple-purple)] hover:underline"
              >
                Ver ruta
              </Link>
              <Link
                href={`/nodes/${item.id}`}
                className="text-[var(--apple-label-secondary)] hover:underline"
              >
                Ficha del nodo
              </Link>
              <Link
                href={`/ask?q=${encodeURIComponent(`Resume y dime por qué importa: ${item.title}`)}`}
                className="text-[var(--apple-purple)] hover:underline flex items-center gap-1"
              >
                <Sparkles size={12} /> Preguntar
              </Link>
            </div>
            </div>
          </article>

          <button
            onClick={next}
            disabled={index >= items.length - 1}
            className="mt-4 w-full py-2 text-xs text-zinc-500 hover:text-zinc-300 disabled:opacity-30"
          >
            Siguiente tema →
          </button>
        </>
      )}
    </div>
  )
}

export default function FeedPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center text-zinc-500">
          <Loader2 className="animate-spin" />
        </div>
      }
    >
      <FeedInner />
    </Suspense>
  )
}
