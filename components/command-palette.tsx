'use client'

import { useState, useEffect, useRef, useCallback } from 'react'
import { useRouter } from 'next/navigation'
import {
  Search,
  X,
  ArrowRight,
  Loader2,
  MessageSquare,
  FileText,
  Brain,
} from 'lucide-react'
import type { BookmarkWithMedia } from '@/lib/types'
import { isVaultNote } from '@/lib/types'

export default function CommandPalette() {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<BookmarkWithMedia[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(false)
  /** selected: 0..results.length-1 = node, then action rows */
  const [selected, setSelected] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const router = useRouter()

  useEffect(() => {
    function handleKey(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault()
        setOpen((v) => !v)
      }
      if (e.key === 'Escape') setOpen(false)
    }
    window.addEventListener('keydown', handleKey)
    return () => window.removeEventListener('keydown', handleKey)
  }, [])

  useEffect(() => {
    if (open) {
      setTimeout(() => inputRef.current?.focus(), 50)
      setQuery('')
      setResults([])
      setSelected(0)
    }
  }, [open])

  const search = useCallback(async (q: string) => {
    if (!q.trim()) {
      setResults([])
      setTotal(0)
      return
    }
    setLoading(true)
    try {
      const res = await fetch(
        `/api/bookmarks?q=${encodeURIComponent(q)}&limit=8&sort=newest&source=vault`,
      )
      const data = (await res.json()) as {
        bookmarks: BookmarkWithMedia[]
        total: number
      }
      setResults(data.bookmarks ?? [])
      setTotal(data.total ?? 0)
      setSelected(0)
    } catch {
      setResults([])
    } finally {
      setLoading(false)
    }
  }, [])

  function handleInput(q: string) {
    setQuery(q)
    if (debounceRef.current) clearTimeout(debounceRef.current)
    debounceRef.current = setTimeout(() => void search(q), 200)
  }

  // rows: results[0..n-1], then "Preguntar", then "Ver todos"
  const totalRows = results.length + (query.trim() ? 2 : 0)

  function goNode(id: string) {
    router.push(`/nodes/${id}`)
    setOpen(false)
  }

  function goAsk(q: string) {
    router.push(`/ask?q=${encodeURIComponent(q)}`)
    setOpen(false)
  }

  function goExplore(q: string) {
    router.push(`/bookmarks?q=${encodeURIComponent(q)}`)
    setOpen(false)
  }

  function handleKeyDown(e: React.KeyboardEvent) {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setSelected((s) => Math.min(s + 1, Math.max(totalRows - 1, 0)))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setSelected((s) => Math.max(s - 1, 0))
    } else if (e.key === 'Enter') {
      e.preventDefault()
      if (results.length > 0 && selected < results.length) {
        goNode(results[selected].id)
      } else if (query.trim() && selected === results.length) {
        goAsk(query.trim())
      } else if (query.trim() && selected === results.length + 1) {
        goExplore(query.trim())
      } else if (query.trim() && results.length === 0) {
        goAsk(query.trim())
      }
    }
  }

  if (!open) return null

  return (
    <>
      <div
        className="fixed inset-0 z-50 bg-black/40 backdrop-blur-md"
        onClick={() => setOpen(false)}
      />

      <div className="fixed top-[14%] left-1/2 -translate-x-1/2 z-50 w-full max-w-2xl px-4">
        <div className="glass-strong rounded-[20px] overflow-hidden shadow-[0_24px_80px_rgba(0,0,0,0.45)]">
          <div className="flex items-center gap-3 px-4 py-3.5 border-b border-[var(--apple-separator)]">
            {loading ? (
              <Loader2 size={16} className="text-[var(--apple-label-tertiary)] animate-spin shrink-0" strokeWidth={1.75} />
            ) : (
              <Search size={16} className="text-[var(--apple-label-tertiary)] shrink-0" strokeWidth={1.75} />
            )}
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => handleInput(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="Buscar nodos del Second Brain…"
              className="flex-1 bg-transparent text-[var(--apple-label)] placeholder:text-[var(--apple-label-tertiary)] text-[15px] tracking-[-0.02em] focus:outline-none"
            />
            {query && (
              <button
                onClick={() => handleInput('')}
                className="text-[var(--apple-label-tertiary)] hover:text-[var(--apple-label-secondary)] transition-colors p-1 rounded-full hover:bg-[var(--apple-fill)]"
              >
                <X size={14} strokeWidth={1.75} />
              </button>
            )}
            <kbd className="apple-kbd hidden sm:inline-flex">esc</kbd>
          </div>

          {(results.length > 0 || query.trim()) && (
            <ul className="max-h-96 overflow-y-auto py-1.5">
              {results.map((b, i) => {
                const isSelected = i === selected
                const title = b.title || b.text.slice(0, 80)
                const vault = isVaultNote(b)
                return (
                  <li key={b.id}>
                    <button
                      className={`w-full flex items-center gap-3 px-4 py-2.5 text-left transition-colors ${
                        isSelected ? 'bg-[var(--apple-blue-soft)]' : 'hover:bg-[var(--apple-fill)]'
                      }`}
                      onClick={() => goNode(b.id)}
                      onMouseEnter={() => setSelected(i)}
                    >
                      <div className="w-9 h-9 rounded-[11px] glass-thin shrink-0 flex items-center justify-center">
                        <FileText size={14} className="text-[var(--apple-label-tertiary)]" strokeWidth={1.75} />
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-[13px] text-[var(--apple-label)] truncate leading-snug tracking-[-0.015em] font-medium">{title}</p>
                        <p className="text-[11px] text-[var(--apple-label-tertiary)] mt-0.5 truncate">
                          {b.sourceType}
                          {b.area ? ` · ${b.area}` : ''}
                          {vault ? ' · vault' : ''}
                        </p>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        {isSelected && (
                          <>
                            <span className="text-[10px] text-[var(--apple-label-tertiary)] hidden sm:inline">
                              Abrir ficha
                            </span>
                            <ArrowRight size={12} className="text-[var(--apple-blue)]" />
                          </>
                        )}
                      </div>
                    </button>
                  </li>
                )
              })}

              {query.trim() && (
                <>
                  <li>
                    <button
                      className={`w-full flex items-center gap-2 px-4 py-2.5 text-[13px] transition-colors tracking-[-0.01em] ${
                        selected === results.length
                          ? 'bg-[var(--apple-blue-soft)] text-[var(--apple-purple)]'
                          : 'text-[var(--apple-label-secondary)] hover:bg-[var(--apple-fill)]'
                      }`}
                      onClick={() => goAsk(query.trim())}
                      onMouseEnter={() => setSelected(results.length)}
                    >
                      <MessageSquare size={13} strokeWidth={1.75} />
                      Preguntar: &ldquo;{query.trim()}&rdquo;
                    </button>
                  </li>
                  <li>
                    <button
                      className={`w-full flex items-center gap-2 px-4 py-2.5 text-[13px] transition-colors tracking-[-0.01em] ${
                        selected === results.length + 1
                          ? 'bg-[var(--apple-blue-soft)] text-[var(--apple-blue)]'
                          : 'text-[var(--apple-label-secondary)] hover:bg-[var(--apple-fill)]'
                      }`}
                      onClick={() => goExplore(query.trim())}
                      onMouseEnter={() => setSelected(results.length + 1)}
                    >
                      <Search size={13} strokeWidth={1.75} />
                      Ver todos en Explorar
                      {total > results.length ? ` (${total})` : ''}
                    </button>
                  </li>
                  <li>
                    <button
                      className="w-full flex items-center gap-2 px-4 py-2 text-[12px] text-[var(--apple-label-tertiary)] hover:text-[var(--apple-green)] hover:bg-[var(--apple-fill)]"
                      onClick={() => {
                        router.push('/feed')
                        setOpen(false)
                      }}
                    >
                      <Brain size={12} strokeWidth={1.75} /> Ir al Feed de estudio
                    </button>
                  </li>
                </>
              )}
            </ul>
          )}

          {!query.trim() && (
            <div className="px-4 py-7 text-center text-[12px] text-[var(--apple-label-tertiary)] tracking-[-0.01em]">
              Escribe para buscar nodos · Enter abre la ficha · ⌘K para cerrar
            </div>
          )}
        </div>
      </div>
    </>
  )
}
