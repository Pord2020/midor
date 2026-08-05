'use client'

import { useState } from 'react'
import Link from 'next/link'
import {
  BookOpen,
  Box,
  ExternalLink,
  FileText,
  Lightbulb,
  Map,
  Sparkles,
  Trash2,
  Youtube,
} from 'lucide-react'
import type { BookmarkWithMedia } from '@/lib/types'
import {
  displayAuthor,
  originLabel,
  parseEntities,
  resolveResources,
  resourceKindLabel,
  typeLabel,
} from '@/lib/resource'

const TYPE_META: Record<
  string,
  { color: string; icon: React.ComponentType<{ size?: number; className?: string }> }
> = {
  concepto: { color: '#8b5cf6', icon: Lightbulb },
  entidad: { color: '#06b6d4', icon: Box },
  fuente: { color: '#6366f1', icon: FileText },
  moc: { color: '#f59e0b', icon: Map },
  insight: { color: '#10b981', icon: Sparkles },
}

export default function NoteCard({
  bookmark,
  compact = false,
  onDeleted,
}: {
  bookmark: BookmarkWithMedia & { entities?: string | null }
  compact?: boolean
  /** Called after successful delete so lists can remove the card */
  onDeleted?: (id: string) => void
}) {
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [gone, setGone] = useState(false)
  const [deleteError, setDeleteError] = useState('')

  const meta = TYPE_META[bookmark.sourceType] ?? { color: '#71717a', icon: BookOpen }
  const Icon = meta.icon
  const title = bookmark.title || bookmark.sourceId.split('/').pop()?.replace(/\.md$/, '') || 'Sin título'
  const path = bookmark.vaultPath || bookmark.sourceId
  const area = bookmark.area || bookmark.categories[0]?.name
  const res = parseEntities(bookmark.entities)
  const author = displayAuthor(bookmark)
  const sourceUrl = res.sourceUrl
  const linked = resolveResources({
    entities: bookmark.entities,
    content: bookmark.content,
    sourceUrl,
    origin: res.origin,
    title: bookmark.title,
  })

  async function handleDelete() {
    setDeleting(true)
    setDeleteError('')
    try {
      const res = await fetch(`/api/bookmarks/${bookmark.id}?deleteFile=1`, {
        method: 'DELETE',
      })
      const data = (await res.json().catch(() => ({}))) as { error?: string }
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`)
      setGone(true)
      onDeleted?.(bookmark.id)
    } catch (e) {
      setDeleteError(e instanceof Error ? e.message : 'No se pudo eliminar')
      setConfirmDelete(false)
    } finally {
      setDeleting(false)
    }
  }

  if (gone) return null

  return (
    <div className="glass-card apple-lift p-5 group h-full flex flex-col">
      <div className="relative z-10 flex flex-col h-full">
      <div className="flex items-start gap-3 mb-2">
        <div
          className="w-9 h-9 rounded-[var(--radius-sm)] flex items-center justify-center shrink-0"
          style={{ backgroundColor: `${meta.color}20`, boxShadow: `inset 0 0 0 0.5px ${meta.color}40` }}
        >
          {res.origin === 'youtube' ? (
            <Youtube size={16} className="text-[#ff453a]" strokeWidth={1.75} />
          ) : (
            <span style={{ color: meta.color }} className="inline-flex">
              <Icon size={16} />
            </span>
          )}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 flex-wrap">
            <span
              className="text-[10px] font-semibold tracking-[-0.01em] px-2 py-0.5 rounded-full"
              style={{ backgroundColor: `${meta.color}22`, color: meta.color }}
            >
              {typeLabel(bookmark.sourceType)}
            </span>
            {res.origin && res.origin !== 'wiki' && (
              <span className="text-[10px] text-[var(--apple-label-tertiary)]">{originLabel(res.origin)}</span>
            )}
            {area && <span className="text-[10px] text-[var(--apple-label-tertiary)] truncate max-w-[140px]">{area}</span>}
          </div>
          <Link href={`/nodes/${bookmark.id}`}>
            <h3 className="text-[15px] font-semibold text-[var(--apple-label)] mt-1 line-clamp-2 tracking-[-0.02em] group-hover:text-[var(--apple-blue)] transition-colors">
              {title}
            </h3>
          </Link>
          {author && (
            <p className="text-[13px] text-[var(--apple-label-secondary)] mt-0.5">{author}</p>
          )}
        </div>
        {/* Trash — top right */}
        <div className="shrink-0">
          {!confirmDelete ? (
            <button
              type="button"
              title="Eliminar de Midor"
              aria-label="Eliminar"
              onClick={(e) => {
                e.preventDefault()
                e.stopPropagation()
                setConfirmDelete(true)
              }}
              className="p-1.5 rounded-lg text-[var(--apple-label-tertiary)] hover:text-[#ff453a] hover:bg-[#ff453a]/12 transition-colors opacity-70 group-hover:opacity-100"
            >
              <Trash2 size={15} strokeWidth={1.75} />
            </button>
          ) : (
            <div
              className="flex flex-col items-end gap-1 max-w-[140px]"
              onClick={(e) => e.stopPropagation()}
            >
              <p className="text-[10px] text-[var(--apple-label-secondary)] text-right leading-snug">
                ¿Eliminar? Se quita del índice y del vault si es captura.
              </p>
              <div className="flex gap-1">
                <button
                  type="button"
                  disabled={deleting}
                  onClick={() => setConfirmDelete(false)}
                  className="text-[10px] px-2 py-0.5 rounded-full apple-btn apple-btn-secondary"
                >
                  No
                </button>
                <button
                  type="button"
                  disabled={deleting}
                  onClick={() => void handleDelete()}
                  className="text-[10px] px-2 py-0.5 rounded-full bg-[#ff453a]/20 text-[#ff453a] font-semibold hover:bg-[#ff453a]/30 disabled:opacity-50"
                >
                  {deleting ? '…' : 'Sí, borrar'}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
      {deleteError && (
        <p className="text-[11px] text-[#ff453a] mb-2">{deleteError}</p>
      )}

      {!compact && (
        <p className="text-[15px] text-[var(--apple-label-secondary)] leading-relaxed line-clamp-3 flex-1">{bookmark.text}</p>
      )}

      {/* Recursos: post/video original (★) + GitHub/páginas */}
      {linked.length > 0 ? (
        <div className="mt-3 space-y-1.5">
          <p className="text-[10px] font-semibold tracking-[0.04em] uppercase text-[var(--apple-label-tertiary)]">
            Recursos
          </p>
          {linked.slice(0, 5).map((r) => (
            <a
              key={r.url}
              href={r.url}
              target="_blank"
              rel="noopener noreferrer"
              className={`flex items-start gap-2 w-full px-2.5 py-1.5 rounded-[10px] text-[11px] transition-colors tracking-[-0.01em] ${
                r.isPrimary
                  ? 'bg-[var(--apple-blue)] hover:brightness-110 text-white'
                  : 'glass-thin text-[var(--apple-label-secondary)] hover:text-[var(--apple-label)]'
              }`}
              onClick={(e) => e.stopPropagation()}
              title={r.url}
            >
              <ExternalLink
                size={11}
                className={`shrink-0 mt-0.5 ${r.isPrimary ? '' : 'opacity-50'}`}
              />
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1.5">
                  <span
                    className={`text-[9px] uppercase shrink-0 ${
                      r.isPrimary ? 'text-white/80' : 'text-[var(--apple-label-tertiary)]'
                    }`}
                  >
                    {resourceKindLabel(r.kind)}
                    {r.isPrimary ? ' · fuente' : ''}
                  </span>
                  <span className="font-medium truncate">{r.label}</span>
                </span>
                <span
                  className={`truncate block font-mono text-[10px] ${
                    r.isPrimary ? 'text-white/70' : 'text-[var(--apple-label-tertiary)]'
                  }`}
                >
                  {r.url.replace(/^https?:\/\//, '')}
                </span>
              </span>
            </a>
          ))}
          {linked.length > 5 && (
            <Link
              href={`/nodes/${bookmark.id}`}
              className="block text-[10px] text-[var(--apple-blue)] hover:underline px-1"
            >
              +{linked.length - 5} más en la ficha
            </Link>
          )}
        </div>
      ) : (
        <div className="mt-3 text-[10px] text-[var(--apple-label-tertiary)] font-mono truncate" title={path}>
          {path}
        </div>
      )}

      <div className="mt-2 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1">
          <Link
            href={`/nodes/${bookmark.id}`}
            className="text-[10px] px-2.5 py-1 rounded-full text-[var(--apple-label-secondary)] hover:bg-[var(--apple-fill)] font-medium"
          >
            Abrir
          </Link>
          <Link
            href={`/paths?seed=${bookmark.id}`}
            className="text-[10px] px-2.5 py-1 rounded-full text-[var(--apple-purple)] hover:bg-[var(--apple-purple)]/10 font-medium"
          >
            Ruta
          </Link>
          <Link
            href={`/feed?focus=${bookmark.id}`}
            className="text-[10px] px-2.5 py-1 rounded-full text-[var(--apple-green)] hover:bg-[var(--apple-green)]/10 font-medium"
          >
            Estudiar
          </Link>
          <Link
            href={`/ask?q=${encodeURIComponent(`¿Qué tengo sobre: ${title}?`)}`}
            className="text-[10px] px-2.5 py-1 rounded-full text-[var(--apple-label-tertiary)] hover:bg-[var(--apple-fill)] font-medium"
          >
            Preguntar
          </Link>
        </div>
      </div>
      </div>
    </div>
  )
}
