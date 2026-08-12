'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { ArrowLeft, Loader2, Sparkles, Orbit } from 'lucide-react'
import dynamic from 'next/dynamic'

const PathsUniverse3D = dynamic(() => import('@/components/paths-universe-3d'), {
  ssr: false,
  loading: () => (
    <div className="h-[calc(100vh-8rem)] flex items-center justify-center text-zinc-500 rounded-2xl border border-zinc-800">
      <Loader2 className="animate-spin mr-2" /> Cargando WebGL…
    </div>
  ),
})

interface Topic {
  id: string
  title: string | null
  text?: string
  area: string | null
  sourceType: string
}

interface Dep {
  topicId: string
  prerequisiteId: string
  strength?: string
  reason?: string | null
}

export default function UniversePage() {
  const [topics, setTopics] = useState<Topic[]>([])
  const [deps, setDeps] = useState<Dep[]>([])
  const [loading, setLoading] = useState(true)
  const [inferring, setInferring] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function load() {
    setLoading(true)
    setError(null)
    try {
      const res = await fetch('/api/learn/paths?graph=1')
      const data = await res.json()
      setTopics(data.topics ?? [])
      setDeps(data.dependencies ?? [])
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error al cargar el grafo')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void load()
    // instrumentación: vistas del universo
    void fetch('/api/metrics', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ event: 'universe_views' }),
    }).catch(() => {})
  }, [])

  async function infer() {
    setInferring(true)
    try {
      await fetch('/api/learn/paths', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'compile', limit: 200 }),
      })
      await load()
    } finally {
      setInferring(false)
    }
  }

  return (
    <div className="min-h-screen flex flex-col">
      <div className="shrink-0 px-4 md:px-6 py-5 border-b border-[var(--apple-separator)] flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <Link
            href="/paths"
            className="text-[var(--apple-label-tertiary)] hover:text-[var(--apple-label)] shrink-0 p-2 rounded-full hover:bg-[var(--apple-fill)] transition-colors"
            title="Volver a rutas"
          >
            <ArrowLeft size={16} strokeWidth={1.75} />
          </Link>
          <div className="midor-page-hero !mb-0 min-w-0">
            <p className="midor-section-label" style={{ color: 'var(--apple-purple)' }}>
              <Orbit size={14} strokeWidth={1.75} aria-hidden />
              Universo
            </p>
            <h1 className="midor-title !text-[clamp(28px,4vw,40px)] truncate">
              Mapa 3D de aprendizaje
            </h1>
            <p className="midor-subtitle !text-[15px] !mt-1 hidden sm:block">
              Inspirado en{' '}
              <a
                href="https://withmarble.com/curriculum/"
                target="_blank"
                rel="noopener noreferrer"
                className="text-[var(--apple-purple)] underline underline-offset-2"
              >
                Marble curriculum
              </a>
              · Three.js · prerequisitos del Second Brain
            </p>
          </div>
        </div>
        <div className="flex gap-2">
          <button
            onClick={() => void infer()}
            disabled={inferring || loading}
            className="apple-btn apple-btn-ask text-xs disabled:opacity-50"
          >
            {inferring ? (
              <Loader2 size={12} className="animate-spin" />
            ) : (
              <Sparkles size={12} />
            )}
            {inferring ? 'Compilando grafo…' : 'Compilar grafo de aprendizaje'}
          </button>
          <Link
            href="/paths"
            className="apple-btn apple-btn-secondary text-xs"
            title="Abre la página de rutas (flowchart), no una vista 2D de este grafo"
          >
            Ver rutas
          </Link>
        </div>
      </div>

      <div className="flex-1 p-3 md:p-4 min-h-0">
        {loading ? (
          <div className="h-[calc(100vh-8rem)] flex items-center justify-center text-zinc-500">
            <Loader2 className="animate-spin mr-2" /> Cargando grafo…
          </div>
        ) : error ? (
          <div className="text-red-400 text-sm p-8 text-center">{error}</div>
        ) : topics.length === 0 ? (
          <div className="h-[calc(100vh-8rem)] flex flex-col items-center justify-center text-zinc-500 text-sm gap-3">
            <p>No hay conceptos en el índice. Sincroniza el vault.</p>
            <Link href="/import" className="text-indigo-400 hover:underline">
              Ir a Capturar
            </Link>
          </div>
        ) : deps.length === 0 ? (
          <div className="h-[calc(100vh-8rem)] flex flex-col items-center justify-center text-zinc-500 text-sm gap-3 px-6 text-center">
            <p>
              Hay {topics.length} conceptos pero aún no hay dependencias. Genera el grafo con
              IA o declara <code className="text-zinc-400">prerequisites</code> en el vault.
            </p>
            <button
              onClick={() => void infer()}
              disabled={inferring}
              className="apple-btn apple-btn-ask"
            >
              {inferring ? 'Inferiendo…' : 'Sugerir dependencias (IA)'}
            </button>
          </div>
        ) : (
          <PathsUniverse3D nodes={topics} links={deps} />
        )}
      </div>
    </div>
  )
}
