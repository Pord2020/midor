'use client'

import { useState, useRef, useEffect, Suspense } from 'react'
import { useSearchParams } from 'next/navigation'
import Link from 'next/link'
import {
  Send,
  Loader2,
  Sparkles,
  MessageSquare,
  BookOpen,
  Github,
  RotateCcw,
  Lightbulb,
  Box,
  FileText,
  Map,
  Brain,
  ExternalLink,
  Link2,
} from 'lucide-react'

interface LinkedResource {
  label: string
  url: string
  kind: string
  from?: string
}

interface Source {
  id: string
  sourceId?: string
  tweetId?: string
  text: string
  title?: string | null
  sourceType?: string
  authorHandle?: string | null
  authorName?: string | null
  area?: string | null
  vaultPath?: string | null
  tweetCreatedAt?: string | null
  repoMeta?: string | null
  sourceUrl?: string | null
  resources?: LinkedResource[]
  categories: string[]
}

interface Message {
  role: 'user' | 'assistant'
  content: string
  sources?: Source[]
  resources?: LinkedResource[]
}

const EXAMPLE_QUESTIONS = [
  'Quiero hacer una app nueva: ¿qué tengo guardado de UX/UI y diseño de producto?',
  '¿Qué sé sobre gestión de contexto y agents de IA?',
  'Resume mis insights sobre oportunidades de producto',
  '¿Qué conceptos debo dominar antes de construir con multi-agentes?',
  '¿Qué fuentes tengo sobre Claude Code y su flujo de trabajo?',
]

const TYPE_ICON: Record<string, React.ComponentType<{ size?: number; className?: string }>> = {
  concepto: Lightbulb,
  entidad: Box,
  fuente: FileText,
  moc: Map,
  insight: Sparkles,
}

const TYPE_COLOR: Record<string, string> = {
  concepto: 'text-violet-400 bg-violet-500/15',
  entidad: 'text-cyan-400 bg-cyan-500/15',
  fuente: 'text-indigo-400 bg-indigo-500/15',
  moc: 'text-amber-400 bg-amber-500/15',
  insight: 'text-emerald-400 bg-emerald-500/15',
}

function RepoChip({ repoMeta }: { repoMeta: string }) {
  let r: { fullName: string; stars: number; isArchived: boolean }
  try {
    r = JSON.parse(repoMeta) as { fullName: string; stars: number; isArchived: boolean }
  } catch {
    return null
  }
  return (
    <a
      href={`https://github.com/${r.fullName}`}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex items-center gap-1.5 px-2 py-1 rounded-lg bg-zinc-800 border border-zinc-700 text-xs text-zinc-300 hover:border-zinc-500 hover:text-[var(--apple-label)] transition-all"
    >
      <Github size={11} />
      <span className="font-mono">{r.fullName}</span>
      <span className="text-zinc-500">
        ⭐{r.stars >= 1000 ? `${(r.stars / 1000).toFixed(1)}k` : r.stars}
      </span>
    </a>
  )
}

function isVaultSource(s: Source): boolean {
  if (s.vaultPath) return true
  const t = s.sourceType ?? ''
  return ['concepto', 'entidad', 'fuente', 'moc', 'insight'].includes(t)
}

/** Render answer with NotebookLM-style clickable [n] citations */
function CitedAnswer({
  content,
  sources,
}: {
  content: string
  sources?: Source[]
}) {
  const parts = content.split(/(\[\d{1,2}\])/g)
  return (
    <div className="text-sm text-zinc-200 leading-relaxed whitespace-pre-wrap">
      {parts.map((part, i) => {
        const m = part.match(/^\[(\d{1,2})\]$/)
        if (!m) return <span key={i}>{part}</span>
        const n = Number(m[1])
        const src = sources?.[n - 1]
        if (!src) {
          return (
            <sup key={i} className="text-zinc-500 font-semibold mx-0.5">
              [{n}]
            </sup>
          )
        }
        return (
          <Link
            key={i}
            href={`/nodes/${src.id}`}
            title={src.title || src.vaultPath || `Fuente ${n}`}
            className="inline-flex items-center justify-center min-w-[1.1rem] h-4 px-1 mx-0.5 rounded bg-violet-500/20 text-violet-300 text-[10px] font-bold align-super hover:bg-violet-500/40 hover:text-[var(--apple-label)] no-underline"
          >
            {n}
          </Link>
        )
      })}
    </div>
  )
}

function SourceCard({ source, index }: { source: Source; index: number }) {
  if (isVaultSource(source)) {
    const type = source.sourceType ?? 'fuente'
    const Icon = TYPE_ICON[type] ?? BookOpen
    const colorCls = TYPE_COLOR[type] ?? 'text-zinc-400 bg-zinc-800'
    const title = source.title || source.vaultPath || source.sourceId || 'Nota'
    const path = source.vaultPath || source.sourceId
    const linked = source.resources?.slice(0, 3) ?? []

    return (
      <div
        id={`cite-${index + 1}`}
        className="flex flex-col gap-1.5 p-3 rounded-xl border border-[var(--apple-separator)] bg-zinc-900/60 hover:border-[var(--glass-highlight)] transition-all text-left"
      >
        <div className="flex items-center gap-2">
          <span className="text-[10px] font-bold text-violet-300 bg-violet-500/15 rounded px-1.5 py-0.5">
            [{index + 1}]
          </span>
          <span className={`inline-flex items-center gap-1 text-[10px] font-semibold uppercase px-1.5 py-0.5 rounded ${colorCls}`}>
            <Icon size={10} />
            {type}
          </span>
          {source.area && (
            <span className="text-[10px] text-zinc-500 truncate ml-auto">{source.area}</span>
          )}
        </div>
        <Link href={`/nodes/${source.id}`} className="text-xs font-semibold text-zinc-200 line-clamp-1 hover:text-white">
          {title}
        </Link>
        <p className="text-xs text-zinc-400 line-clamp-2 leading-relaxed">{source.text}</p>
        {source.sourceUrl && (
          <a
            href={source.sourceUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="text-[10px] text-indigo-400 hover:underline truncate flex items-center gap-1"
          >
            <ExternalLink size={10} />
            {source.sourceUrl.replace(/^https?:\/\//, '')}
          </a>
        )}
        {linked.length > 0 && (
          <div className="flex flex-col gap-0.5 mt-0.5">
            {linked.map((r) => (
              <a
                key={r.url}
                href={r.url}
                target="_blank"
                rel="noopener noreferrer"
                className="text-[10px] text-zinc-400 hover:text-zinc-200 truncate flex items-center gap-1"
                title={r.url}
              >
                <Link2 size={9} className="shrink-0 text-zinc-600" />
                <span className="text-zinc-500 uppercase">{r.kind}</span>
                <span className="truncate">{r.label}</span>
              </a>
            ))}
          </div>
        )}
        {path && (
          <code className="text-[10px] text-zinc-600 font-mono truncate" title={path}>
            {path}
          </code>
        )}
        <div className="flex gap-1.5 mt-0.5">
          <Link
            href={`/nodes/${source.id}`}
            className="text-[10px] text-zinc-300 hover:underline"
          >
            Ficha
          </Link>
          <Link
            href={`/paths?seed=${source.id}`}
            className="text-[10px] text-violet-400 hover:underline"
          >
            Ruta
          </Link>
          <Link
            href={`/feed?focus=${source.id}`}
            className="text-[10px] text-emerald-400 hover:underline"
          >
            Estudiar
          </Link>
        </div>
        {source.categories?.length > 0 && (
          <div className="flex gap-1 flex-wrap">
            {source.categories.map((c) => (
              <span key={c} className="text-[10px] px-1.5 py-0.5 rounded-full bg-zinc-800 text-zinc-500">
                {c}
              </span>
            ))}
          </div>
        )}
      </div>
    )
  }

  // Legacy X bookmark
  const handle = source.authorHandle ?? 'unknown'
  const tweetId = source.tweetId || source.sourceId || source.id
  const tweetUrl =
    handle !== 'unknown'
      ? `https://twitter.com/${handle}/status/${tweetId}`
      : `https://twitter.com/i/web/status/${tweetId}`

  return (
    <a
      href={tweetUrl}
      target="_blank"
      rel="noopener noreferrer"
      className="flex flex-col gap-1.5 p-3 rounded-xl border border-[var(--apple-separator)] bg-zinc-900/60 hover:border-[var(--glass-border)] hover:bg-zinc-900 transition-all text-left"
    >
      <div className="flex items-center gap-2">
        <span className="text-[10px] font-bold text-zinc-600 bg-zinc-800 rounded px-1.5 py-0.5">
          [{index + 1}]
        </span>
        <span className="text-xs font-semibold text-zinc-300">@{handle}</span>
      </div>
      <p className="text-xs text-zinc-400 line-clamp-2 leading-relaxed">{source.text}</p>
      {source.repoMeta && <RepoChip repoMeta={source.repoMeta} />}
    </a>
  )
}

function AskPageInner() {
  const searchParams = useSearchParams()
  const prefill = searchParams.get('q') ?? ''
  const [messages, setMessages] = useState<Message[]>([])
  const [input, setInput] = useState(prefill)
  const [loading, setLoading] = useState(false)
  const [streaming, setStreaming] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const bottomRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const autoAsked = useRef(false)

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages, loading])

  useEffect(() => {
    if (prefill && !autoAsked.current) {
      autoAsked.current = true
      void ask(prefill)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  async function ask(question: string) {
    if (!question.trim() || loading) return
    setError(null)
    const userMsg: Message = { role: 'user', content: question }
    setMessages((prev) => [...prev, userMsg])
    setInput('')
    setLoading(true)

    try {
      const history = messages.map((m) => ({ role: m.role, content: m.content }))
      const res = await fetch('/api/ask', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question, history }),
      })

      if (!res.ok) {
        const errData = (await res.json().catch(() => ({ error: 'Request failed' }))) as {
          error?: string
        }
        throw new Error(errData.error ?? 'Request failed')
      }

      const contentType = res.headers.get('content-type') ?? ''
      if (contentType.includes('text/event-stream')) {
        const reader = res.body?.getReader()
        const decoder = new TextDecoder()
        let sources: Source[] = []
        let resources: LinkedResource[] = []
        let assistantContent = ''
        let statusMsg = ''
        setMessages((prev) => [
          ...prev,
          { role: 'assistant', content: '', sources: [], resources: [] },
        ])
        setLoading(false)
        setStreaming(true)

        if (reader) {
          let buf = ''
          while (true) {
            const { done, value } = await reader.read()
            if (done) break
            buf += decoder.decode(value, { stream: true })
            const lines = buf.split('\n')
            buf = lines.pop() ?? ''
            for (const line of lines) {
              if (!line.startsWith('data:')) continue
              const raw = line.slice(5).trim()
              if (!raw) continue
              try {
                const event = JSON.parse(raw) as { type: string; data: unknown }
                if (event.type === 'status') {
                  statusMsg = String(event.data)
                  setMessages((prev) => {
                    const next = [...prev]
                    // Keep empty assistant bubble; status shown in loading line via error channel light
                    next[next.length - 1] = {
                      role: 'assistant',
                      content: assistantContent || (statusMsg ? `_${statusMsg}_` : ''),
                      sources,
                      resources,
                    }
                    return next
                  })
                } else if (event.type === 'sources') {
                  sources = event.data as Source[]
                  setMessages((prev) => {
                    const next = [...prev]
                    next[next.length - 1] = {
                      role: 'assistant',
                      content: assistantContent,
                      sources,
                      resources,
                    }
                    return next
                  })
                } else if (event.type === 'resources') {
                  resources = event.data as LinkedResource[]
                  setMessages((prev) => {
                    const next = [...prev]
                    next[next.length - 1] = {
                      role: 'assistant',
                      content: assistantContent,
                      sources,
                      resources,
                    }
                    return next
                  })
                } else if (event.type === 'delta') {
                  // First real token replaces status placeholder
                  if (assistantContent.startsWith('_') && assistantContent.endsWith('_')) {
                    assistantContent = ''
                  }
                  assistantContent += event.data as string
                  setMessages((prev) => {
                    const next = [...prev]
                    next[next.length - 1] = {
                      role: 'assistant',
                      content: assistantContent,
                      sources,
                      resources,
                    }
                    return next
                  })
                } else if (event.type === 'error') {
                  throw new Error(String(event.data))
                }
              } catch (e) {
                if (e instanceof Error && e.message !== 'Request failed') {
                  /* skip malformed JSON lines; rethrow real errors */
                  if (String(e.message).length > 0 && !String(e).includes('JSON')) {
                    /* ignore parse errors */
                  }
                }
              }
            }
          }
        }
      } else {
        const data = (await res.json()) as {
          answer?: string
          sources?: Source[]
          error?: string
        }
        if (data.error) throw new Error(data.error)
        setMessages((prev) => [
          ...prev,
          { role: 'assistant', content: data.answer ?? '', sources: data.sources ?? [] },
        ])
        setLoading(false)
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong')
      setMessages((prev) => {
        const next = [...prev]
        if (next[next.length - 1]?.role === 'assistant' && !next[next.length - 1].content) next.pop()
        if (next[next.length - 1]?.role === 'user') next.pop()
        return next
      })
      setLoading(false)
    } finally {
      setStreaming(false)
      setTimeout(() => inputRef.current?.focus(), 50)
    }
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      void ask(input)
    }
  }

  return (
    <div className="flex flex-col h-[calc(100dvh-3rem)] md:h-screen max-h-screen">
      <div className="flex items-center justify-between px-6 py-5 border-b border-[var(--apple-separator)] shrink-0">
        <div className="midor-page-hero !mb-0 min-w-0">
          <p className="midor-section-label" style={{ color: 'var(--apple-purple)' }}>
            <Brain size={14} strokeWidth={1.75} aria-hidden />
            Preguntar
          </p>
          <h1 className="midor-title !text-[clamp(28px,4vw,40px)]">Preguntar</h1>
          <p className="midor-subtitle !text-[15px] !mt-1.5">
            Agente curador: conecta fuentes, cita en línea y lista recursos (estilo NotebookLM)
          </p>
        </div>
        {messages.length > 0 && (
          <button
            onClick={() => setMessages([])}
            className="apple-btn apple-btn-secondary text-xs shrink-0"
          >
            <RotateCcw size={12} />
            Nueva conversación
          </button>
        )}
      </div>

      <div className="flex-1 overflow-y-auto">
        {messages.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full gap-6 px-6">
            <div className="p-4 rounded-[var(--radius-lg)] glass-card">
              <div className="relative z-10">
                <MessageSquare size={28} className="text-[var(--apple-purple)]" />
              </div>
            </div>
            <div className="text-center">
              <h2 className="text-[22px] font-semibold text-[var(--apple-label)] tracking-[-0.02em] mb-2">
                ¿Qué quieres saber?
              </h2>
              <p className="midor-body max-w-md mx-auto">
                Pregunta en lenguaje natural. Cruza conceptos, fuentes y recursos del vault, con
                citas [n] y enlaces accionables.
              </p>
            </div>
            <div className="grid grid-cols-1 gap-2.5 w-full max-w-lg">
              {EXAMPLE_QUESTIONS.map((q) => (
                <button
                  key={q}
                  onClick={() => void ask(q)}
                  className="text-left px-4 py-3 glass-card apple-lift-sm text-[15px] text-[var(--apple-label-secondary)] hover:text-[var(--apple-label)]"
                >
                  <span className="relative z-10">{q}</span>
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="max-w-3xl mx-auto px-6 py-6 space-y-6">
            {messages.map((msg, i) => (
              <div key={i}>
                {msg.role === 'user' ? (
                  <div className="flex justify-end">
                    <div className="max-w-[80%] px-4 py-3 rounded-2xl bg-indigo-600 text-[var(--apple-label)] text-sm leading-relaxed">
                      {msg.content}
                    </div>
                  </div>
                ) : (
                  <div className="space-y-4">
                    <div className="flex items-start gap-3">
                      <div className="shrink-0 w-7 h-7 rounded-full bg-violet-500/20 border border-violet-500/30 flex items-center justify-center mt-0.5">
                        <Sparkles size={12} className="text-violet-400" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <CitedAnswer content={msg.content} sources={msg.sources} />
                      </div>
                    </div>
                    {msg.resources && msg.resources.length > 0 && (
                      <div className="ml-10 rounded-xl border border-[var(--apple-separator)] bg-zinc-900/40 p-3">
                        <div className="flex items-center gap-1.5 mb-2">
                          <Link2 size={12} className="text-indigo-400" />
                          <span className="text-xs text-zinc-400 font-medium uppercase tracking-wide">
                            Recursos accionables ({msg.resources.length})
                          </span>
                        </div>
                        <ul className="space-y-1.5">
                          {msg.resources.map((r) => (
                            <li key={r.url}>
                              <a
                                href={r.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="flex items-start gap-2 text-xs text-zinc-300 hover:text-[var(--apple-label)] group"
                              >
                                <ExternalLink
                                  size={11}
                                  className="shrink-0 mt-0.5 text-zinc-600 group-hover:text-indigo-400"
                                />
                                <span className="min-w-0">
                                  <span className="text-[10px] uppercase text-zinc-500 mr-1.5">
                                    {r.kind}
                                  </span>
                                  <span className="font-medium">{r.label}</span>
                                  {r.from && (
                                    <span className="text-zinc-600"> · de {r.from}</span>
                                  )}
                                  <span className="block font-mono text-[10px] text-zinc-600 truncate">
                                    {r.url}
                                  </span>
                                </span>
                              </a>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {msg.sources && msg.sources.length > 0 && (
                      <div className="ml-10">
                        <div className="flex items-center gap-1.5 mb-2">
                          <BookOpen size={12} className="text-zinc-600" />
                          <span className="text-xs text-zinc-600 font-medium uppercase tracking-wide">
                            Fuentes citadas ({msg.sources.length})
                          </span>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          {msg.sources.map((s, j) => (
                            <SourceCard key={s.id} source={s} index={j} />
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            ))}
            {(loading || streaming) && (
              <div className="flex items-center gap-3">
                <div className="shrink-0 w-7 h-7 rounded-full bg-violet-500/20 border border-violet-500/30 flex items-center justify-center">
                  <Loader2 size={12} className="text-violet-400 animate-spin" />
                </div>
                <span className="text-sm text-zinc-500">
                  {loading
                    ? 'Recuperando y expandiendo nodos del vault…'
                    : 'Curando conexiones y citas…'}
                </span>
              </div>
            )}
            {error && (
              <div className="text-sm text-red-400 bg-red-500/10 border border-red-500/20 rounded-xl px-4 py-3">
                {error}
              </div>
            )}
            <div ref={bottomRef} />
          </div>
        )}
      </div>

      <div className="shrink-0 border-t border-[var(--apple-separator)] px-6 py-4">
        <div className="max-w-3xl mx-auto">
          <div className="flex gap-3 items-end">
            <textarea
              ref={inputRef}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="Pregunta al vault… (Enter para enviar)"
              rows={1}
              className="flex-1 resize-none rounded-xl border border-zinc-700 bg-zinc-800/50 px-4 py-3 text-sm text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-violet-500/60 focus:bg-zinc-800 transition-all leading-relaxed"
              style={{ maxHeight: '160px' }}
              onInput={(e) => {
                const el = e.currentTarget
                el.style.height = 'auto'
                el.style.height = `${el.scrollHeight}px`
              }}
            />
            <button
              type="button"
              onClick={() => void ask(input)}
              disabled={!input.trim() || loading || streaming}
              aria-label={loading || streaming ? 'Enviando pregunta' : 'Enviar pregunta'}
              className="apple-btn apple-btn-ask shrink-0 !p-3 disabled:opacity-40 disabled:cursor-not-allowed"
            >
              {loading || streaming ? (
                <Loader2 size={16} className="animate-spin" />
              ) : (
                <Send size={16} />
              )}
            </button>
          </div>
          <p className="text-[10px] text-zinc-400 mt-2 text-center">
            Basado en nodos indexados del vault — no en conocimiento general del modelo
          </p>
        </div>
      </div>
    </div>
  )
}

export default function AskPage() {
  return (
    <Suspense
      fallback={
        <div className="flex items-center justify-center h-screen text-[var(--apple-label-tertiary)]">
          <Loader2 className="animate-spin mr-2" size={18} /> Cargando…
        </div>
      }
    >
      <AskPageInner />
    </Suspense>
  )
}
