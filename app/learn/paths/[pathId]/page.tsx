'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { useParams, useRouter } from 'next/navigation'
import {
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  ChevronRight,
  Loader2,
  MessageCircle,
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
  steps: Step[]
  enrollments: Array<{
    id: string
    resumeStepOrder: number
    masteryScore: number
    lastUnitTab: string | null
    stepProgress: Array<{ stepId: string; status: string; evidenceScore: number }>
  }>
}

export default function LearningPathPage() {
  const params = useParams()
  const router = useRouter()
  const pathId = String(params.pathId ?? '')
  const [path, setPath] = useState<PathDetail | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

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

  async function openStep(step: Step) {
    setBusy(true)
    try {
      await fetch('/api/learn/center', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'progress',
          pathId,
          progress: { type: 'open_step', stepId: step.id },
        }),
      })
      if (step.bookmarkId) {
        router.push(`/learn/${step.bookmarkId}?pathId=${pathId}&stepId=${step.id}`)
      }
    } finally {
      setBusy(false)
    }
  }

  async function markLesson(step: Step) {
    setBusy(true)
    try {
      await fetch('/api/learn/center', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'progress',
          pathId,
          progress: {
            type: 'lesson_complete',
            stepId: step.id,
            lessonsDone: 1,
            lessonsTotal: 1,
          },
        }),
      })
      await load()
    } finally {
      setBusy(false)
    }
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

  return (
    <div className="min-h-screen">
      <div className="midor-page max-w-3xl">
        <Link
          href="/learn"
          className="inline-flex items-center gap-1 text-sm text-[var(--apple-label-tertiary)] mb-4 hover:text-[var(--apple-label)]"
        >
          <ArrowLeft size={14} />
          Centro de Aprendizaje
        </Link>

        <header className="mb-6">
          <p className="midor-section-label">Ruta v{path.version} · {path.level} · {path.status}</p>
          <h1 className="midor-title">{path.title}</h1>
          {path.summary && <p className="midor-subtitle">{path.summary}</p>}
          {enr && (
            <p className="text-sm text-[var(--apple-label-secondary)] mt-2">
              Dominio: {Math.round(enr.masteryScore * 100)}% · Reanudar en paso {enr.resumeStepOrder}
            </p>
          )}
          {path.vaultPath && (
            <p className="text-xs text-[var(--apple-label-tertiary)] mt-1">
              Exportada al vault: <code>{path.vaultPath}</code>
            </p>
          )}
        </header>

        <ol className="space-y-3">
          {path.steps.map((step) => {
            const prog = progressMap.get(step.id)
            const isResume = enr?.resumeStepOrder === step.order
            return (
              <li
                key={step.id}
                className={`glass-thin rounded-2xl p-4 ${isResume ? 'ring-1 ring-[var(--apple-blue)]/40' : ''}`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-xs text-[var(--apple-label-tertiary)] uppercase tracking-wide">
                      {step.order}. {step.phase}
                      {prog ? ` · ${prog.status}` : ''}
                      {isResume ? ' · reanudar aquí' : ''}
                    </p>
                    <h2 className="font-semibold text-[var(--apple-label)] mt-0.5">{step.title}</h2>
                    {step.objective && (
                      <p className="text-sm text-[var(--apple-label-secondary)] mt-1">{step.objective}</p>
                    )}
                    {step.reason && (
                      <p className="text-xs text-[var(--apple-label-tertiary)] mt-2">
                        <strong>Por qué:</strong> {step.reason}
                      </p>
                    )}
                    {step.evidenceSource && (
                      <p className="text-xs text-[var(--apple-label-tertiary)]">
                        <strong>Fuente:</strong> {step.evidenceSource}
                        {step.evidenceKind ? ` (${step.evidenceKind})` : ''}
                      </p>
                    )}
                  </div>
                  {prog && prog.evidenceScore > 0 && (
                    <span className="text-xs tabular-nums text-emerald-400 shrink-0">
                      {Math.round(prog.evidenceScore * 100)}%
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap gap-2 mt-3">
                  {step.bookmarkId && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void openStep(step)}
                      className="apple-btn apple-btn-primary text-xs"
                    >
                      <BookOpen size={12} />
                      Abrir unidad
                      <ChevronRight size={12} />
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void markLesson(step)}
                    className="apple-btn apple-btn-secondary text-xs"
                  >
                    <CheckCircle2 size={12} />
                    Marcar lección
                  </button>
                  {step.bookmarkId && (
                    <Link
                      href={`/learn/${step.bookmarkId}`}
                      className="apple-btn apple-btn-secondary text-xs"
                    >
                      <MessageCircle size={12} />
                      Tutor / quiz
                    </Link>
                  )}
                </div>
              </li>
            )
          })}
        </ol>

        <p className="text-xs text-[var(--apple-label-tertiary)] mt-8 flex items-center gap-1">
          <Sparkles size={12} />
          El progreso se mide por lecciones y quizzes, no solo por abrir la página.
        </p>
      </div>
    </div>
  )
}
