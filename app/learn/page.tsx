'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import {
  BookOpen,
  Brain,
  CheckCircle2,
  ChevronRight,
  Clock,
  GraduationCap,
  Loader2,
  Plus,
  RefreshCw,
  Route,
  Sparkles,
  Target,
} from 'lucide-react'

type Goal = {
  id: string
  title: string
  level: string
  minutesPerDay: number
  paths?: Array<{ id: string; title: string; status: string; version: number }>
}

type PathRow = {
  id: string
  title: string
  status: string
  level: string
  version: number
  steps: Array<{ id: string; order: number; title: string; phase: string }>
  enrollments: Array<{ id: string; resumeStepOrder: number; masteryScore: number }>
  goal?: { id: string; title: string } | null
}

type Today = {
  dueCards: Array<{
    id: string
    front: string
    back: string
    bookmark: { id: string; title: string | null } | null
    overdue?: boolean
  }>
  continuePaths: Array<{
    pathId: string
    pathTitle: string
    resumeStepOrder: number
    resumeStep: { id: string; title: string; order: number } | null
    masteryScore: number
    stepsDone: number
    stepsTotal: number
    needsReinforcement?: boolean
  }>
  minutesBudget?: number
  minutesPlanned?: number
  emptyGuidance?: string | null
  summary: {
    dueCount: number
    pathCount: number
    goalCount: number
    minutesBudget?: number
    minutesPlanned?: number
  }
}

type Seed = { id: string; title: string | null; area: string | null; text: string }

type TaxonomyThread = {
  id: string
  title: string
  area?: string
  oaIds: string[]
  reviewStatus: string
}

export default function LearnCenterPage() {
  const router = useRouter()
  const [loading, setLoading] = useState(true)
  const [today, setToday] = useState<Today | null>(null)
  const [paths, setPaths] = useState<PathRow[]>([])
  const [goals, setGoals] = useState<Goal[]>([])
  const [taxonomy, setTaxonomy] = useState<{
    available?: boolean
    version?: string
    degraded?: boolean
    error?: string
    policy?: string
  } | null>(null)
  const [error, setError] = useState('')
  const [seeds, setSeeds] = useState<Seed[]>([])
  const [showCreate, setShowCreate] = useState(false)
  const [creating, setCreating] = useState(false)
  const [title, setTitle] = useState('')
  const [level, setLevel] = useState('intermedio')
  const [minutes, setMinutes] = useState(25)
  const [purpose, setPurpose] = useState('understand')
  const [horizonDays, setHorizonDays] = useState(30)
  const [freeText, setFreeText] = useState('')
  const [sourceMode, setSourceMode] = useState<'bookmarks' | 'free_text' | 'taxonomy_thread'>('bookmarks')
  const [threads, setThreads] = useState<TaxonomyThread[]>([])
  const [selectedThread, setSelectedThread] = useState('')
  const [selectedSeeds, setSelectedSeeds] = useState<string[]>([])
  const [reviewCard, setReviewCard] = useState<(Today['dueCards'][0]) | null>(null)
  const [showAnswer, setShowAnswer] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const [hubRes, seedsRes] = await Promise.all([
        fetch('/api/learn/center'),
        fetch('/api/learn/paths'),
      ])
      const hub = await hubRes.json()
      const seedsData = await seedsRes.json()
      if (hub.error) throw new Error(hub.error)
      setToday(hub.today)
      setPaths(hub.paths ?? [])
      setGoals(hub.goals ?? [])
      setTaxonomy(hub.taxonomy ?? null)
      setSeeds(seedsData.seeds ?? [])
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error al cargar')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  async function createPath() {
    if (!title.trim()) {
      setError('Indica un título para la meta')
      return
    }
    if (sourceMode === 'bookmarks' && selectedSeeds.length === 0) {
      setError('Elige al menos un nodo del Second Brain, o cambia a texto libre / Taxonomy')
      return
    }
    if (sourceMode === 'free_text' && freeText.trim().length < 3) {
      setError('Escribe qué quieres aprender (texto libre con al menos unas palabras)')
      return
    }
    setCreating(true)
    setError('')
    try {
      const pRes = await fetch('/api/learn/center', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'create_goal_and_path',
          title: title.trim(),
          purpose,
          horizonDays,
          sourceMode,
          freeTextQuery: freeText.trim() || undefined,
          seedIds: sourceMode === 'bookmarks' ? selectedSeeds : selectedSeeds,
          level,
          minutesPerDay: minutes,
        }),
      })
      const pData = await pRes.json()
      if (!pRes.ok) throw new Error(pData.error || 'Error al crear meta y ruta')
      setShowCreate(false)
      setTitle('')
      setSelectedSeeds([])
      setFreeText('')
      await load()
      if (pData.path?.id) {
        router.push(`/learn/paths/${pData.path.id}`)
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error')
    } finally {
      setCreating(false)
    }
  }

  async function openCreate() {
    setShowCreate(true)
    try {
      const res = await fetch('/api/learn/center?view=taxonomy_threads')
      const data = await res.json()
      setThreads(data.threads ?? [])
      if (data.taxonomy) setTaxonomy(data.taxonomy)
    } catch {
      /* optional */
    }
  }

  async function searchFreeText(q: string) {
    setFreeText(q)
    if (q.trim().length < 3) return
    try {
      const res = await fetch(
        `/api/learn/center?view=search_seeds&q=${encodeURIComponent(q.trim())}`,
      )
      const data = await res.json()
      if (data.seeds?.length) {
        setSeeds((prev) => {
          const map = new Map(prev.map((s) => [s.id, s]))
          for (const s of data.seeds as Seed[]) map.set(s.id, s)
          return [...map.values()]
        })
        setSelectedSeeds((data.seeds as Seed[]).map((s) => s.id).slice(0, 8))
      }
    } catch {
      /* */
    }
  }

  async function review(quality: number) {
    if (!reviewCard) return
    await fetch('/api/learn/cards', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'review', cardId: reviewCard.id, quality }),
    })
    setReviewCard(null)
    setShowAnswer(false)
    await load()
  }

  function toggleSeed(id: string) {
    setSelectedSeeds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id].slice(0, 8),
    )
  }

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center gap-2 text-[var(--apple-label-tertiary)]">
        <Loader2 className="animate-spin" size={18} />
        Cargando Centro de Aprendizaje…
      </div>
    )
  }

  return (
    <div className="min-h-screen">
      <div className="midor-page max-w-4xl">
        <header className="midor-page-hero flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
          <div className="min-w-0">
            <p className="midor-section-label" style={{ color: 'var(--apple-blue)' }}>
              <GraduationCap size={14} strokeWidth={1.75} aria-hidden />
              Aprendizaje activo
            </p>
            <h1 className="midor-title">Centro de Aprendizaje</h1>
            <p className="midor-subtitle">
              Metas, rutas, lecciones, quizzes, tutor y repaso espaciado — con el Second Brain como fuente.
            </p>
          </div>
          <div className="flex gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void load()}
              className="apple-btn apple-btn-secondary"
              aria-label="Actualizar"
            >
              <RefreshCw size={14} />
            </button>
            <button
              type="button"
              onClick={() => void openCreate()}
              className="apple-btn apple-btn-primary"
            >
              <Plus size={14} />
              Nueva meta
            </button>
          </div>
        </header>

        {error && (
          <div className="mb-4 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300" role="alert">
            {error}
          </div>
        )}

        {/* Para hoy */}
        <section className="mb-8" aria-labelledby="today-heading">
          <h2 id="today-heading" className="text-lg font-semibold text-[var(--apple-label)] mb-3 flex items-center gap-2">
            <Clock size={18} />
            Para hoy
          </h2>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-4">
            <div className="glass-thin rounded-2xl p-4">
              <p className="text-xs text-[var(--apple-label-tertiary)]">Repaso due</p>
              <p className="text-2xl font-semibold tabular-nums">{today?.summary.dueCount ?? 0}</p>
            </div>
            <div className="glass-thin rounded-2xl p-4">
              <p className="text-xs text-[var(--apple-label-tertiary)]">Rutas hoy</p>
              <p className="text-2xl font-semibold tabular-nums">{today?.summary.pathCount ?? 0}</p>
            </div>
            <div className="glass-thin rounded-2xl p-4">
              <p className="text-xs text-[var(--apple-label-tertiary)]">Minutos plan</p>
              <p className="text-2xl font-semibold tabular-nums">
                {today?.minutesPlanned ?? today?.summary.minutesPlanned ?? 0}
                <span className="text-sm font-normal text-[var(--apple-label-tertiary)]">
                  /{today?.minutesBudget ?? today?.summary.minutesBudget ?? 25}
                </span>
              </p>
            </div>
            <div className="glass-thin rounded-2xl p-4">
              <p className="text-xs text-[var(--apple-label-tertiary)]">Metas</p>
              <p className="text-2xl font-semibold tabular-nums">{today?.summary.goalCount ?? 0}</p>
            </div>
          </div>

          {(today?.continuePaths?.length ?? 0) > 0 && (
            <div className="space-y-2 mb-4">
              <h3 className="text-sm font-medium text-[var(--apple-label-secondary)]">Continuar rutas</h3>
              {today!.continuePaths.map((p) => (
                <Link
                  key={p.pathId}
                  href={`/learn/paths/${p.pathId}`}
                  className="flex items-center justify-between gap-3 glass-thin rounded-xl px-4 py-3 hover:bg-white/5 transition-colors"
                >
                  <div className="min-w-0">
                    <p className="font-medium truncate">{p.pathTitle}</p>
                    <p className="text-xs text-[var(--apple-label-tertiary)]">
                      Paso {p.resumeStepOrder}: {p.resumeStep?.title ?? '—'} · dominio{' '}
                      {Math.round((p.masteryScore ?? 0) * 100)}% · {p.stepsDone}/{p.stepsTotal}
                    </p>
                  </div>
                  <ChevronRight size={16} className="shrink-0 opacity-50" />
                </Link>
              ))}
            </div>
          )}

          {(today?.dueCards?.length ?? 0) > 0 && (
            <div className="space-y-2">
              <h3 className="text-sm font-medium text-[var(--apple-label-secondary)]">Repaso espaciado</h3>
              {today!.dueCards.slice(0, 5).map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => {
                    setReviewCard(c)
                    setShowAnswer(false)
                  }}
                  className="w-full text-left glass-thin rounded-xl px-4 py-3 hover:bg-white/5"
                >
                  <p className="text-sm">{c.front}</p>
                  <p className="text-xs text-[var(--apple-label-tertiary)] mt-1">
                    {c.bookmark?.title ?? 'Tarjeta'}
                  </p>
                </button>
              ))}
            </div>
          )}

          {!today?.continuePaths?.length && !today?.dueCards?.length && (
            <p className="text-sm text-[var(--apple-label-tertiary)]">
              {today?.emptyGuidance ??
                'Nada pendiente. Crea una meta o genera tarjetas desde un nodo del Second Brain.'}
            </p>
          )}
        </section>

        {/* Rutas */}
        <section className="mb-8" aria-labelledby="paths-heading">
          <h2 id="paths-heading" className="text-lg font-semibold mb-3 flex items-center gap-2">
            <Route size={18} />
            Mis rutas
          </h2>
          {paths.length === 0 ? (
            <p className="text-sm text-[var(--apple-label-tertiary)]">
              Aún no hay rutas. Elige nodos del Second Brain y genera una secuencia.
            </p>
          ) : (
            <ul className="space-y-2">
              {paths.map((p) => {
                const enr = p.enrollments[0]
                return (
                  <li key={p.id}>
                    <Link
                      href={`/learn/paths/${p.id}`}
                      className="flex items-center justify-between gap-3 glass-thin rounded-xl px-4 py-3 hover:bg-white/5"
                    >
                      <div className="min-w-0">
                        <p className="font-medium truncate">{p.title}</p>
                        <p className="text-xs text-[var(--apple-label-tertiary)]">
                          v{p.version} · {p.level} · {p.steps.length} unidades · {p.status}
                          {enr ? ` · reanudar paso ${enr.resumeStepOrder}` : ''}
                        </p>
                      </div>
                      <ChevronRight size={16} className="opacity-50" />
                    </Link>
                  </li>
                )
              })}
            </ul>
          )}
        </section>

        {/* Atajos */}
        <section className="mb-8 grid sm:grid-cols-2 gap-3">
          <Link href="/feed" className="glass-thin rounded-2xl p-4 hover:bg-white/5 flex gap-3 items-start">
            <Brain size={18} className="mt-0.5 shrink-0" />
            <div>
              <p className="font-medium">Feed de estudio</p>
              <p className="text-xs text-[var(--apple-label-tertiary)]">Cola y tarjetas del grafo</p>
            </div>
          </Link>
          <Link href="/paths" className="glass-thin rounded-2xl p-4 hover:bg-white/5 flex gap-3 items-start">
            <Target size={18} className="mt-0.5 shrink-0" />
            <div>
              <p className="font-medium">Rutas 2D / Universo</p>
              <p className="text-xs text-[var(--apple-label-tertiary)]">Explorar prerequisitos</p>
            </div>
          </Link>
        </section>

        {taxonomy && (
          <p className="text-xs text-[var(--apple-label-tertiary)] mb-8">
            OS Taxonomy (Currículo Chile):{' '}
            {taxonomy.available
              ? `disponible · ${taxonomy.version ?? 'ok'} · solo lectura + SHA-256 · ${taxonomy.policy ?? 'derived_not_official'}`
              : `no disponible — ${taxonomy.error ?? 'opcional; rutas usan grafo personal'}`}
          </p>
        )}

        {/* Create modal */}
        {showCreate && (
          <div
            className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 p-4"
            role="dialog"
            aria-modal="true"
            aria-labelledby="create-path-title"
          >
            <div className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-2xl bg-[var(--apple-bg-elevated,#1c1c1e)] border border-white/10 p-5 space-y-4">
              <h2 id="create-path-title" className="text-lg font-semibold flex items-center gap-2">
                <Sparkles size={18} />
                Nueva meta y ruta
              </h2>
              <label className="block space-y-1">
                <span className="text-xs text-[var(--apple-label-tertiary)]">¿Qué quieres aprender?</span>
                <input
                  className="w-full px-3 py-2.5 rounded-xl glass-thin text-sm"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Ej. Fundamentos de RAG"
                />
              </label>
              <div className="grid grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="text-xs text-[var(--apple-label-tertiary)]">Nivel actual</span>
                  <select
                    className="w-full px-3 py-2.5 rounded-xl glass-thin text-sm"
                    value={level}
                    onChange={(e) => setLevel(e.target.value)}
                  >
                    <option value="intro">Intro</option>
                    <option value="intermedio">Intermedio</option>
                    <option value="avanzado">Avanzado</option>
                  </select>
                </label>
                <label className="block space-y-1">
                  <span className="text-xs text-[var(--apple-label-tertiary)]">Minutos / día</span>
                  <input
                    type="number"
                    min={5}
                    max={240}
                    className="w-full px-3 py-2.5 rounded-xl glass-thin text-sm"
                    value={minutes}
                    onChange={(e) => setMinutes(Number(e.target.value) || 25)}
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-xs text-[var(--apple-label-tertiary)]">Propósito</span>
                  <select
                    className="w-full px-3 py-2.5 rounded-xl glass-thin text-sm"
                    value={purpose}
                    onChange={(e) => setPurpose(e.target.value)}
                  >
                    <option value="understand">Entender</option>
                    <option value="apply">Aplicar</option>
                    <option value="teach">Enseñar</option>
                    <option value="explore">Explorar</option>
                  </select>
                </label>
                <label className="block space-y-1">
                  <span className="text-xs text-[var(--apple-label-tertiary)]">Horizonte (días)</span>
                  <input
                    type="number"
                    min={7}
                    max={365}
                    className="w-full px-3 py-2.5 rounded-xl glass-thin text-sm"
                    value={horizonDays}
                    onChange={(e) => setHorizonDays(Number(e.target.value) || 30)}
                  />
                </label>
              </div>
              <fieldset className="space-y-2">
                <legend className="text-xs text-[var(--apple-label-tertiary)]">Origen de la ruta</legend>
                <div className="flex flex-wrap gap-2">
                  {(
                    [
                      ['bookmarks', 'Bookmarks'],
                      ['free_text', 'Texto libre'],
                      ['taxonomy_thread', 'Hebra Taxonomy'],
                    ] as const
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      className={`apple-btn text-xs ${sourceMode === id ? 'apple-btn-primary' : 'apple-btn-secondary'}`}
                      onClick={() => setSourceMode(id)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </fieldset>
              {sourceMode === 'free_text' && (
                <label className="block space-y-1">
                  <span className="text-xs text-[var(--apple-label-tertiary)]">
                    Describe el tema (busca en tu Second Brain)
                  </span>
                  <input
                    className="w-full px-3 py-2.5 rounded-xl glass-thin text-sm"
                    value={freeText}
                    onChange={(e) => void searchFreeText(e.target.value)}
                    placeholder="Ej. sistemas de recuperación aumentada"
                  />
                </label>
              )}
              {sourceMode === 'taxonomy_thread' && (
                <div className="space-y-2">
                  {!taxonomy?.available ? (
                    <p className="text-xs text-amber-200/90">
                      OS Taxonomy no disponible. Usa bookmarks o texto libre, o configura{' '}
                      <code className="text-[10px]">MIDOR_OS_TAXONOMY_PATH</code>.
                    </p>
                  ) : (
                    <label className="block space-y-1">
                      <span className="text-xs text-[var(--apple-label-tertiary)]">Hebra / progresión</span>
                      <select
                        className="w-full px-3 py-2.5 rounded-xl glass-thin text-sm"
                        value={selectedThread}
                        onChange={(e) => setSelectedThread(e.target.value)}
                      >
                        <option value="">— elegir —</option>
                        {threads.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.title} ({t.reviewStatus})
                          </option>
                        ))}
                      </select>
                      <p className="text-[11px] text-[var(--apple-label-tertiary)]">
                        Las hebras Taxonomy son sugerencias; SIMCE/PAES no se convierten en prerrequisitos.
                        Aún necesitas nodos del vault para material de estudio.
                      </p>
                    </label>
                  )}
                </div>
              )}
              <div>
                <p className="text-xs text-[var(--apple-label-tertiary)] mb-2">
                  Nodos del Second Brain (máx. 8) — material propio
                </p>
                <div className="max-h-48 overflow-y-auto space-y-1">
                  {seeds.map((s) => (
                    <label
                      key={s.id}
                      className="flex items-start gap-2 px-2 py-1.5 rounded-lg hover:bg-white/5 cursor-pointer text-sm"
                    >
                      <input
                        type="checkbox"
                        checked={selectedSeeds.includes(s.id)}
                        onChange={() => toggleSeed(s.id)}
                        className="mt-1"
                      />
                      <span className="min-w-0">
                        <span className="font-medium block truncate">{s.title ?? s.id}</span>
                        <span className="text-xs text-[var(--apple-label-tertiary)]">
                          {s.area ?? 'sin área'}
                        </span>
                      </span>
                    </label>
                  ))}
                  {seeds.length === 0 && (
                    <p className="text-xs text-[var(--apple-label-tertiary)]">
                      No hay conceptos indexados. Sincroniza el vault o usa texto libre tras reindexar.
                    </p>
                  )}
                </div>
              </div>
              <div className="flex gap-2 justify-end pt-2">
                <button type="button" className="apple-btn apple-btn-secondary" onClick={() => setShowCreate(false)}>
                  Cancelar
                </button>
                <button
                  type="button"
                  className="apple-btn apple-btn-primary disabled:opacity-40"
                  disabled={creating}
                  onClick={() => void createPath()}
                >
                  {creating ? <Loader2 size={14} className="animate-spin" /> : <BookOpen size={14} />}
                  {creating ? 'Generando…' : 'Crear ruta'}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Card review modal */}
        {reviewCard && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true">
            <div className="w-full max-w-md rounded-2xl bg-[var(--apple-bg-elevated,#1c1c1e)] border border-white/10 p-5 space-y-4">
              <p className="text-sm font-medium">{reviewCard.front}</p>
              {showAnswer ? (
                <p className="text-sm text-[var(--apple-label-secondary)] whitespace-pre-wrap">{reviewCard.back}</p>
              ) : (
                <button type="button" className="apple-btn apple-btn-secondary w-full" onClick={() => setShowAnswer(true)}>
                  Mostrar respuesta
                </button>
              )}
              {showAnswer && (
                <div className="flex flex-wrap gap-2">
                  {[0, 3, 4, 5].map((q) => (
                    <button
                      key={q}
                      type="button"
                      className="apple-btn apple-btn-secondary flex-1 min-w-[4rem]"
                      onClick={() => void review(q)}
                    >
                      {q === 0 ? 'Otra vez' : q === 3 ? 'Difícil' : q === 4 ? 'Bien' : 'Fácil'}
                    </button>
                  ))}
                </div>
              )}
              <button type="button" className="text-xs text-[var(--apple-label-tertiary)]" onClick={() => setReviewCard(null)}>
                Cerrar
              </button>
            </div>
          </div>
        )}

        {goals.length > 0 && (
          <section className="mb-8">
            <h2 className="text-sm font-medium text-[var(--apple-label-secondary)] mb-2 flex items-center gap-2">
              <CheckCircle2 size={14} />
              Metas activas
            </h2>
            <ul className="text-sm space-y-1 text-[var(--apple-label-tertiary)]">
              {goals.map((g) => (
                <li key={g.id}>
                  {g.title} · {g.level} · {g.minutesPerDay} min/día
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </div>
  )
}
