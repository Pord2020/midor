'use client'

import { useMemo, useRef, useState } from 'react'
import {
  CheckCircle,
  FileUp,
  Github,
  Link2,
  Linkedin,
  Loader2,
  RefreshCw,
  XCircle,
  Youtube,
} from 'lucide-react'
import VaultSyncPanel from '@/components/vault-sync-panel'
import XImportPanel from '@/components/x-import-panel'

const DOC_ACCEPT =
  '.pdf,.docx,.pptx,.xlsx,.txt,.md,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.openxmlformats-officedocument.presentationml.presentation,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/plain,text/markdown'

type Kind = 'web' | 'youtube' | 'youtube-channel' | 'x' | 'linkedin' | 'github'

const FIELDS: Array<{
  kind: Kind
  label: string
  placeholder: string
  hint: string
  icon: React.ComponentType<{ size?: number; className?: string }>
}> = [
  {
    kind: 'web',
    label: 'Web / repositorio',
    placeholder: 'https://github.com/…\nhttps://…',
    hint: 'Una URL por línea · sin límite',
    icon: Github,
  },
  {
    kind: 'youtube',
    label: 'YouTube (vídeo)',
    placeholder: 'https://www.youtube.com/watch?v=…\nhttps://youtu.be/…',
    hint: 'Una URL por línea · sin límite → raw/youtube',
    icon: Youtube,
  },
  {
    kind: 'youtube-channel',
    label: 'Canal de YouTube',
    placeholder: 'https://www.youtube.com/@canal\nhttps://www.youtube.com/@otro',
    hint: 'Una URL por línea · se encola para ingestión del canal',
    icon: Youtube,
  },
  {
    kind: 'x',
    label: 'Post de X (Twitter)',
    placeholder: 'https://x.com/usuario/status/…\nhttps://x.com/otro/status/…',
    hint: 'Una URL por línea · sin límite → raw/x',
    icon: Link2,
  },
  {
    kind: 'linkedin',
    label: 'Post de LinkedIn',
    placeholder: 'https://www.linkedin.com/posts/…\nhttps://www.linkedin.com/posts/…',
    hint: 'Una URL por línea · se guarda en raw/web como pendiente',
    icon: Linkedin,
  },
]

/** Split textarea: one URL per line, unlimited, skip blanks. Keep order, drop exact dupes. */
function parseUrlLines(text: string): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line) continue
    // allow "url note" only if first token looks like URL
    const url = line.split(/\s+/)[0] ?? line
    if (!url) continue
    if (seen.has(url)) continue
    seen.add(url)
    out.push(url)
  }
  return out
}

type ResultRow = { kind: Kind; ok: boolean; msg: string; url?: string }

export default function CapturePage() {
  const [urls, setUrls] = useState<Record<Kind, string>>({
    web: '',
    youtube: '',
    'youtube-channel': '',
    x: '',
    linkedin: '',
    github: '',
  })
  const [busy, setBusy] = useState<Kind | null>(null)
  const [progress, setProgress] = useState<{ kind: Kind; done: number; total: number } | null>(
    null,
  )
  const [results, setResults] = useState<ResultRow[]>([])
  const [fileBusy, setFileBusy] = useState(false)
  const [fileProgress, setFileProgress] = useState<{
    done: number
    total: number
    current: string
  } | null>(null)
  const [fileFlash, setFileFlash] = useState<{
    ok: boolean
    msg: string
  } | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const filePanelRef = useRef<HTMLDivElement>(null)

  async function uploadFiles(files: FileList | File[]) {
    const list = Array.from(files)
    if (list.length === 0) return
    setFileBusy(true)
    setFileFlash(null)
    setFileProgress({ done: 0, total: list.length, current: list[0]?.name ?? '' })
    // Keep feedback next to the drop zone (not buried at the bottom)
    filePanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })

    let okCount = 0
    let failCount = 0

    for (let i = 0; i < list.length; i++) {
      const file = list[i]!
      setFileProgress({ done: i, total: list.length, current: file.name })
      try {
        const fd = new FormData()
        fd.append('file', file)
        const res = await fetch('/api/ingest/file', { method: 'POST', body: fd })
        const data = (await res.json().catch(() => ({}))) as {
          error?: string
          path?: string
          kind?: string
          chars?: number
          converter?: string
        }
        if (!res.ok) {
          failCount++
          const msg = `${file.name} — ${data.error ?? 'Error al procesar'}`
          setResults((prev) => [{ kind: 'web', ok: false, msg }, ...prev])
          setFileFlash({ ok: false, msg })
        } else {
          okCount++
          const msg = `✓ ${file.name} listo (${data.kind}${data.converter ? ` · ${data.converter}` : ''}) · ${data.chars ?? 0} chars → vault. Re-sync para indexar.`
          setResults((prev) => [{ kind: 'web', ok: true, msg }, ...prev])
          setFileFlash({ ok: true, msg })
        }
      } catch (e) {
        failCount++
        const msg = `${file.name} — ${e instanceof Error ? e.message : 'Error de red'}`
        setResults((prev) => [{ kind: 'web', ok: false, msg }, ...prev])
        setFileFlash({ ok: false, msg })
      }
      setFileProgress({ done: i + 1, total: list.length, current: file.name })
    }

    setFileBusy(false)
    setFileProgress(null)
    if (list.length > 1) {
      setFileFlash({
        ok: failCount === 0,
        msg:
          failCount === 0
            ? `✓ ${okCount} archivo(s) cargados. Tocá Sincronizar vault.`
            : `${okCount} ok · ${failCount} con error — mirá el detalle abajo del área de carga.`,
      })
    }
    if (fileRef.current) fileRef.current.value = ''
  }

  const lineCounts = useMemo(() => {
    const counts = {} as Record<Kind, number>
    for (const k of Object.keys(urls) as Kind[]) {
      counts[k] = parseUrlLines(urls[k]).length
    }
    return counts
  }, [urls])

  async function captureOne(
    url: string,
    kind: Kind,
  ): Promise<{ ok: boolean; msg: string }> {
    const apiKind = kind === 'github' ? 'web' : kind
    let attempt = 0
    while (attempt < 5) {
      attempt++
      try {
        const res = await fetch('/api/ingest/url', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url, kind: apiKind }),
        })
        const data = (await res.json().catch(() => ({}))) as {
          error?: string
          path?: string
          message?: string
          needsSync?: boolean
        }

        if (res.status === 429) {
          const retryAfter = Number(res.headers.get('Retry-After') || '3')
          await new Promise((r) => setTimeout(r, Math.max(1, retryAfter) * 1000))
          continue
        }

        if (!res.ok) {
          return { ok: false, msg: `${url} — ${data.error ?? 'Error'}` }
        }
        return {
          ok: true,
          msg: `${url} → ${data.path} — ${data.message}${data.needsSync ? ' · re-sync' : ''}`,
        }
      } catch (e) {
        if (attempt < 5) {
          await new Promise((r) => setTimeout(r, 1000 * attempt))
          continue
        }
        return {
          ok: false,
          msg: `${url} — ${e instanceof Error ? e.message : 'Error de red'}`,
        }
      }
    }
    return { ok: false, msg: `${url} — Demasiados reintentos` }
  }

  async function submit(kind: Kind) {
    const list = parseUrlLines(urls[kind])
    if (list.length === 0) return

    setBusy(kind)
    setProgress({ kind, done: 0, total: list.length })

    const batchResults: ResultRow[] = []
    let okCount = 0

    for (let i = 0; i < list.length; i++) {
      const url = list[i]!
      const result = await captureOne(url, kind)
      if (result.ok) okCount++
      batchResults.push({ kind, ok: result.ok, msg: result.msg, url })
      setProgress({ kind, done: i + 1, total: list.length })
      // stream activity as we go (newest first), no cap
      setResults((prev) => [{ kind, ok: result.ok, msg: result.msg, url }, ...prev])
    }

    // clear only if all succeeded; otherwise leave failed lines for retry
    if (okCount === list.length) {
      setUrls((u) => ({ ...u, [kind]: '' }))
    } else {
      const failed = new Set(
        batchResults.filter((r) => !r.ok).map((r) => r.url).filter(Boolean) as string[],
      )
      const remaining = list.filter((u) => failed.has(u)).join('\n')
      setUrls((u) => ({ ...u, [kind]: remaining }))
    }

    setProgress(null)
    setBusy(null)
  }

  return (
    <div className="midor-page max-w-2xl space-y-8">
      <header className="midor-page-hero">
        <p className="midor-section-label" style={{ color: 'var(--apple-blue)' }}>
          <RefreshCw size={14} strokeWidth={1.75} aria-hidden />
          Capturar
        </p>
        <h1 className="midor-title">Capturar al Second Brain</h1>
        <p className="midor-subtitle">
          Sincroniza el vault y pega URLs — <strong className="text-[var(--apple-label)] font-medium">una por línea</strong>,
          sin límite. Cada una se escribe en <code className="text-[var(--apple-label-secondary)]">raw/</code> como
          fuente por procesar; luego re-sync para indexarla.
        </p>
      </header>

      <VaultSyncPanel />
      <div className="mt-4">
        <XImportPanel />
      </div>

      {/* Documentos locales */}
      <div ref={filePanelRef} className="glass-card apple-lift-sm p-5">
        <div className="relative z-10">
          <div className="flex items-center gap-2 mb-2">
            <FileUp size={14} className="text-[var(--apple-label-secondary)]" />
            <span className="text-[13px] font-medium text-[var(--apple-label)] tracking-[-0.01em]">
              Documentos (PDF, DOCX, PPTX, XLSX, TXT)
            </span>
          </div>
          <p className="text-[11px] text-[var(--apple-label-tertiary)] mb-3">
            Se convierten a <strong className="text-[var(--apple-label-secondary)]">Markdown</strong> y
            se guardan en <code>raw/documents/</code> del vault. Luego re-sync para categorizar.
          </p>
          <div
            className={`rounded-[14px] border border-dashed px-4 py-8 text-center cursor-pointer transition-colors ${
              fileBusy
                ? 'border-[var(--apple-blue)]/60 bg-[var(--apple-blue)]/8 cursor-wait'
                : 'border-[var(--apple-separator)] bg-[var(--apple-fill)]/40 hover:border-[var(--apple-blue)]/50'
            }`}
            onDragOver={(e) => {
              e.preventDefault()
              e.stopPropagation()
            }}
            onDrop={(e) => {
              e.preventDefault()
              e.stopPropagation()
              if (!fileBusy && e.dataTransfer.files?.length) void uploadFiles(e.dataTransfer.files)
            }}
            onClick={() => {
              if (!fileBusy) fileRef.current?.click()
            }}
          >
            <input
              ref={fileRef}
              type="file"
              accept={DOC_ACCEPT}
              multiple
              className="hidden"
              disabled={fileBusy}
              onChange={(e) => {
                if (e.target.files?.length) void uploadFiles(e.target.files)
              }}
            />
            {fileBusy && fileProgress ? (
              <div className="space-y-3 max-w-sm mx-auto" onClick={(e) => e.stopPropagation()}>
                <span className="inline-flex items-center justify-center gap-2 text-[13px] text-[var(--apple-label)] font-medium">
                  <Loader2 size={16} className="animate-spin text-[var(--apple-blue)]" />
                  Subiendo {fileProgress.done + (fileProgress.done < fileProgress.total ? 1 : 0)}/
                  {fileProgress.total}
                </span>
                <p className="text-[12px] text-[var(--apple-label-secondary)] truncate px-2">
                  {fileProgress.current}
                </p>
                <div className="h-2 rounded-full bg-[var(--apple-fill)] overflow-hidden">
                  <div
                    className="h-full bg-[var(--apple-blue)] transition-all duration-300"
                    style={{
                      width: `${Math.min(
                        100,
                        Math.round((fileProgress.done / Math.max(1, fileProgress.total)) * 100),
                      )}%`,
                    }}
                  />
                </div>
                <p className="text-[11px] text-[var(--apple-label-tertiary)]">
                  {Math.round((fileProgress.done / Math.max(1, fileProgress.total)) * 100)}% · no
                  cierres la ventana
                </p>
              </div>
            ) : (
              <span className="text-[13px] text-[var(--apple-label-secondary)]">
                Arrastrá archivos aquí o <span className="text-[var(--apple-blue)]">elegí</span>
              </span>
            )}
          </div>

          {/* Feedback inmediato junto al drop zone (no abajo de toda la página) */}
          {fileFlash && (
            <div
              className={`mt-3 flex items-start gap-2 rounded-[12px] px-3 py-2.5 text-[12px] leading-snug ${
                fileFlash.ok
                  ? 'bg-emerald-500/12 text-emerald-300 border border-emerald-500/25'
                  : 'bg-[#ff453a]/12 text-[#ff8a80] border border-[#ff453a]/25'
              }`}
              role="status"
            >
              {fileFlash.ok ? (
                <CheckCircle size={15} className="shrink-0 mt-0.5" />
              ) : (
                <XCircle size={15} className="shrink-0 mt-0.5" />
              )}
              <span className="min-w-0 break-words">{fileFlash.msg}</span>
            </div>
          )}
        </div>
      </div>

      <div className="space-y-3.5">
        <h2 className="midor-section-label">Ingestar por URL</h2>
        {FIELDS.map(({ kind, label, placeholder, hint, icon: Icon }) => {
          const count = lineCounts[kind]
          const isBusy = busy === kind
          const prog = progress?.kind === kind ? progress : null
          return (
            <div
              key={kind}
              className="glass-card apple-lift-sm p-5"
            >
              <div className="relative z-10">
              <div className="flex items-center gap-2 mb-2">
                <Icon size={14} className="text-[var(--apple-label-secondary)]" />
                <span className="text-[13px] font-medium text-[var(--apple-label)] tracking-[-0.01em]">{label}</span>
                {count > 0 && (
                  <span className="ml-auto text-[11px] text-[var(--apple-label-tertiary)] tabular-nums">
                    {count} URL{count === 1 ? '' : 's'}
                  </span>
                )}
              </div>
              <p className="text-[11px] text-[var(--apple-label-tertiary)] mb-2">{hint}</p>
              <div className="flex flex-col sm:flex-row gap-2">
                <textarea
                  value={urls[kind]}
                  onChange={(e) => setUrls((u) => ({ ...u, [kind]: e.target.value }))}
                  placeholder={placeholder}
                  rows={Math.min(12, Math.max(3, (urls[kind].match(/\n/g)?.length ?? 0) + 2))}
                  disabled={!!busy}
                  className="flex-1 px-3 py-2.5 rounded-[12px] glass-thin text-[13px] text-[var(--apple-label)] placeholder:text-[var(--apple-label-tertiary)] focus:outline-none focus:ring-2 focus:ring-[var(--apple-blue)]/40 font-mono resize-y min-h-[5rem] disabled:opacity-60"
                />
                <button
                  onClick={() => void submit(kind)}
                  disabled={!!busy || count === 0}
                  className="apple-btn apple-btn-primary disabled:opacity-40 shrink-0 self-start sm:self-stretch sm:min-w-[7.5rem]"
                >
                  {isBusy ? (
                    <>
                      <Loader2 size={15} className="animate-spin" />
                      {prog ? `${prog.done}/${prog.total}` : '…'}
                    </>
                  ) : count > 1 ? (
                    `Capturar ${count}`
                  ) : (
                    'Capturar'
                  )}
                </button>
              </div>
              {prog && (
                <div className="mt-2">
                  <div className="h-1 rounded-full bg-[var(--apple-fill)] overflow-hidden">
                    <div
                      className="h-full bg-[var(--apple-blue)] transition-all duration-200"
                      style={{ width: `${(prog.done / prog.total) * 100}%` }}
                    />
                  </div>
                  <p className="text-[11px] text-[var(--apple-label-tertiary)] mt-1">
                    Capturando {prog.done} de {prog.total}…
                  </p>
                </div>
              )}
              </div>
            </div>
          )
        })}
      </div>

      {results.length > 0 && (
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <h3 className="midor-section-label">
              Actividad ({results.length})
            </h3>
            <button
              type="button"
              onClick={() => setResults([])}
              className="text-[11px] text-[var(--apple-label-tertiary)] hover:text-[var(--apple-label-secondary)]"
            >
              Limpiar
            </button>
          </div>
          <div className="max-h-80 overflow-y-auto space-y-2 pr-1">
            {results.map((r, i) => (
              <div
                key={`${i}-${r.msg.slice(0, 40)}`}
                className={`flex items-start gap-2 text-[12px] rounded-[12px] px-3 py-2 glass-thin ${
                  r.ok
                    ? 'text-[var(--apple-green)]'
                    : 'text-[var(--apple-red)]'
                }`}
              >
                {r.ok ? (
                  <CheckCircle size={14} className="shrink-0 mt-0.5" strokeWidth={1.75} />
                ) : (
                  <XCircle size={14} className="shrink-0 mt-0.5" strokeWidth={1.75} />
                )}
                <span className="break-all">{r.msg}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      <p className="text-[11px] text-zinc-600 leading-relaxed">
        Tras capturar: en el vault corre <code>ytvault</code> / <code>cerebro-x</code> /{' '}
        <code>/ingest</code> según el tipo. Luego vuelve a <strong>Sincronizar vault</strong> para
        reindexar Midor Studio.
      </p>
    </div>
  )
}
