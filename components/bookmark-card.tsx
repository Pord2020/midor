'use client'

import React, { useRef, useEffect, useState } from 'react'
import Link from 'next/link'
import { ExternalLink, Download, Play, Pencil, X, Check, ImageOff, Bookmark, Globe, Star, FolderPlus, AlertTriangle, Github, Trash2 } from 'lucide-react'
import type { BookmarkWithMedia, Category } from '@/lib/types'
import { isVaultNote } from '@/lib/types'
import NoteCard from '@/components/note-card'

// ── URL helpers ────────────────────────────────────────────────────────────────

// Twitter always shortens links to t.co — strip these from display text
const TCO_REGEX = /https?:\/\/t\.co\/[^\s]+/g

/** Always strip t.co shortlinks — Twitter appends them to every tweet with a link or media */
function stripTcoUrls(text: string): string {
  return text.replace(TCO_REGEX, '').trim()
}

// ── Link preview ───────────────────────────────────────────────────────────────

interface LinkPreviewData {
  title: string
  description: string
  image: string
  siteName: string
  domain: string
  url: string
}

// Module-level cache: url → preview data (or null on error)
const previewCache = new Map<string, LinkPreviewData | null>()

function LinkPreview({ url, tweetUrl, tweetId, prominent = false }: { url: string; tweetUrl: string; tweetId?: string; prominent?: boolean }) {
  const [data, setData] = useState<LinkPreviewData | null | 'loading'>('loading')

  useEffect(() => {
    const cacheKey = tweetId ? `${url}:${tweetId}` : url
    if (previewCache.has(cacheKey)) {
      // Hydrate a warm cache after mount to avoid a server/client mismatch.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setData(previewCache.get(cacheKey) ?? null)
      return
    }
    let cancelled = false
    fetch(`/api/link-preview?url=${encodeURIComponent(url)}${tweetId ? `&tweetId=${tweetId}` : ''}`)
      .then((r) => r.json())
      .then((d: LinkPreviewData & { error?: string }) => {
        if (cancelled) return
        const result = d.error || !d.title ? null : d
        previewCache.set(cacheKey, result)
        setData(result)
      })
      .catch(() => {
        if (!cancelled) { previewCache.set(cacheKey, null); setData(null) }
      })
    return () => { cancelled = true }
  }, [url, tweetId])

  if (data === 'loading') {
    return (
      <div className="mt-2 rounded-xl border border-[var(--apple-separator)] bg-zinc-800/40 h-16 animate-pulse" />
    )
  }

  // Fallback: OG fetch failed or returned no title — show a minimal link chip
  if (!data) {
    return (
      <a
        href={tweetUrl}
        target="_blank"
        rel="noopener noreferrer"
        onClick={(e) => e.stopPropagation()}
        className={`${prominent ? 'mt-1' : 'mt-2'} inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[var(--apple-separator)] bg-zinc-800/40 hover:border-[var(--glass-border)] hover:bg-zinc-800/70 transition-all text-xs text-zinc-400 hover:text-zinc-200 max-w-full overflow-hidden`}
      >
        <Globe size={11} className="shrink-0 text-zinc-600" />
        <span className="truncate">{url.replace(/^https?:\/\//, '')}</span>
        <ExternalLink size={10} className="shrink-0 text-zinc-600 ml-auto" />
      </a>
    )
  }

  // X article pages return useless OG data — show a styled "View article" card instead
  const isGenericXArticle = (data.domain === 'x.com' || data.domain === 'twitter.com') && !data.image && !data.description

  const href = data.url || url

  // X article / generic X link with no useful OG data — show a clean "View on X" card
  if (isGenericXArticle) {
    return (
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        onClick={(e) => e.stopPropagation()}
        className={`${prominent ? 'mt-1' : 'mt-2'} flex items-center gap-3 overflow-hidden rounded-xl border border-[var(--apple-separator)] bg-zinc-800/40 hover:border-[var(--glass-border)] hover:bg-zinc-800/70 transition-all group/link px-4 py-3`}
      >
        <div className="w-10 h-10 rounded-lg bg-zinc-700/60 flex items-center justify-center shrink-0">
          <svg viewBox="0 0 24 24" className="w-5 h-5 text-zinc-400" fill="currentColor">
            <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
          </svg>
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-zinc-200 group-hover/link:text-[var(--apple-label)] transition-colors">
            {data.title?.includes('Article') ? 'Ver artículo en X' : data.title || 'Ver en X'}
          </p>
          <p className="text-xs text-zinc-500 truncate">{data.domain}{data.url ? new URL(data.url).pathname : ''}</p>
        </div>
        <ExternalLink size={14} className="text-zinc-600 group-hover/link:text-zinc-400 transition-colors shrink-0" />
      </a>
    )
  }

  // Prominent mode: vertical layout with large image — used for link-only bookmarks
  if (prominent) {
    return (
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        onClick={(e) => e.stopPropagation()}
        className="mt-1 flex flex-col overflow-hidden rounded-xl border border-[var(--apple-separator)] bg-zinc-800/40 hover:border-[var(--glass-border)] hover:bg-zinc-800/70 transition-all group/link"
      >
        {data.image && (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={data.image}
            alt=""
            className="w-full h-40 object-cover border-b border-zinc-800"
            loading="lazy"
            onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = 'none' }}
          />
        )}
        <div className="flex flex-col px-3 py-2.5 min-w-0 gap-1">
          <p className="text-sm font-semibold text-zinc-200 line-clamp-2 group-hover/link:text-[var(--apple-label)] transition-colors leading-snug">
            {data.title}
          </p>
          {data.description && (
            <p className="text-xs text-zinc-400 line-clamp-3 leading-relaxed">
              {data.description}
            </p>
          )}
          <div className="flex items-center gap-1 mt-0.5">
            <Globe size={10} className="text-zinc-600 shrink-0" />
            <span className="text-[10px] text-zinc-600 truncate">
              {data.siteName || data.domain}
            </span>
          </div>
        </div>
      </a>
    )
  }

  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      onClick={(e) => e.stopPropagation()}
      className="mt-2 flex overflow-hidden rounded-xl border border-[var(--apple-separator)] bg-zinc-800/40 hover:border-[var(--glass-border)] hover:bg-zinc-800/70 transition-all group/link"
    >
      {data.image && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={data.image}
          alt=""
          className="w-24 h-full object-cover shrink-0 border-r border-zinc-800"
          loading="lazy"
          onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = 'none' }}
        />
      )}
      <div className="flex flex-col justify-center px-3 py-2.5 min-w-0 gap-0.5">
        <p className="text-xs font-semibold text-zinc-200 line-clamp-1 group-hover/link:text-[var(--apple-label)] transition-colors">
          {data.title}
        </p>
        {data.description && (
          <p className="text-xs text-zinc-500 line-clamp-2 leading-snug">
            {data.description}
          </p>
        )}
        <div className="flex items-center gap-1 mt-1">
          <Globe size={10} className="text-zinc-600 shrink-0" />
          <span className="text-[10px] text-zinc-600 truncate">
            {data.siteName || data.domain}
          </span>
        </div>
      </div>
    </a>
  )
}

// Module-level cache so all cards share the same fetched list
let cachedCategories: Category[] | null = null
let cacheFetchPromise: Promise<Category[]> | null = null

async function fetchAllCategories(): Promise<Category[]> {
  if (cachedCategories !== null) return cachedCategories
  if (cacheFetchPromise !== null) return cacheFetchPromise

  cacheFetchPromise = fetch('/api/categories')
    .then((res) => {
      if (!res.ok) throw new Error(`Failed to fetch categories: ${res.status}`)
      return res.json()
    })
    .then((data: { categories: Category[] }) => {
      cachedCategories = data.categories
      cacheFetchPromise = null
      return data.categories
    })
    .catch((err) => {
      cacheFetchPromise = null
      throw err
    })

  return cacheFetchPromise
}

const COLOR_PALETTE = [
  '#6366f1', '#8b5cf6', '#ec4899', '#f59e0b',
  '#10b981', '#3b82f6', '#ef4444', '#14b8a6',
]

function stringToColor(str: string): string {
  let hash = 0
  for (let i = 0; i < str.length; i++) {
    hash = str.charCodeAt(i) + ((hash << 5) - hash)
  }
  return COLOR_PALETTE[Math.abs(hash) % COLOR_PALETTE.length]
}

function getInitials(name: string): string {
  const trimmed = name.trim()
  if (!trimmed) return 'U'
  const parts = trimmed.split(/\s+/)
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase()
}

function formatDate(dateStr: string | null): string {
  if (!dateStr) return ''
  return new Date(dateStr).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  })
}

// ── Author Avatar ──────────────────────────────────────────────────────────────

function AuthorAvatar({ name, handle, avatarUrl }: { name?: string | null; handle?: string | null; avatarUrl?: string | null }) {
  const [imgFailed, setImgFailed] = useState(false)
  const safeName = name || 'U'
  const safeHandle = handle || 'unknown'
  const bg = stringToColor(safeHandle)
  const initials = getInitials(safeName)

  // Prefer stored avatar URL, fall back to unavatar.io for any Twitter handle
  const cleanHandle = safeHandle.replace(/^@/, '')
  const src = avatarUrl ?? (cleanHandle && cleanHandle !== 'unknown' ? `https://unavatar.io/twitter/${cleanHandle}` : null)

  if (src && !imgFailed) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={src}
        alt={safeName}
        className="flex-shrink-0 w-8 h-8 rounded-full object-cover select-none"
        loading="lazy"
        onError={() => setImgFailed(true)}
      />
    )
  }

  return (
    <div
      className="flex-shrink-0 w-8 h-8 rounded-full flex items-center justify-center text-[var(--apple-label)] text-xs font-bold select-none"
      style={{ backgroundColor: bg }}
      aria-hidden="true"
    >
      {initials}
    </div>
  )
}

// ── Top media slot (no margins — rendered full-bleed at top of card) ────────

function proxyUrl(url: string): string {
  return `/api/media?url=${encodeURIComponent(url)}`
}

/** Returns true if the URL points to an actual video file (not a thumbnail JPEG) */
function isVideoUrl(url: string): boolean {
  return url.includes('video.twimg.com') || url.includes('.mp4')
}

interface TopMediaSlotProps {
  item: BookmarkWithMedia['mediaItems'][number]
  tweetUrl: string
}

/** Consistent overlay shown on top of a thumbnail — used for both video and X-link cases */
function MediaOverlay({ label, icon }: { label?: string; icon?: React.ReactNode }) {
  return (
    <div className="absolute inset-0 flex items-center justify-center bg-black/40 hover:bg-black/50 transition-colors">
      {icon ?? (
        <span className="px-3 py-1.5 rounded-full bg-black/40 backdrop-blur-md text-[var(--apple-label)] text-xs font-semibold backdrop-blur-sm">
          {label ?? 'Ver en X ↗'}
        </span>
      )}
    </div>
  )
}

/** Placeholder shown when no thumbnail is available — styled as a proper video preview */
function MediaPlaceholder({ onClick, label, isVideo }: { onClick?: (e: React.MouseEvent) => void; label: string; isVideo?: boolean }) {
  if (isVideo) {
    return (
      <div
        className="h-48 flex flex-col items-center justify-center gap-3 bg-gradient-to-br from-zinc-800 to-zinc-900 hover:from-zinc-750 hover:to-zinc-850 transition-colors cursor-pointer select-none"
        onClick={onClick}
      >
        <div className="w-14 h-14 rounded-full bg-white/10 hover:bg-white/20 transition-colors flex items-center justify-center border border-white/10">
          <Play size={22} className="text-[var(--apple-label)] fill-white ml-1" />
        </div>
        <span className="text-xs text-zinc-400 font-medium">{label}</span>
      </div>
    )
  }
  return (
    <div
      className="h-48 flex items-center justify-center bg-zinc-800/70 hover:bg-zinc-800 transition-colors cursor-pointer"
      onClick={onClick}
    >
      <span className="px-3 py-1.5 rounded-full bg-zinc-700 text-zinc-300 text-xs font-semibold">
        {label}
      </span>
    </div>
  )
}

function TopMediaSlot({ item, tweetUrl }: TopMediaSlotProps) {
  const [imgError, setImgError] = useState(false)

  // ── Photo: show inline ─────────────────────────────────────────────────────
  if (item.type === 'photo') {
    if (imgError) {
      return (
        <a href={tweetUrl} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()}>
          <div className="h-48 flex flex-col items-center justify-center gap-2 bg-zinc-800/50 hover:bg-zinc-800/70 transition-colors">
            <ImageOff size={18} className="text-zinc-600" />
            <span className="px-3 py-1.5 rounded-full bg-zinc-700 text-zinc-400 text-xs font-semibold">
              Ver en X ↗
            </span>
          </div>
        </a>
      )
    }
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={proxyUrl(item.url)}
        alt="Contenido multimedia"
        className="w-full h-48 object-cover"
        loading="lazy"
        onError={() => setImgError(true)}
      />
    )
  }

  // ── Video/GIF: always redirect to tweet — can't play locally ──────────────
  // Guard: thumbnailUrl that is itself a video URL is not usable as an <img>
  const rawThumb = item.thumbnailUrl ?? null
  const thumb = rawThumb && !isVideoUrl(rawThumb) ? rawThumb
    : (!isVideoUrl(item.url) ? item.url : null)

  return (
    <a href={tweetUrl} target="_blank" rel="noopener noreferrer" className="relative block" onClick={(e) => e.stopPropagation()}>
      {thumb && !imgError ? (
        <div className="relative">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={proxyUrl(thumb)}
            alt=""
            className="w-full h-48 object-cover"
            loading="lazy"
            onError={() => setImgError(true)}
          />
          <MediaOverlay />
        </div>
      ) : (
        <MediaPlaceholder label="Ver en X ↗" isVideo={item.type === 'video'} />
      )}
    </a>
  )
}

// ── Category chip ──────────────────────────────────────────────────────────────

function CategoryChip({
  category,
  onRemove,
}: {
  category: BookmarkWithMedia['categories'][number]
  onRemove?: (id: string) => void
}) {
  return (
    <span
      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium"
      style={{
        backgroundColor: `${category.color}18`,
        color: category.color,
        border: `1px solid ${category.color}30`,
      }}
    >
      <Bookmark
        size={9}
        className="flex-shrink-0"
        style={{ color: category.color, fill: category.color }}
      />
      {category.name}
      {onRemove && (
        <button
          onClick={(e) => {
            e.stopPropagation()
            onRemove(category.id)
          }}
          className="ml-0.5 opacity-50 hover:opacity-100 transition-opacity"
          aria-label={`Remove ${category.name}`}
        >
          <X size={10} />
        </button>
      )}
    </span>
  )
}

// ── Inline category editor ─────────────────────────────────────────────────────

interface CategoryEditorProps {
  bookmarkId: string
  currentCategoryIds: Set<string>
  onSave: (newIds: string[]) => void
  onClose: () => void
}

function CategoryEditor({ bookmarkId, currentCategoryIds, onSave, onClose }: CategoryEditorProps) {
  const [allCategories, setAllCategories] = useState<Category[]>([])
  const [selected, setSelected] = useState<Set<string>>(new Set(currentCategoryIds))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const editorRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let cancelled = false
    fetchAllCategories()
      .then((cats) => {
        if (!cancelled) { setAllCategories(cats); setLoading(false) }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Failed to load categories')
          setLoading(false)
        }
      })
    return () => { cancelled = true }
  }, [])

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (editorRef.current && !editorRef.current.contains(event.target as Node)) {
        onClose()
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [onClose])

  function toggleCategory(id: string) {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  async function handleSave() {
    setSaving(true)
    setError(null)
    const ids = Array.from(selected)
    try {
      const res = await fetch(`/api/bookmarks/${bookmarkId}/categories`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ categoryIds: ids }),
      })
      if (!res.ok) {
        const data = await res.json().catch(() => ({}))
        throw new Error((data as { error?: string }).error ?? `HTTP ${res.status}`)
      }
      onSave(ids)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div
      ref={editorRef}
      className="absolute left-0 right-0 top-full mt-2 z-50 bg-zinc-900 border border-zinc-700 rounded-xl p-3 shadow-2xl shadow-black/50"
      onClick={(e) => e.stopPropagation()}
    >
      <p className="text-xs font-semibold text-zinc-500 mb-2 uppercase tracking-wide">Editar categorías</p>

      {loading && <p className="text-xs text-zinc-600 py-2">Cargando…</p>}

      {!loading && allCategories.length === 0 && (
        <p className="text-xs text-zinc-600 py-2">No se encontraron categorías.</p>
      )}

      {!loading && allCategories.length > 0 && (
        <div className="flex flex-wrap gap-1.5 max-h-32 overflow-y-auto">
          {allCategories.map((cat) => {
            const isSelected = selected.has(cat.id)
            return (
              <button
                key={cat.id}
                onClick={() => toggleCategory(cat.id)}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium transition-all"
                style={
                  isSelected
                    ? { backgroundColor: `${cat.color}33`, color: cat.color, border: `1px solid ${cat.color}88` }
                    : { backgroundColor: 'transparent', color: '#71717a', border: '1px solid #3f3f46' }
                }
              >
                {isSelected
                  ? <Check size={10} className="flex-shrink-0" />
                  : <span className="w-1.5 h-1.5 rounded-full flex-shrink-0 opacity-40" style={{ backgroundColor: cat.color }} />
                }
                {cat.name}
              </button>
            )
          })}
        </div>
      )}

      {error && <p className="text-xs text-red-400 mt-2">{error}</p>}

      <div className="flex items-center justify-end gap-2 mt-3 pt-2 border-t border-zinc-800">
        <button onClick={onClose} className="px-2.5 py-1 text-xs rounded-lg text-zinc-500 hover:text-zinc-200 hover:bg-zinc-800 transition-colors">
          Cancelar
        </button>
        <button
          onClick={handleSave}
          disabled={saving}
          className="px-3 py-1 text-xs rounded-lg bg-[var(--apple-blue)] hover:brightness-110 disabled:opacity-50 disabled:cursor-not-allowed text-[var(--apple-label)] font-medium transition-colors"
        >
          {saving ? 'Guardando…' : 'Guardar'}
        </button>
      </div>
    </div>
  )
}

// ── Stale detection ────────────────────────────────────────────────────────────

const STALE_DAYS = 180

function isStale(tweetCreatedAt: string | null, entities: string | null): boolean {
  if (!tweetCreatedAt) return false
  const ageDays = (Date.now() - new Date(tweetCreatedAt).getTime()) / (1000 * 60 * 60 * 24)
  if (ageDays < STALE_DAYS) return false
  if (!entities) return false
  try {
    const ent = JSON.parse(entities) as { tools?: string[] }
    return (ent.tools?.length ?? 0) > 0
  } catch {
    return false
  }
}

// ── Repo meta chip ────────────────────────────────────────────────────────────

interface RepoMetaData {
  fullName: string; stars: number; description: string | null
  language: string | null; isArchived: boolean; lastPush: string
}

function RepoMetaChip({ repoMeta }: { repoMeta: string }) {
  let r: RepoMetaData
  try {
    r = JSON.parse(repoMeta) as RepoMetaData
  } catch {
    return null
  }
  const stars = r.stars >= 1000 ? `${(r.stars / 1000).toFixed(1)}k` : String(r.stars)
  return (
    <a
      href={`https://github.com/${r.fullName}`}
      target="_blank"
      rel="noopener noreferrer"
      onClick={(e) => e.stopPropagation()}
      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-zinc-800/80 border border-zinc-700/60 text-xs text-zinc-300 hover:border-zinc-500 hover:text-[var(--apple-label)] transition-all mt-2 max-w-full overflow-hidden"
    >
      <Github size={11} className="shrink-0 text-zinc-500" />
      <span className="truncate font-mono text-[11px]">{r.fullName}</span>
      <span className="flex items-center gap-0.5 shrink-0 text-amber-400/80">
        <Star size={9} className="fill-current" />
        {stars}
      </span>
      {r.isArchived && (
        <span className="text-[9px] px-1 py-0.5 rounded bg-amber-500/15 text-amber-400 border border-amber-500/20 shrink-0">archived</span>
      )}
      {r.language && (
        <span className="text-[10px] text-zinc-600 shrink-0">{r.language}</span>
      )}
    </a>
  )
}

// ── Collection pin button ─────────────────────────────────────────────────────

interface CollectionItem { id: string; name: string; emoji: string; color: string }

function CollectionPin({ bookmarkId }: { bookmarkId: string }) {
  const [open, setOpen] = useState(false)
  const [collections, setCollections] = useState<CollectionItem[]>([])
  const [pinned, setPinned] = useState<Set<string>>(new Set())
  const [loading, setLoading] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    // This loading transition is triggered by the user's click.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLoading(true)
    Promise.all([
      fetch('/api/collections').then((r) => r.json()) as Promise<{ collections: CollectionItem[] }>,
    ]).then(([colData]) => {
      setCollections(colData.collections ?? [])
      setLoading(false)
    }).catch(() => setLoading(false))
  }, [open])

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    if (open) document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [open])

  async function toggle(collectionId: string) {
    if (pinned.has(collectionId)) {
      await fetch(`/api/collections/${collectionId}/bookmarks?bookmarkId=${bookmarkId}`, { method: 'DELETE' })
      setPinned((p) => { const n = new Set(p); n.delete(collectionId); return n })
    } else {
      await fetch(`/api/collections/${collectionId}/bookmarks`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ bookmarkId }),
      })
      setPinned((p) => new Set([...p, collectionId]))
    }
  }

  return (
    <div ref={ref} className="relative">
      <button
        onClick={(e) => { e.stopPropagation(); setOpen((v) => !v) }}
        className="p-1.5 rounded-lg text-zinc-600 hover:text-zinc-200 hover:bg-zinc-800 transition-colors"
        title="Agregar a colección"
      >
        <FolderPlus size={13} />
      </button>
      {open && (
        <div className="absolute right-0 top-full mt-1.5 z-50 w-52 bg-zinc-900 border border-zinc-700 rounded-xl shadow-2xl shadow-black/50 p-2" onClick={(e) => e.stopPropagation()}>
          <p className="text-[10px] text-zinc-500 uppercase tracking-wide font-semibold px-2 py-1 mb-1">Agregar a colección</p>
          {loading && <p className="text-xs text-zinc-600 px-2 py-2">Cargando…</p>}
          {!loading && collections.length === 0 && (
            <div className="px-2 py-2">
              <p className="text-xs text-zinc-600">Sin colecciones aún.</p>
              <Link href="/collections" className="text-xs text-indigo-400 hover:underline" onClick={(e) => e.stopPropagation()}>Crear una →</Link>
            </div>
          )}
          {collections.map((col) => (
            <button
              key={col.id}
              onClick={() => void toggle(col.id)}
              className="w-full flex items-center gap-2.5 px-2 py-1.5 rounded-lg text-xs hover:bg-zinc-800 transition-colors text-left"
            >
              <span className="text-sm">{col.emoji}</span>
              <span className={`flex-1 truncate ${pinned.has(col.id) ? 'text-indigo-300' : 'text-zinc-300'}`}>{col.name}</span>
              {pinned.has(col.id) && <Check size={11} className="text-indigo-400 shrink-0" />}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

// ── Main card ──────────────────────────────────────────────────────────────────

interface BookmarkCardProps {
  bookmark: BookmarkWithMedia & { repoMeta?: string | null }
}

export default function BookmarkCard({
  bookmark,
  onDeleted,
}: BookmarkCardProps & { onDeleted?: (id: string) => void }) {
  if (isVaultNote(bookmark)) {
    return <NoteCard bookmark={bookmark} onDeleted={onDeleted} />
  }
  return <LegacyBookmarkCard bookmark={bookmark} onDeleted={onDeleted} />
}

function LegacyBookmarkCard({
  bookmark,
  onDeleted,
}: BookmarkCardProps & { onDeleted?: (id: string) => void }) {
  const [categories, setCategories] = useState(bookmark.categories)
  const [expanded, setExpanded] = useState(false)
  const [editingCategories, setEditingCategories] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [gone, setGone] = useState(false)
  const stale = isStale(bookmark.tweetCreatedAt ?? null, (bookmark as BookmarkWithMedia & { entities?: string | null }).entities ?? null)

  async function handleDelete() {
    setDeleting(true)
    try {
      const res = await fetch(`/api/bookmarks/${bookmark.id}?deleteFile=1`, { method: 'DELETE' })
      if (!res.ok) {
        const data = await res.json().catch(() => ({}))
        throw new Error((data as { error?: string }).error || `HTTP ${res.status}`)
      }
      setGone(true)
      onDeleted?.(bookmark.id)
    } catch {
      setConfirmDelete(false)
    } finally {
      setDeleting(false)
    }
  }

  if (gone) return null

  let externalUrl: string
  let sourceLabel: string
  let displayTitle: string | null = null

  if (bookmark.sourceType === 'youtube') {
    externalUrl = `https://www.youtube.com/watch?v=${bookmark.sourceId}`
    sourceLabel = 'Abrir en YouTube'
    displayTitle = bookmark.title ?? null
  } else if (bookmark.sourceType === 'webpage') {
    externalUrl = bookmark.content ?? ''
    sourceLabel = 'Abrir página'
    displayTitle = bookmark.title ?? null
  } else {
    // Twitter/X
    externalUrl = (bookmark.authorHandle && bookmark.authorHandle !== 'unknown')
      ? `https://twitter.com/${bookmark.authorHandle}/status/${bookmark.sourceId}`
      : `https://twitter.com/i/web/status/${bookmark.sourceId}`
    sourceLabel = 'Abrir en X'
  }

  const firstMedia = bookmark.mediaItems[0] ?? null
  const hasMedia = bookmark.mediaItems.length > 0
  const dateStr = formatDate(bookmark.tweetCreatedAt ?? bookmark.importedAt ?? null)
  const isKnownAuthor = bookmark.authorHandle !== 'unknown'

  // Always strip t.co shortlinks from display text — Twitter appends them to every tweet
  const tcoUrls = bookmark.text.match(TCO_REGEX) ?? []
  const cleanText = stripTcoUrls(bookmark.text)
  // Show link preview only when there's no real media attached and it's a Twitter bookmark
  const previewUrl = bookmark.sourceType === 'twitter' && !hasMedia && tcoUrls.length > 0 ? tcoUrls[tcoUrls.length - 1] : null

  const TEXT_LIMIT = 280
  const isLong = cleanText.length > TEXT_LIMIT
  const displayText = expanded || !isLong ? cleanText : cleanText.slice(0, TEXT_LIMIT)

  const currentCategoryIds = new Set(categories.map((c) => c.id))

  function handleRemoveCategory(categoryId: string) {
    const newIds = categories.filter((c) => c.id !== categoryId).map((c) => c.id)
    setCategories((prev) => prev.filter((c) => c.id !== categoryId))
    fetch(`/api/bookmarks/${bookmark.id}/categories`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ categoryIds: newIds }),
    }).catch(() => { setCategories(bookmark.categories) })
  }

  function handleSaveCategories(newIds: string[]) {
    const allCats = cachedCategories ?? []
    const newCategories = newIds
      .map((id) => {
        const found = allCats.find((c) => c.id === id)
        if (!found) return null
        return { id: found.id, name: found.name, slug: found.slug, color: found.color, confidence: 1.0 }
      })
      .filter((c): c is NonNullable<typeof c> => c !== null)
    setCategories(newCategories)
    setEditingCategories(false)
  }

  function handleDownload() {
    if (!firstMedia) return
    const a = document.createElement('a')
    a.href = `/api/media?url=${encodeURIComponent(firstMedia.url)}&download=1`
    a.download = ''
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
  }

  // Only show download if media is a photo or a real video (not a thumbnail JPEG stored as video)
  const isDownloadable = firstMedia !== null &&
    (firstMedia.type === 'photo' || isVideoUrl(firstMedia.url))

  return (
    <div className="group relative glass-card hover:border-[var(--glass-border)] hover:shadow-xl hover:shadow-black/30 transition-all duration-200 overflow-hidden flex flex-col flex-1">

      {/* Top media — full bleed, no padding */}
      {firstMedia && (
        <div className="border-b border-zinc-800/60 flex-shrink-0">
          <TopMediaSlot item={firstMedia} tweetUrl={externalUrl} />
        </div>
      )}

      {/* Card body */}
      <div className="p-4 flex flex-col flex-1">

        {/* Author row + hover actions */}
        <div className="flex items-start justify-between gap-2 mb-3">
          <div className="flex items-center gap-2.5 min-w-0">
            {isKnownAuthor && (
              <AuthorAvatar name={bookmark.authorName} handle={bookmark.authorHandle} />
            )}
            <div className="min-w-0">
              {displayTitle && (
                <p className="text-sm font-semibold text-zinc-100 truncate leading-tight">
                  {displayTitle}
                </p>
              )}
              {isKnownAuthor && !displayTitle && (
                <p className="text-sm font-semibold text-zinc-100 truncate leading-tight">
                  {bookmark.authorName}
                </p>
              )}
              <p className="text-xs text-zinc-500 truncate">
                {isKnownAuthor ? `@${bookmark.authorHandle}` : dateStr}
              </p>
            </div>
          </div>

          {/* Actions — visible on hover */}
          <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity flex-shrink-0 mt-0.5">
            <CollectionPin bookmarkId={bookmark.id} />
            {isDownloadable && (
              <button
                onClick={handleDownload}
                className="p-1.5 rounded-lg text-zinc-600 hover:text-zinc-200 hover:bg-zinc-800 transition-colors"
                title="Descargar contenido"
              >
                <Download size={13} />
              </button>
            )}
            <a
              href={externalUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="p-1.5 rounded-lg text-zinc-600 hover:text-zinc-200 hover:bg-zinc-800 transition-colors"
              title={sourceLabel}
            >
              <ExternalLink size={13} />
            </a>
            {!confirmDelete ? (
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                className="p-1.5 rounded-lg text-zinc-600 hover:text-[#ff453a] hover:bg-[#ff453a]/15 transition-colors"
                title="Eliminar"
              >
                <Trash2 size={13} />
              </button>
            ) : (
              <div className="flex items-center gap-0.5">
                <button
                  type="button"
                  disabled={deleting}
                  onClick={() => setConfirmDelete(false)}
                  className="px-1.5 py-1 text-[10px] rounded-md text-zinc-400 hover:bg-zinc-800"
                >
                  No
                </button>
                <button
                  type="button"
                  disabled={deleting}
                  onClick={() => void handleDelete()}
                  className="px-1.5 py-1 text-[10px] rounded-md text-[#ff453a] bg-[#ff453a]/15 font-semibold hover:bg-[#ff453a]/25 disabled:opacity-50"
                >
                  {deleting ? '…' : 'Borrar'}
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Main content text */}
        <div className={`flex-1 ${previewUrl && !displayText ? '' : 'min-h-[4.5rem]'}`}>
          {displayText.length > 0 && (
            <p className="text-sm text-zinc-200 leading-relaxed">
              {displayText}
              {isLong && !expanded && (
                <span>
                  {'… '}
                  <button
                    onClick={() => setExpanded(true)}
                    className="text-indigo-400 hover:text-indigo-300 transition-colors"
                  >
                    más
                  </button>
                </span>
              )}
              {isLong && expanded && (
                <span>
                  {' '}
                  <button
                    onClick={() => setExpanded(false)}
                    className="text-zinc-500 hover:text-zinc-400 transition-colors text-xs"
                  >
                    menos
                  </button>
                </span>
              )}
            </p>
          )}
          {!displayText && !firstMedia && !previewUrl && (
            <p className="text-xs text-zinc-700 italic">Sin contenido de texto</p>
          )}
          {previewUrl && (
            <LinkPreview url={previewUrl} tweetUrl={externalUrl} tweetId={bookmark.sourceId} prominent={!displayText} />
          )}
          {/* GitHub repo chip */}
          {bookmark.repoMeta && <RepoMetaChip repoMeta={bookmark.repoMeta} />}
          {/* Stale warning */}
          {stale && (
            <div className="flex items-center gap-1.5 mt-2 px-2 py-1 rounded-lg bg-amber-500/8 border border-amber-500/15 w-fit">
              <AlertTriangle size={10} className="text-amber-500/70 shrink-0" />
              <span className="text-[10px] text-amber-500/70">Puede estar desactualizado</span>
            </div>
          )}
        </div>

        {/* Footer: categories + meta — fixed two-row structure keeps all cards aligned */}
        <div className="relative mt-auto pt-3 border-t border-[var(--apple-separator)]">
          {/* Row 1: chips + date — consistent height across all cards */}
          <div className="flex items-center gap-1.5 flex-wrap min-h-[1.5rem]">
            {categories.map((cat) => (
              <CategoryChip key={cat.id} category={cat} onRemove={handleRemoveCategory} />
            ))}
            {categories.length === 0 && (
              <span className="text-xs text-zinc-700 italic">Sin categoría</span>
            )}
            {(isKnownAuthor || displayTitle) && dateStr && (
              <span className="ml-auto text-xs text-zinc-600 flex-shrink-0">
                {dateStr}
              </span>
            )}
          </div>

          {/* Row 2: edit button — always in DOM to reserve space; invisible until hover */}
          <div className="mt-1.5 opacity-0 group-hover:opacity-100 transition-opacity">
            <button
              onClick={() => setEditingCategories((v) => !v)}
              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-xs text-zinc-700 hover:text-zinc-300 hover:bg-zinc-800 border border-transparent hover:border-[var(--glass-border)] transition-all"
              title="Editar categorías"
            >
              <Pencil size={10} />
              editar
            </button>
          </div>

          {editingCategories && (
            <CategoryEditor
              bookmarkId={bookmark.id}
              currentCategoryIds={currentCategoryIds}
              onSave={handleSaveCategories}
              onClose={() => setEditingCategories(false)}
            />
          )}
        </div>

      </div>
    </div>
  )
}
