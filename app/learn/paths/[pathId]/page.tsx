'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { useParams, useRouter } from 'next/navigation'
import {
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Loader2,
  RefreshCw,
  Sparkles,
} from 'lucide-react'

type Step = {
  id: string
  order: number
  phase: string
  title: string
  objective: string | null
  reason: string | null
  evidenceSource: string | null
  evidenceKind: string | null
  estimatedMin?: number
  bookmarkId: string | null
  bookmark: {
    id: string
    title: string | null
    text: string
    vaultPath: string | null
    sourceType: string
  } | null
}

type PathDetail = {
  id: string
  title: string
  summary: string | null
  level: string
  status: string
  version: number
  vaultPath: string | null
  provenanceJson: string | null
  steps: Step[]
  enrollments: Array<{
    id: string
    resumeStepOrder: number
    masteryScore: number
    lastUnitTab: string | null
    stepProgress: Array<{
      stepId: string
      status: string
      evidenceScore: number
      errorStreak?: number
      reflectionText?: string | null
    }>
  }>
}

type UnitView = {
  explanation: string
  retrievalPrompt: string
  applicationPrompt: string
  reflectionPrompt: string
  provenanceLabel: string
  source: {
    bookmarkId: string | null
    title: string | null
    text: string
    vaultPath: string | null
  } | null
  curriculum: {
    quizzes: Array<{
      id: string
      question: string
      answer: string
      explanation: string | null
    }>
  } | null
  progress: {
    status: string
    evidenceScore: number
    errorStreak: number
    reflectionText: string | null
  } | null
}

export default function LearningPathPage() {
  const params = useParams()
  const router = useRouter()
  const pathId = String(params.pathId ?? '')
  const [path, setPath] = useState<PathDetail | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [editMode, setEditMode] = useState(false)
  const [activeStepId, setActiveStepId] = useState<string | null>(null)
  const [unit, setUnit] = useState<UnitView | null>(null)
  const [tab, setTab] = useState<'explain' | 'source' | 'retrieval' | 'apply' | 'reflect' | 'quiz'>(
    'explain',
  )
  const [quizAnswer, setQuizAnswer] = useState('')
  const [quizFeedback, setQuizFeedback] = useState('')
  const [reflection, setReflection] = useState('')
  const [application, setApplication] = useState('')
  const [reinforcement, setReinforcement] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetch(`/api/learn/center?pathId=${encodeURIComponent(pathId)}`)
      const data = await res.json()
      if (data.error) throw new Error(data.error)
      setPath(data.path)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error')
    } finally {
      setLoading(false)
    }
  }, [pathId])

  useEffect(() => {
    void load()
  }, [load])

  async function loadUnit(stepId: string) {
    setBusy(true)
    setQuizFeedback('')
    setReinforcement('')
    try {
      await fetch('/api/learn/center', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'progress',
          pathId,
          progress: { type: 'open_step', stepId },
        }),
      })
      const res = await fetch(
        `/api/learn/center?pathId=${encodeURIComponent(pathId)}&stepId=${encodeURIComponent(stepId)}&view=unit`,
      )
      const data = await res.json()
      if (data.error) throw new Error(data.error)
      setUnit(data.unit)
      setActiveStepId(stepId)
      setTab('explain')
      setReflection(data.unit?.progress?.reflectionText ?? '')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error')
    } finally {
      setBusy(false)
    }
  }

  async function progress(type: string, extra: Record<string, unknown> = {}) {
    if (!activeStepId) return
    setBusy(true)
    try {
      const res = await fetch('/api/learn/center', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'progress',
          pathId,
          progress: { type, stepId: activeStepId, ...extra },
        }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Error de progreso')
      if (data.feedback) setQuizFeedback(data.feedback)
      if (data.reinforcement?.recommend) setReinforcement(data.reinforcement.message)
      await load()
      await loadUnit(activeStepId)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error')
    } finally {
      setBusy(false)
    }
  }

  async function moveStep(stepId: string, dir: -1 | 1) {
    if (!path) return
    const step = path.steps.find((s) => s.id === stepId)
    if (!step) return
    setBusy(true)
    try {
      const res = await fetch('/api/learn/center', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'edit_path',
          pathId,
          edits: [{ op: 'move', stepId, toOrder: step.order + dir }],
        }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'No se pudo editar')
      setPath(data.path)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error')
    } finally {
      setBusy(false)
    }
  }

  async function removeStep(stepId: string) {
    setBusy(true)
    try {
      const res = await fetch('/api/learn/center', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'edit_path',
          pathId,
          edits: [{ op: 'remove', stepId }],
        }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'No se pudo quitar')
      setPath(data.path)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error')
    } finally {
      setBusy(false)
    }
  }

  async function regenerate() {
    setBusy(true)
    try {
      const res = await fetch('/api/learn/center', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'regenerate', pathId }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Regeneración falló')
      if (data.path?.id) router.push(`/learn/paths/${data.path.id}`)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error')
    } finally {
      setBusy(false)
    }
  }

  function provenanceBadge(kind: string | null) {
    if (kind === 'os_taxonomy') return 'Taxonomy (revisar)'
    if (kind === 'ai') return 'IA'
    if (kind === 'manual') return 'Manual'
    if (kind === 'prereq') return 'Prereq'
    return 'Second Brain'
  }

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center gap-2 text-[var(--apple-label-tertiary)]">
        <Loader2 className="animate-spin" size={18} />
        Cargando ruta…
      </div>
    )
  }

  if (!path) {
    return (
      <div className="midor-page">
        <p className="text-red-300">{error || 'Ruta no encontrada'}</p>
        <Link href="/learn" className="text-sm text-[var(--apple-blue)]">
          ← Centro de Aprendizaje
        </Link>
      </div>
    )
  }

  const enr = path.enrollments[0]
  const progressMap = new Map(enr?.stepProgress.map((p) => [p.stepId, p]) ?? [])
  let provenance: { sources?: string[]; degraded?: string | null } | null = null
  try {
    provenance = path.provenanceJson ? JSON.parse(path.provenanceJson) : null
  } catch {
    provenance = null
  }

  return (
    <div className="min-h-screen">
      <div className="midor-page max-w-3xl">
        <Link
          href="/learn"
          className="inline-flex items-center gap-1 text-sm text-[var(--apple-blue)] mb-4"
        >
          <ArrowLeft size={14} />
          Centro de Aprendizaje
        </Link>

        <header className="mb-6 space-y-2">
          <h1 className="text-2xl font-semibold tracking-tight">{path.title}</h1>
          <p className="text-sm text-[var(--apple-label-secondary)]">{path.summary}</p>
          <p className="text-xs text-[var(--apple-label-tertiary)]">
            v{path.version} · {path.level} · {path.status} · dominio{' '}
            {Math.round((enr?.masteryScore ?? 0) * 100)}%
            {path.vaultPath ? ` · vault ${path.vaultPath}` : ''}
          </p>
          {provenance && (
            <p className="text-xs rounded-lg bg-white/5 px-3 py-2">
              Origen: {(provenance.sources ?? []).join(', ') || 'grafo'}
              {provenance.degraded ? ` · ${provenance.degraded}` : ''}
            </p>
          )}
          <div className="flex flex-wrap gap-2 pt-1">
            <button
              type="button"
              className="apple-btn apple-btn-secondary text-xs"
              onClick={() => setEditMode((v) => !v)}
            >
              {editMode ? 'Cerrar edición' : 'Editar pasos'}
            </button>
            <button
              type="button"
              className="apple-btn apple-btn-secondary text-xs"
              disabled={busy}
              onClick={() => void regenerate()}
            >
              <RefreshCw size={12} />
              Regenerar (nueva versión)
            </button>
            {enr && (
              <button
                type="button"
                className="apple-btn apple-btn-primary text-xs"
                disabled={busy}
                onClick={() => {
                  const step =
                    path.steps.find((s) => s.order === enr.resumeStepOrder) ?? path.steps[0]
                  if (step) void loadUnit(step.id)
                }}
              >
                Continuar paso {enr.resumeStepOrder}
              </button>
            )}
          </div>
        </header>

        {error && (
          <div className="mb-4 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300" role="alert">
            {error}
            <button type="button" className="ml-2 underline" onClick={() => setError('')}>
              cerrar
            </button>
          </div>
        )}

        <ol className="space-y-2 mb-8" aria-label="Pasos de la ruta">
          {path.steps.map((step) => {
            const prog = progressMap.get(step.id)
            const isResume = enr?.resumeStepOrder === step.order
            return (
              <li key={step.id}>
                <div
                  className={`glass-thin rounded-xl px-4 py-3 ${isResume ? 'ring-1 ring-[var(--apple-blue)]/40' : ''}`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <button
                      type="button"
                      className="text-left min-w-0 flex-1"
                      onClick={() => void loadUnit(step.id)}
                    >
                      <p className="font-medium text-sm">
                        {step.order}. {step.title}
                        {isResume ? ' · reanudar' : ''}
                      </p>
                      <p className="text-xs text-[var(--apple-label-tertiary)] mt-0.5">
                        {step.phase} · {provenanceBadge(step.evidenceKind)} · ~
                        {step.estimatedMin ?? 15} min
                        {prog ? ` · evidencia ${Math.round(prog.evidenceScore * 100)}%` : ''}
                        {prog && prog.errorStreak && prog.errorStreak >= 2
                          ? ' · reforzar'
                          : ''}
                      </p>
                      {step.reason && (
                        <p className="text-xs text-[var(--apple-label-secondary)] mt-1 line-clamp-2">
                          {step.reason}
                        </p>
                      )}
                    </button>
                    {prog && prog.evidenceScore >= 0.5 && (
                      <CheckCircle2 size={16} className="text-emerald-400 shrink-0" />
                    )}
                  </div>
                  {editMode && (
                    <div className="flex gap-2 mt-2">
                      <button
                        type="button"
                        className="apple-btn apple-btn-secondary text-[11px]"
                        disabled={busy || step.order <= 1}
                        onClick={() => void moveStep(step.id, -1)}
                        aria-label="Subir paso"
                      >
                        <ChevronUp size={12} />
                      </button>
                      <button
                        type="button"
                        className="apple-btn apple-btn-secondary text-[11px]"
                        disabled={busy || step.order >= path.steps.length}
                        onClick={() => void moveStep(step.id, 1)}
                        aria-label="Bajar paso"
                      >
                        <ChevronDown size={12} />
                      </button>
                      <button
                        type="button"
                        className="apple-btn apple-btn-secondary text-[11px] text-red-300"
                        disabled={busy || path.steps.length <= 1}
                        onClick={() => void removeStep(step.id)}
                      >
                        Quitar
                      </button>
                    </div>
                  )}
                </div>
              </li>
            )
          })}
        </ol>

        {unit && activeStepId && (
          <section
            className="mb-12 rounded-2xl border border-white/10 p-5 space-y-4"
            aria-labelledby="unit-heading"
          >
            <h2 id="unit-heading" className="text-lg font-semibold flex items-center gap-2">
              <BookOpen size={18} />
              Unidad activa
            </h2>
            <p className="text-xs text-[var(--apple-label-tertiary)]">{unit.provenanceLabel}</p>

            <div className="flex flex-wrap gap-1" role="tablist" aria-label="Partes de la unidad">
              {(
                [
                  ['explain', 'Explicación'],
                  ['source', 'Fuente'],
                  ['retrieval', 'Recuperación'],
                  ['apply', 'Aplicación'],
                  ['reflect', 'Reflexión'],
                  ['quiz', 'Quiz'],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={tab === id}
                  className={`apple-btn text-xs ${tab === id ? 'apple-btn-primary' : 'apple-btn-secondary'}`}
                  onClick={() => {
                    setTab(id)
                    void progress('set_resume', {
                      stepOrder: path.steps.find((s) => s.id === activeStepId)?.order ?? 1,
                      tab: id,
                    })
                  }}
                >
                  {label}
                </button>
              ))}
            </div>

            {reinforcement && (
              <p className="text-sm text-amber-200 bg-amber-500/10 rounded-xl px-3 py-2" role="status">
                {reinforcement}
              </p>
            )}

            {tab === 'explain' && (
              <div className="prose prose-invert prose-sm max-w-none whitespace-pre-wrap text-sm">
                {unit.explanation}
                <button
                  type="button"
                  className="apple-btn apple-btn-primary text-xs mt-4"
                  disabled={busy}
                  onClick={() => void progress('lesson_complete', { lessonsDone: 1, lessonsTotal: 1 })}
                >
                  Marcar explicación como leída (evidencia parcial)
                </button>
              </div>
            )}

            {tab === 'source' && (
              <div className="text-sm space-y-2">
                <p className="font-medium">{unit.source?.title ?? 'Sin fuente ligada'}</p>
                <p className="text-[var(--apple-label-secondary)]">{unit.source?.text}</p>
                {unit.source?.vaultPath && (
                  <p className="text-xs text-[var(--apple-label-tertiary)]">
                    Vault: {unit.source.vaultPath}
                  </p>
                )}
                {unit.source?.bookmarkId && (
                  <Link
                    href={`/learn/${unit.source.bookmarkId}?pathId=${pathId}&stepId=${activeStepId}`}
                    className="text-[var(--apple-blue)] text-sm"
                  >
                    Abrir currículum del nodo →
                  </Link>
                )}
              </div>
            )}

            {tab === 'retrieval' && (
              <div className="space-y-3">
                <p className="text-sm">{unit.retrievalPrompt}</p>
                <textarea
                  className="w-full min-h-[100px] rounded-xl glass-thin p-3 text-sm"
                  value={quizAnswer}
                  onChange={(e) => setQuizAnswer(e.target.value)}
                  aria-label="Respuesta de recuperación"
                />
                <button
                  type="button"
                  className="apple-btn apple-btn-primary text-xs"
                  disabled={busy || quizAnswer.trim().length < 4}
                  onClick={() =>
                    void progress('quiz_attempt', {
                      correct: quizAnswer.trim().length >= 20,
                      response: quizAnswer,
                      feedback:
                        quizAnswer.trim().length >= 20
                          ? 'Recuperación sustancial registrada.'
                          : 'Muy breve: intenta recuperar más detalle del material.',
                    })
                  }
                >
                  Enviar recuperación
                </button>
                {quizFeedback && <p className="text-sm text-[var(--apple-label-secondary)]">{quizFeedback}</p>}
              </div>
            )}

            {tab === 'apply' && (
              <div className="space-y-3">
                <p className="text-sm">{unit.applicationPrompt}</p>
                <textarea
                  className="w-full min-h-[100px] rounded-xl glass-thin p-3 text-sm"
                  value={application}
                  onChange={(e) => setApplication(e.target.value)}
                  aria-label="Aplicación"
                />
                <button
                  type="button"
                  className="apple-btn apple-btn-primary text-xs"
                  disabled={busy || application.trim().length < 8}
                  onClick={() => void progress('application', { response: application })}
                >
                  Guardar aplicación
                </button>
              </div>
            )}

            {tab === 'reflect' && (
              <div className="space-y-3">
                <p className="text-sm">{unit.reflectionPrompt}</p>
                <textarea
                  className="w-full min-h-[100px] rounded-xl glass-thin p-3 text-sm"
                  value={reflection}
                  onChange={(e) => setReflection(e.target.value)}
                  aria-label="Reflexión"
                />
                <button
                  type="button"
                  className="apple-btn apple-btn-primary text-xs"
                  disabled={busy || reflection.trim().length < 8}
                  onClick={() => void progress('reflection', { text: reflection })}
                >
                  Guardar reflexión
                </button>
              </div>
            )}

            {tab === 'quiz' && (
              <div className="space-y-3">
                {unit.curriculum?.quizzes?.[0] ? (
                  <>
                    <p className="text-sm font-medium">{unit.curriculum.quizzes[0].question}</p>
                    <textarea
                      className="w-full min-h-[80px] rounded-xl glass-thin p-3 text-sm"
                      value={quizAnswer}
                      onChange={(e) => setQuizAnswer(e.target.value)}
                      aria-label="Respuesta del quiz"
                    />
                    <button
                      type="button"
                      className="apple-btn apple-btn-primary text-xs"
                      disabled={busy}
                      onClick={() => {
                        const q = unit.curriculum!.quizzes[0]!
                        const ok =
                          quizAnswer.trim().length > 0 &&
                          q.answer.toLowerCase().includes(quizAnswer.trim().toLowerCase().slice(0, 12))
                        void progress('quiz_attempt', {
                          targetId: q.id,
                          correct: ok,
                          response: quizAnswer,
                          feedback: ok
                            ? q.explanation || 'Correcto.'
                            : `Incorrecto. ${q.explanation || `Referencia: ${q.answer.slice(0, 200)}`}`,
                        })
                      }}
                    >
                      <Sparkles size={12} />
                      Comprobar
                    </button>
                  </>
                ) : (
                  <p className="text-sm text-[var(--apple-label-tertiary)]">
                    No hay quiz de currículum. Usa la pestaña Recuperación como mini-evaluación.
                  </p>
                )}
                {quizFeedback && (
                  <p className="text-sm rounded-xl bg-white/5 px-3 py-2" role="status">
                    {quizFeedback}
                  </p>
                )}
                <div className="flex gap-2">
                  {(['easy', 'medium', 'hard'] as const).map((d) => (
                    <button
                      key={d}
                      type="button"
                      className="apple-btn apple-btn-secondary text-[11px]"
                      onClick={() => void progress('set_difficulty', { difficulty: d })}
                    >
                      Dificultad {d}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </section>
        )}
      </div>
    </div>
  )
}
