'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import {
  Archive,
  BookmarkPlus,
  Check,
  ExternalLink,
  Loader2,
  Newspaper,
  RefreshCw,
} from 'lucide-react'

type Article = {
  id: string
  order: number
  section: string
  title: string
  dek: string | null
  bodyMd: string
  whyItMatters: string | null
  questionsJson: string | null
  sources?: Array<{
    bookmarkId: string
    bookmark: {
      id: string
      title: string | null
      vaultPath: string | null
      area: string | null
    }
  }>
}

type Edition = {
  id: string
  weekKey: string
  version: number
  title: string
  headline: string
  lede: string
  status: string
  checksum: string | null
  vaultPath: string | null
  generatedAt: string
  articles?: Article[]
  readingState?: { read: boolean; savedForLater: boolean } | null
  _count?: { articles: number }
}

type EditionListItem = Edition & { _count?: { articles: number } }

const SECTION_LABEL: Record<string, string> = {
  portada: 'Portada',
  lo_nuevo: 'Lo nuevo',
  ideas_conectadas: 'Ideas conectadas',
  herramientas: 'Herramientas / empresas',
  aprender: 'Aprender esta semana',
  archivo: 'Archivo',
}

export default function DigestPage() {
  const [edition, setEdition] = useState<Edition | null>(null)
  const [archive, setArchive] = useState<EditionListItem[]>([])
  const [loading, setLoading] = useState(true)
  const [generating, setGenerating] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [showArchive, setShowArchive] = useState(false)

  const load = useCallback(async (id?: string) => {
    setLoading(true)
    setError(null)
    try {
      if (id) {
        const res = await fetch(`/api/digest?id=${encodeURIComponent(id)}`)
        const data = await res.json()
        setEdition(data.edition ?? null)
      } else {
        const [main, list] = await Promise.all([
          fetch('/api/digest'),
          fetch('/api/digest?list=1'),
        ])
        const data = await main.json()
        const listData = await list.json()
        setEdition(data.edition ?? null)
        // If only legacy digest, still show empty edition state
        setArchive(listData.editions ?? [])
      }
    } catch {
      setError('Error al cargar el semanario')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  async function generate(force = false) {
    setGenerating(true)
    setError(null)
    try {
      const res = await fetch('/api/digest', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ forceNewVersion: force }),
      })
      const data = await res.json()
      if (data.error) throw new Error(data.error)
      setEdition(data.edition ?? null)
      await load(data.edition?.id)
      const list = await fetch('/api/digest?list=1')
      const listData = await list.json()
      setArchive(listData.editions ?? [])
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error al generar')
    } finally {
      setGenerating(false)
    }
  }

  async function patchReading(patch: { read?: boolean; savedForLater?: boolean }) {
    if (!edition) return
    await fetch('/api/digest', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reading: { editionId: edition.id, ...patch } }),
    })
    setEdition((prev) =>
      prev
        ? {
            ...prev,
            readingState: {
              read: patch.read ?? prev.readingState?.read ?? false,
              savedForLater: patch.savedForLater ?? prev.readingState?.savedForLater ?? false,
            },
          }
        : prev,
    )
  }

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center gap-2 text-[var(--apple-label-tertiary)]">
        <Loader2 className="animate-spin" size={18} />
        Cargando Semanario…
      </div>
    )
  }

  const articles = edition?.articles ?? []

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
              Periódico personal del Second Brain
              {edition?.weekKey ? ` · ${edition.weekKey}` : ''}
              {edition?.version ? ` · v${edition.version}` : ''}
            </p>
          </div>
          <div className="flex flex-wrap gap-2 shrink-0">
            <button
              type="button"
              className="apple-btn apple-btn-secondary"
              onClick={() => setShowArchive((v) => !v)}
            >
              <Archive size={14} />
              Archivo
            </button>
            <button
              type="button"
              className="apple-btn apple-btn-primary"
              disabled={generating}
              onClick={() => void generate(false)}
            >
              {generating ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
              {generating ? 'Generando…' : edition ? 'Actualizar semana' : 'Generar edición'}
            </button>
          </div>
        </header>

        {error && (
          <div className="mb-4 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300" role="alert">
            {error}
          </div>
        )}

        {showArchive && (
          <section className="mb-6 glass-thin rounded-2xl p-4" aria-label="Archivo de ediciones">
            <h2 className="text-sm font-semibold mb-3">Archivo</h2>
            {archive.length === 0 ? (
              <p className="text-xs text-[var(--apple-label-tertiary)]">Sin ediciones aún.</p>
            ) : (
              <ul className="space-y-2">
                {archive.map((ed) => (
                  <li key={ed.id}>
                    <button
                      type="button"
                      className={`w-full text-left px-3 py-2 rounded-xl text-sm hover:bg-white/5 ${
                        edition?.id === ed.id ? 'bg-white/5 ring-1 ring-[var(--apple-orange)]/30' : ''
                      }`}
                      onClick={() => {
                        void load(ed.id)
                        setShowArchive(false)
                      }}
                    >
                      <span className="font-medium">{ed.weekKey}</span>
                      <span className="text-[var(--apple-label-tertiary)]">
                        {' '}
                        v{ed.version} · {ed.headline.slice(0, 60)}
                        {ed.readingState?.read ? ' · leído' : ''}
                        {ed.readingState?.savedForLater ? ' · guardado' : ''}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {edition && (
              <button
                type="button"
                className="mt-3 text-xs text-[var(--apple-blue)]"
                onClick={() => void generate(true)}
              >
                Regenerar versión nueva de esta semana (no pisa la anterior)
              </button>
            )}
          </section>
        )}

        {!edition ? (
          <div className="glass-thin rounded-2xl p-8 text-center space-y-3">
            <Newspaper size={28} className="mx-auto opacity-40" />
            <p className="text-[var(--apple-label-secondary)]">
              Aún no hay edición del Semanario. Genera la de esta semana a partir de tus nodos.
            </p>
            <button
              type="button"
              className="apple-btn apple-btn-primary"
              disabled={generating}
              onClick={() => void generate(false)}
            >
              Generar primera edición
            </button>
          </div>
        ) : (
          <>
            <article className="mb-8">
              <p className="text-xs uppercase tracking-widest text-[var(--apple-orange)] mb-2">
                {edition.title}
              </p>
              <h2 className="text-3xl sm:text-4xl font-semibold leading-tight mb-3">
                {edition.headline}
              </h2>
              <p className="text-lg text-[var(--apple-label-secondary)] leading-relaxed mb-4">
                {edition.lede}
              </p>
              <div className="flex flex-wrap gap-2 mb-6">
                <button
                  type="button"
                  className="apple-btn apple-btn-secondary text-xs"
                  onClick={() => void patchReading({ read: !edition.readingState?.read })}
                >
                  <Check size={12} />
                  {edition.readingState?.read ? 'Marcar no leído' : 'Marcar leído'}
                </button>
                <button
                  type="button"
                  className="apple-btn apple-btn-secondary text-xs"
                  onClick={() =>
                    void patchReading({ savedForLater: !edition.readingState?.savedForLater })
                  }
                >
                  <BookmarkPlus size={12} />
                  {edition.readingState?.savedForLater ? 'Quitar de después' : 'Guardar para después'}
                </button>
              </div>
              {edition.vaultPath && (
                <p className="text-xs text-[var(--apple-label-tertiary)] mb-4">
                  Markdown durable: <code>{edition.vaultPath}</code>
                  {edition.checksum ? ` · checksum ${edition.checksum.slice(0, 12)}…` : ''}
                </p>
              )}
            </article>

            <div className="space-y-8">
              {articles.map((a) => {
                let questions: string[] = []
                try {
                  questions = a.questionsJson ? (JSON.parse(a.questionsJson) as string[]) : []
                } catch {
                  questions = []
                }
                return (
                  <article key={a.id} className="glass-thin rounded-2xl p-5 sm:p-6">
                    <p className="text-xs uppercase tracking-wide text-[var(--apple-orange)] mb-1">
                      {SECTION_LABEL[a.section] ?? a.section}
                    </p>
                    <h3 className="text-xl font-semibold mb-2">{a.title}</h3>
                    {a.dek && (
                      <p className="text-[var(--apple-label-secondary)] italic mb-4">{a.dek}</p>
                    )}
                    <div className="prose prose-invert prose-sm max-w-none whitespace-pre-wrap text-[var(--apple-label-secondary)]">
                      {a.bodyMd}
                    </div>
                    {a.whyItMatters && (
                      <div className="mt-4 rounded-xl bg-white/5 px-4 py-3">
                        <p className="text-xs font-semibold mb-1">Por qué importa</p>
                        <p className="text-sm">{a.whyItMatters}</p>
                      </div>
                    )}
                    {questions.length > 0 && (
                      <div className="mt-4">
                        <p className="text-xs font-semibold mb-1">Preguntas para seguir aprendiendo</p>
                        <ul className="list-disc pl-5 text-sm space-y-1">
                          {questions.map((q, i) => (
                            <li key={i}>{q}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {(a.sources?.length ?? 0) > 0 && (
                      <div className="mt-4 border-t border-white/10 pt-3">
                        <p className="text-xs font-semibold mb-2">Fuentes</p>
                        <ul className="space-y-1">
                          {a.sources!.map((s) => (
                            <li key={s.bookmarkId} className="text-sm">
                              <Link
                                href={`/nodes/${s.bookmark.id}`}
                                className="text-[var(--apple-blue)] hover:underline inline-flex items-center gap-1"
                              >
                                {s.bookmark.title ?? s.bookmark.id}
                                <ExternalLink size={12} />
                              </Link>
                              {s.bookmark.vaultPath && (
                                <span className="text-xs text-[var(--apple-label-tertiary)] ml-2">
                                  {s.bookmark.vaultPath}
                                </span>
                              )}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </article>
                )
              })}
            </div>
          </>
        )}
      </div>
    </div>
  )
}
