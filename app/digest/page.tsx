'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import {
  ExternalLink,
  Loader2,
  Newspaper,
  RefreshCw,
  Users,
} from 'lucide-react'

interface Feature {
  id: string
  title: string
  area: string | null
  sourceType: string
  summary: string
  sourceUrl: string | null
  author: string | null
  why: string
}

interface DigestContent {
  period: { start: string; end: string; nodeCount: number; bookmarkCount?: number }
  headline?: string
  lede?: string
  features?: Feature[]
  domains?: Array<{ name: string; count: number }>
  realAuthors?: Array<{ name: string; handle: string | null; count: number }>
  aiSummary: string
  topTopics?: Array<{ topic: string; count: number }>
  topAuthors?: Array<{ handle: string; name: string; count: number }>
}

interface DigestData {
  id: string
  generatedAt: string
  content: DigestContent
}

export default function DigestPage() {
  const [digest, setDigest] = useState<DigestData | null>(null)
  const [loading, setLoading] = useState(true)
  const [generating, setGenerating] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    void load()
  }, [])

  async function load() {
    setLoading(true)
    try {
      const res = await fetch('/api/digest')
      const data = await res.json()
      setDigest(data.digest ?? null)
    } catch {
      setError('Error al cargar el semanario')
    } finally {
      setLoading(false)
    }
  }

  async function generate() {
    setGenerating(true)
    setError(null)
    try {
      const res = await fetch('/api/digest', { method: 'POST' })
      const data = await res.json()
      if (data.error) throw new Error(data.error)
      setDigest(data.digest ?? null)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error al generar')
    } finally {
      setGenerating(false)
    }
  }

  const c = digest?.content
  const features = c?.features ?? []
  const headline = c?.headline ?? 'Semanario del Second Brain'
  const lede = c?.lede ?? c?.aiSummary
  const nodeCount = c?.period?.nodeCount ?? c?.period?.bookmarkCount ?? 0

  return (
    <div className="min-h-screen">
      <div className="midor-page max-w-3xl">
        <header className="midor-page-hero flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
          <div className="min-w-0">
            <p className="midor-section-label" style={{ color: 'var(--apple-orange)' }}>
              <Newspaper size={14} strokeWidth={1.75} aria-hidden />
              El Semanario
            </p>
            <h1 className="midor-title">El Semanario</h1>
            <p className="midor-subtitle">
              Edición del Second Brain
              {digest?.generatedAt &&
                ` · ${new Date(digest.generatedAt).toLocaleDateString('es', {
                  weekday: 'long',
                  day: 'numeric',
                  month: 'long',
                })}`}
            </p>
          </div>
          <button
            onClick={() => void generate()}
            disabled={generating}
            className="apple-btn apple-btn-secondary text-xs disabled:opacity-50 shrink-0"
          >
            {generating ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
            Generar edición
          </button>
        </header>

        {loading ? (
          <div className="flex justify-center py-24 text-zinc-500">
            <Loader2 className="animate-spin" />
          </div>
        ) : !digest ? (
          <div className="text-center py-16 border border-dashed border-[var(--apple-separator)] rounded-2xl">
            <p className="text-zinc-400 mb-4">Aún no hay edición del semanario.</p>
            <button
              onClick={() => void generate()}
              disabled={generating}
              className="px-4 py-2 rounded-xl bg-amber-700 hover:bg-amber-600 text-[var(--apple-label)] text-sm"
            >
              {generating ? 'Redactando…' : 'Publicar primera edición'}
            </button>
          </div>
        ) : (
          <article className="font-serif">
            {/* Masthead */}
            <header className="border-y-2 border-zinc-100/90 py-6 mb-8">
              <h1 className="text-3xl md:text-4xl font-bold text-zinc-50 leading-tight tracking-tight">
                {headline}
              </h1>
              <p className="mt-4 text-base text-zinc-300 leading-relaxed">{lede}</p>
              <p className="mt-3 text-[11px] text-zinc-500 font-sans uppercase tracking-wider">
                {nodeCount} nodos en el periodo · no es un contador de bookmarks
              </p>
            </header>

            {/* Features — 5-6 portadas */}
            <section className="space-y-8 mb-12">
              <h2 className="text-xs font-sans font-bold uppercase tracking-[0.2em] text-zinc-500 border-b border-[var(--apple-separator)] pb-2">
                En portada
              </h2>
              {features.length === 0 ? (
                <p className="text-sm text-zinc-500 font-sans">
                  Regenera el semanario para elegir 5–6 nodos destacados.
                </p>
              ) : (
                features.map((f, i) => (
                  <div
                    key={f.id}
                    className={`pb-8 ${i < features.length - 1 ? 'border-b border-zinc-800' : ''}`}
                  >
                    <div className="flex items-center gap-2 text-[10px] font-sans uppercase tracking-wider text-amber-600/90 mb-1">
                      <span>{f.area ?? f.sourceType}</span>
                      {f.author && <span className="text-zinc-600">· {f.author}</span>}
                    </div>
                    <h3 className="text-xl font-bold text-zinc-50 leading-snug">{f.title}</h3>
                    <p className="mt-2 text-sm text-zinc-400 leading-relaxed">{f.summary}</p>
                    <p className="mt-2 text-sm text-zinc-500 italic">{f.why}</p>
                    <div className="mt-3 flex gap-3 font-sans text-xs">
                      {f.sourceUrl && (
                        <a
                          href={f.sourceUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-indigo-400 hover:underline"
                        >
                          <ExternalLink size={11} /> Abrir fuente
                        </a>
                      )}
                      <Link href={`/feed?focus=${f.id}`} className="text-emerald-400 hover:underline">
                        Estudiar
                      </Link>
                      <Link href={`/paths?seed=${f.id}`} className="text-violet-400 hover:underline">
                        Ruta
                      </Link>
                    </div>
                  </div>
                ))
              )}
            </section>

            {/* Editorial */}
            {c?.aiSummary && (
              <section className="mb-12 glass-card p-6">
                <h2 className="text-xs font-sans font-bold uppercase tracking-[0.2em] text-zinc-500 mb-3">
                  Columna
                </h2>
                <p className="text-sm text-zinc-300 leading-relaxed whitespace-pre-wrap">
                  {c.aiSummary}
                </p>
              </section>
            )}

            {/* Sidebars */}
            <div className="grid md:grid-cols-2 gap-8 font-sans">
              {c?.domains && c.domains.length > 0 && (
                <section>
                  <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-500 mb-3">
                    Dominios de la semana
                  </h3>
                  <ul className="space-y-1.5">
                    {c.domains.map((d) => (
                      <li key={d.name} className="flex justify-between text-sm text-zinc-300">
                        <span className="truncate">{d.name}</span>
                        <span className="text-zinc-600 tabular-nums">{d.count}</span>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
              {c?.realAuthors && c.realAuthors.length > 0 && (
                <section>
                  <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-500 mb-3 flex items-center gap-1">
                    <Users size={12} /> Voces
                  </h3>
                  <ul className="space-y-1.5">
                    {c.realAuthors.map((a) => (
                      <li key={a.name} className="text-sm text-zinc-300">
                        {a.handle ? (
                          <a
                            href={`https://x.com/${a.handle.replace(/^@/, '')}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="hover:text-indigo-400"
                          >
                            {a.name}
                          </a>
                        ) : (
                          a.name
                        )}
                        <span className="text-zinc-600 ml-2">×{a.count}</span>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
            </div>
          </article>
        )}

        {error && (
          <p className="mt-6 text-sm text-red-400">{error}</p>
        )}
      </div>
    </div>
  )
}
