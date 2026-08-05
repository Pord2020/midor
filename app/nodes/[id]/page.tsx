'use client'

import { use, useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import {
  ArrowLeft,
  Brain,
  ExternalLink,
  FileText,
  Loader2,
  MessageSquare,
  Network,
  Route,
  Trash2,
} from 'lucide-react'
import { displayAuthor, originLabel, resourceKindLabel, typeLabel } from '@/lib/resource'

interface NodeResource {
  label: string
  url: string
  kind: string
}

interface NodeDetail {
  id: string
  title: string | null
  text: string
  content: string | null
  sourceType: string
  area: string | null
  vaultPath: string
  status: string | null
  authorHandle: string | null
  authorName: string | null
  sourceUrl: string | null
  origin: string | null
  resources?: NodeResource[]
  categories: Array<{ id: string; name: string; slug: string; color: string }>
}

interface EdgeNode {
  id: string
  title: string | null
  sourceType: string
  area: string | null
  strength?: string
  reason?: string | null
}

export default function NodePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  const router = useRouter()
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [node, setNode] = useState<NodeDetail | null>(null)
  const [prereqs, setPrereqs] = useState<EdgeNode[]>([])
  const [unlocks, setUnlocks] = useState<EdgeNode[]>([])
  const [wikilinks, setWikilinks] = useState<EdgeNode[]>([])
  const [showFull, setShowFull] = useState(false)

  useEffect(() => {
    setLoading(true)
    fetch(`/api/nodes/${id}`)
      .then(async (r) => {
        if (!r.ok) throw new Error('Nodo no encontrado')
        return r.json()
      })
      .then((data) => {
        setNode(data.node)
        setPrereqs(data.prerequisites ?? [])
        setUnlocks(data.unlocks ?? [])
        setWikilinks(data.wikilinks ?? [])
      })
      .catch((e) => setError(e instanceof Error ? e.message : 'Error'))
      .finally(() => setLoading(false))
  }, [id])

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center text-zinc-500">
        <Loader2 className="animate-spin mr-2" /> Cargando nodo…
      </div>
    )
  }

  if (error || !node) {
    return (
      <div className="midor-page max-w-xl text-center">
        <p className="text-zinc-400 mb-4">{error ?? 'Nodo no encontrado'}</p>
        <Link href="/bookmarks" className="text-indigo-400 text-sm hover:underline">
          ← Explorar nodos
        </Link>
      </div>
    )
  }

  const author = displayAuthor(node)
  const body = showFull && node.content ? node.content : node.text

  return (
    <div className="midor-page max-w-3xl">
      <Link
        href="/bookmarks"
        className="inline-flex items-center gap-1.5 text-xs text-zinc-500 hover:text-zinc-300 mb-6"
      >
        <ArrowLeft size={12} /> Explorar nodos
      </Link>

      <div className="flex flex-wrap items-center gap-2 mb-3">
        <span className="text-[10px] uppercase font-bold tracking-wide px-2 py-0.5 rounded bg-zinc-800 text-zinc-300">
          {typeLabel(node.sourceType)}
        </span>
        {node.origin && (
          <span className="text-[10px] text-zinc-500">{originLabel(node.origin)}</span>
        )}
        {node.area && <span className="text-[10px] text-zinc-500">{node.area}</span>}
        {node.status && (
          <span className="text-[10px] text-amber-500/80">{node.status}</span>
        )}
      </div>

      <h1 className="text-2xl md:text-3xl font-bold text-[var(--apple-label)] leading-tight mb-2">
        {node.title}
      </h1>
      {author && <p className="text-sm text-zinc-400 mb-4">{author}</p>}

      <code className="block text-[11px] text-zinc-600 font-mono mb-6 break-all">
        {node.vaultPath}
      </code>

      {/* Primary actions */}
      <div className="flex flex-wrap gap-2 mb-8">
        {node.sourceUrl && (
          <a
            href={node.sourceUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[var(--apple-blue)] hover:brightness-110 text-[var(--apple-label)] text-sm font-semibold"
          >
            <ExternalLink size={14} /> Abrir recurso original
          </a>
        )}
        <Link
          href={`/ask?q=${encodeURIComponent(`Explícame y conecta: ${node.title}`)}`}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[var(--apple-purple)] hover:brightness-110 text-[var(--apple-label)] text-sm font-medium"
        >
          <MessageSquare size={14} /> Preguntar
        </Link>
        {!confirmDelete ? (
          <button
            type="button"
            onClick={() => setConfirmDelete(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl glass-thin text-[#ff453a] text-sm font-medium hover:bg-[#ff453a]/10"
          >
            <Trash2 size={14} /> Eliminar
          </button>
        ) : (
          <div className="inline-flex items-center gap-2 px-3 py-2 rounded-xl bg-[#ff453a]/10 border border-[#ff453a]/30">
            <span className="text-xs text-[var(--apple-label-secondary)]">
              ¿Borrar del índice (y del vault si es captura)?
            </span>
            <button
              type="button"
              disabled={deleting}
              onClick={() => setConfirmDelete(false)}
              className="text-xs px-2 py-1 rounded-lg text-[var(--apple-label-tertiary)] hover:bg-[var(--apple-fill)]"
            >
              Cancelar
            </button>
            <button
              type="button"
              disabled={deleting}
              onClick={async () => {
                setDeleting(true)
                try {
                  const r = await fetch(`/api/bookmarks/${id}?deleteFile=1`, {
                    method: 'DELETE',
                  })
                  if (!r.ok) throw new Error('fail')
                  router.push('/bookmarks')
                } catch {
                  setDeleting(false)
                  setConfirmDelete(false)
                }
              }}
              className="text-xs px-2 py-1 rounded-lg bg-[#ff453a]/25 text-[#ff453a] font-semibold disabled:opacity-50"
            >
              {deleting ? '…' : 'Sí, borrar'}
            </button>
          </div>
        )}
        <Link
          href={`/paths?seed=${node.id}`}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-[12px] glass-thin text-zinc-200 text-sm"
        >
          <Route size={14} /> Ruta
        </Link>
        <Link
          href={`/feed?focus=${node.id}`}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-700/80 hover:bg-emerald-600 text-[var(--apple-label)] text-sm"
        >
          <Brain size={14} /> Estudiar en feed
        </Link>
        <Link
          href={`/graph?focus=${node.id}`}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-[12px] glass-thin text-zinc-200 text-sm"
        >
          <Network size={14} /> Grafo
        </Link>
      </div>

      {/* Recursos: fuente + enlaces del contenido (GitHub, páginas…) */}
      {(node.sourceUrl || (node.resources && node.resources.length > 0)) && (
        <section className="glass-card p-5 mb-8">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-500 mb-3">
            Recursos
          </h2>
          <ul className="space-y-2">
            {node.sourceUrl && (
              <li>
                <a
                  href={node.sourceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-start gap-3 rounded-xl border border-indigo-500/30 bg-indigo-500/10 px-3 py-2.5 hover:border-indigo-400/50 transition-colors"
                >
                  <ExternalLink size={14} className="text-indigo-400 shrink-0 mt-0.5" />
                  <span className="min-w-0">
                    <span className="block text-sm font-medium text-zinc-100">
                      {node.origin === 'youtube'
                        ? 'Video en YouTube'
                        : node.origin === 'x'
                          ? 'Post en X'
                          : 'Fuente original'}
                    </span>
                    <span className="block text-[11px] font-mono text-zinc-500 break-all">
                      {node.sourceUrl}
                    </span>
                  </span>
                </a>
              </li>
            )}
            {(node.resources ?? []).map((r) => (
              <li key={r.url}>
                <a
                  href={r.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-start gap-3 rounded-xl border border-[var(--apple-separator)] bg-zinc-950/60 px-3 py-2.5 hover:border-[var(--glass-highlight)] transition-colors"
                >
                  <ExternalLink size={14} className="text-zinc-500 shrink-0 mt-0.5" />
                  <span className="min-w-0">
                    <span className="flex items-center gap-2 flex-wrap">
                      <span className="text-[10px] uppercase tracking-wide text-zinc-500">
                        {resourceKindLabel(r.kind)}
                      </span>
                      <span className="text-sm font-medium text-zinc-100">{r.label}</span>
                    </span>
                    <span className="block text-[11px] font-mono text-zinc-500 break-all mt-0.5">
                      {r.url}
                    </span>
                  </span>
                </a>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Body */}
      <section className="glass-card p-5 mb-8">
        <div className="flex items-center gap-2 mb-3 text-xs text-zinc-500">
          <FileText size={12} /> Extracto
          {node.content && node.content.length > node.text.length && (
            <button
              onClick={() => setShowFull((v) => !v)}
              className="ml-auto text-indigo-400 hover:underline"
            >
              {showFull ? 'Resumen' : 'Ver más del cuerpo'}
            </button>
          )}
        </div>
        <div className="text-sm text-zinc-300 leading-relaxed whitespace-pre-wrap prose-invert max-h-[480px] overflow-y-auto">
          {body}
        </div>
      </section>

      {node.categories.length > 0 && (
        <div className="flex flex-wrap gap-2 mb-8">
          {node.categories.map((c) => (
            <Link
              key={c.id}
              href={`/categories/${c.slug}`}
              className="text-xs px-2 py-1 rounded-full"
              style={{ backgroundColor: `${c.color}22`, color: c.color }}
            >
              {c.name}
            </Link>
          ))}
        </div>
      )}

      {/* Graph relations */}
      <div className="grid md:grid-cols-2 gap-6">
        <section>
          <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-500 mb-2">
            Prerequisitos ({prereqs.length})
          </h2>
          {prereqs.length === 0 ? (
            <p className="text-xs text-zinc-600">Sin edges de prerequisito aún.</p>
          ) : (
            <ul className="space-y-1.5">
              {prereqs.map((p) => (
                <li key={p.id}>
                  <Link
                    href={`/nodes/${p.id}`}
                    className="block text-sm text-zinc-300 hover:text-violet-300 truncate"
                  >
                    {p.title}
                    {p.strength && (
                      <span className="text-[10px] text-zinc-600 ml-1">{p.strength}</span>
                    )}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section>
          <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-500 mb-2">
            Desbloquea ({unlocks.length})
          </h2>
          {unlocks.length === 0 ? (
            <p className="text-xs text-zinc-600">Nadie lo declara como prereq aún.</p>
          ) : (
            <ul className="space-y-1.5">
              {unlocks.map((p) => (
                <li key={p.id}>
                  <Link
                    href={`/nodes/${p.id}`}
                    className="block text-sm text-zinc-300 hover:text-emerald-300 truncate"
                  >
                    {p.title}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {wikilinks.length > 0 && (
        <section className="mt-8">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-500 mb-2">
            Wikilinks ({wikilinks.length})
          </h2>
          <div className="flex flex-wrap gap-2">
            {wikilinks.map((w) => (
              <Link
                key={w.id}
                href={`/nodes/${w.id}`}
                className="text-xs px-2 py-1 rounded-lg bg-zinc-900 border border-[var(--apple-separator)] text-zinc-400 hover:text-zinc-200"
              >
                {w.title}
              </Link>
            ))}
          </div>
        </section>
      )}

      <p className="mt-10 text-[11px] text-zinc-600">
        El vault Markdown es la SSOT. Esta ficha es de solo lectura — no se borran notas desde
        Midor.
      </p>
    </div>
  )
}
