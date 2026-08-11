'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { useParams } from 'next/navigation'
import {
  BookOpen,
  CheckCircle2,
  Dumbbell,
  Loader2,
  MessageCircle,
  RefreshCw,
  Sparkles,
} from 'lucide-react'

type Lesson = { id: string; order: number; title: string; bodyMd: string; durationMin: number }
type Exercise = {
  id: string
  order: number
  title: string
  prompt: string
  solution: string | null
  difficulty: string
}
type Quiz = {
  id: string
  order: number
  question: string
  answer: string
  explanation: string | null
  kind: string
}
type Curriculum = {
  id: string
  title: string
  summary: string
  level: string
  status: string
  lessons: Lesson[]
  exercises: Exercise[]
  quizzes: Quiz[]
}

type Tab = 'lessons' | 'exercises' | 'quiz' | 'ask'

export default function CurriculumPage() {
  const params = useParams()
  const bookmarkId = String(params.bookmarkId ?? '')

  const [cur, setCur] = useState<Curriculum | null>(null)
  const [loading, setLoading] = useState(true)
  const [generating, setGenerating] = useState(false)
  const [error, setError] = useState('')
  const [tab, setTab] = useState<Tab>('lessons')
  const [lessonIdx, setLessonIdx] = useState(0)
  const [showSolution, setShowSolution] = useState<Record<string, boolean>>({})
  const [showAnswer, setShowAnswer] = useState<Record<string, boolean>>({})
  const [question, setQuestion] = useState('')
  const [askBusy, setAskBusy] = useState(false)
  const [chat, setChat] = useState<Array<{ role: string; content: string }>>([])

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const res = await fetch(`/api/learn/curriculum?bookmarkId=${encodeURIComponent(bookmarkId)}`)
      const data = await res.json()
      setCur(data.curriculum ?? null)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error')
    } finally {
      setLoading(false)
    }
  }, [bookmarkId])

  useEffect(() => {
    void load()
  }, [load])

  async function generate(force = false) {
    setGenerating(true)
    setError('')
    try {
      const res = await fetch('/api/learn/curriculum', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ bookmarkId, force }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Falló la generación')
      setCur(data.curriculum)
      setLessonIdx(0)
      setTab('lessons')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error')
    } finally {
      setGenerating(false)
    }
  }

  async function ask() {
    if (!cur || !question.trim() || askBusy) return
    const q = question.trim()
    setQuestion('')
    setChat((c) => [...c, { role: 'user', content: q }])
    setAskBusy(true)
    try {
      const res = await fetch('/api/learn/curriculum', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ curriculumId: cur.id, question: q }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Error')
      setChat((c) => [...c, { role: 'assistant', content: data.answer }])
    } catch (e) {
      setChat((c) => [
        ...c,
        { role: 'assistant', content: e instanceof Error ? e.message : 'Error' },
      ])
    } finally {
      setAskBusy(false)
    }
  }

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center text-[var(--apple-label-tertiary)] gap-2">
        <Loader2 className="animate-spin" size={18} /> Cargando plan de estudios…
      </div>
    )
  }

  const lesson = cur?.lessons[lessonIdx]

  return (
    <div className="midor-page max-w-3xl space-y-6">
      <header className="midor-page-hero">
        <p className="midor-section-label" style={{ color: 'var(--apple-green)' }}>
          <BookOpen size={14} strokeWidth={1.75} />
          Plan de estudios
        </p>
        <h1 className="midor-title">{cur?.title ?? 'Módulo de aprendizaje'}</h1>
        <p className="midor-subtitle">
          Contenido curado: clases, ejercicios y evaluación. Las preguntas de aquí son solo de este
          módulo (no el Ask global).
        </p>
        <div className="flex flex-wrap gap-2 mt-4">
          <Link href="/learn" className="apple-btn apple-btn-secondary text-xs">
            ← Aprendizaje
          </Link>
          <Link href={`/feed?focus=${bookmarkId}`} className="apple-btn apple-btn-secondary text-xs">
            Feed
          </Link>
          <Link href={`/nodes/${bookmarkId}`} className="apple-btn apple-btn-secondary text-xs">
            Fuente original
          </Link>
          <button
            type="button"
            onClick={() => void generate(!!cur)}
            disabled={generating}
            className="apple-btn apple-btn-study text-xs disabled:opacity-50"
          >
            {generating ? (
              <>
                <Loader2 size={14} className="animate-spin" /> Generando…
              </>
            ) : cur ? (
              <>
                <RefreshCw size={14} /> Regenerar
              </>
            ) : (
              <>
                <Sparkles size={14} /> Generar plan de estudios
              </>
            )}
          </button>
        </div>
      </header>

      {error && (
        <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">
          {error}
        </div>
      )}

      {!cur || cur.status !== 'ready' ? (
        <div className="glass-card p-10 text-center space-y-4">
          <p className="text-[var(--apple-label-secondary)] text-sm">
            {cur?.status === 'generating'
              ? 'Generando plan robusto con la IA…'
              : cur?.status === 'error'
                ? `Error: ${cur.summary}`
                : 'Aún no hay un plan de estudios para este nodo. Generá uno con clases, ejercicios y evaluación.'}
          </p>
          {cur?.status !== 'generating' && (
            <button
              type="button"
              onClick={() => void generate(true)}
              disabled={generating}
              className="apple-btn apple-btn-study"
            >
              {generating ? <Loader2 className="animate-spin" size={15} /> : <Sparkles size={15} />}
              Generar plan de estudios
            </button>
          )}
        </div>
      ) : (
        <>
          <div className="glass-card p-5">
            <p className="text-[11px] uppercase tracking-wide text-[var(--apple-label-tertiary)] mb-1">
              Nivel · {cur.level}
            </p>
            <p className="text-sm text-[var(--apple-label-secondary)] leading-relaxed whitespace-pre-wrap">
              {cur.summary}
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            {(
              [
                ['lessons', 'Clases', BookOpen],
                ['exercises', 'Ejercicios', Dumbbell],
                ['quiz', 'Evaluación', CheckCircle2],
                ['ask', 'Preguntas del módulo', MessageCircle],
              ] as const
            ).map(([id, label, Icon]) => (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                className={`apple-btn text-xs ${tab === id ? 'apple-btn-study' : 'apple-btn-secondary'}`}
              >
                <Icon size={13} /> {label}
              </button>
            ))}
          </div>

          {tab === 'lessons' && (
            <div className="space-y-4">
              <div className="flex flex-wrap gap-2">
                {cur.lessons.map((l, i) => (
                  <button
                    key={l.id}
                    type="button"
                    onClick={() => setLessonIdx(i)}
                    className={`px-3 py-1.5 rounded-full text-[11px] ${
                      i === lessonIdx
                        ? 'bg-[var(--apple-green)]/20 text-[var(--apple-green)]'
                        : 'glass-thin text-[var(--apple-label-secondary)]'
                    }`}
                  >
                    {l.order}. {l.title}
                  </button>
                ))}
              </div>
              {lesson && (
                <article className="glass-card p-6 md:p-8 prose prose-invert prose-sm max-w-none">
                  <div className="not-prose flex items-center justify-between mb-4">
                    <h2 className="text-lg font-semibold text-[var(--apple-label)]">{lesson.title}</h2>
                    <span className="text-[11px] text-[var(--apple-label-tertiary)]">
                      ~{lesson.durationMin} min
                    </span>
                  </div>
                  <div className="whitespace-pre-wrap text-sm leading-relaxed text-zinc-300">
                    {lesson.bodyMd}
                  </div>
                </article>
              )}
            </div>
          )}

          {tab === 'exercises' && (
            <div className="space-y-3">
              {cur.exercises.map((ex) => (
                <div key={ex.id} className="glass-card p-5">
                  <div className="flex items-center gap-2 mb-2">
                    <span className="text-[10px] uppercase text-[var(--apple-label-tertiary)]">
                      {ex.difficulty}
                    </span>
                    <h3 className="text-sm font-semibold text-[var(--apple-label)]">{ex.title}</h3>
                  </div>
                  <p className="text-sm text-zinc-300 whitespace-pre-wrap">{ex.prompt}</p>
                  {ex.solution && (
                    <>
                      <button
                        type="button"
                        className="mt-3 text-xs text-[var(--apple-blue)]"
                        onClick={() =>
                          setShowSolution((s) => ({ ...s, [ex.id]: !s[ex.id] }))
                        }
                      >
                        {showSolution[ex.id] ? 'Ocultar solución' : 'Ver solución / rúbrica'}
                      </button>
                      {showSolution[ex.id] && (
                        <p className="mt-2 text-sm text-zinc-400 whitespace-pre-wrap border-t border-[var(--apple-separator)] pt-2">
                          {ex.solution}
                        </p>
                      )}
                    </>
                  )}
                </div>
              ))}
            </div>
          )}

          {tab === 'quiz' && (
            <div className="space-y-3">
              {cur.quizzes.map((q) => (
                <div key={q.id} className="glass-card p-5">
                  <p className="text-sm font-medium text-[var(--apple-label)] mb-2">
                    {q.order}. {q.question}
                  </p>
                  <button
                    type="button"
                    className="text-xs text-[var(--apple-blue)]"
                    onClick={() => setShowAnswer((s) => ({ ...s, [q.id]: !s[q.id] }))}
                  >
                    {showAnswer[q.id] ? 'Ocultar respuesta' : 'Mostrar respuesta'}
                  </button>
                  {showAnswer[q.id] && (
                    <div className="mt-2 text-sm text-zinc-300 space-y-1 border-t border-[var(--apple-separator)] pt-2">
                      <p className="whitespace-pre-wrap">{q.answer}</p>
                      {q.explanation && (
                        <p className="text-zinc-500 text-xs whitespace-pre-wrap">{q.explanation}</p>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}

          {tab === 'ask' && (
            <div className="glass-card p-5 space-y-4">
              <p className="text-xs text-[var(--apple-label-tertiary)]">
                Preguntas solo sobre este módulo. Para búsqueda en todo el vault usá Ask global.
              </p>
              <div className="space-y-3 max-h-80 overflow-y-auto">
                {chat.length === 0 && (
                  <p className="text-sm text-zinc-500">Todavía no hay preguntas en este módulo.</p>
                )}
                {chat.map((m, i) => (
                  <div
                    key={i}
                    className={`text-sm rounded-xl px-3 py-2 whitespace-pre-wrap ${
                      m.role === 'user'
                        ? 'bg-[var(--apple-blue)]/15 text-[var(--apple-label)] ml-6'
                        : 'glass-thin text-zinc-300 mr-6'
                    }`}
                  >
                    {m.content}
                  </div>
                ))}
              </div>
              <div className="flex gap-2">
                <input
                  value={question}
                  onChange={(e) => setQuestion(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault()
                      void ask()
                    }
                  }}
                  placeholder="¿Qué no te quedó claro de este módulo?"
                  className="flex-1 px-3 py-2 rounded-xl glass-thin text-sm"
                  disabled={askBusy}
                />
                <button
                  type="button"
                  onClick={() => void ask()}
                  disabled={askBusy || !question.trim()}
                  className="apple-btn apple-btn-primary disabled:opacity-40"
                >
                  {askBusy ? <Loader2 size={14} className="animate-spin" /> : 'Preguntar'}
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  )
}
