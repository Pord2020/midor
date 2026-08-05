'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { Loader2, RefreshCw, CheckCircle, AlertCircle, ArrowRight } from 'lucide-react'

interface SyncStats {
  success?: boolean
  scanned?: number
  upserted?: number
  purged?: number
  links?: number
  categories?: number
  pendingProcess?: number
  errors?: string[]
  partial?: boolean
  error?: string
  vaultPath?: string
}

interface PendingInfo {
  pendingCount: number
  toStudyCount?: number
  needsSync: boolean
  lastVaultSync: string | null
  totalNodes: number
  pending: Array<{
    id: string
    title: string | null
    vaultPath: string | null
    status: string | null
    area: string | null
  }>
}

export default function VaultSyncPanel() {
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<SyncStats | null>(null)
  const [pending, setPending] = useState<PendingInfo | null>(null)

  async function loadPending() {
    try {
      const res = await fetch('/api/pending')
      const data = await res.json()
      setPending(data)
    } catch {
      /* ignore */
    }
  }

  useEffect(() => {
    void loadPending()
  }, [])

  async function sync() {
    setBusy(true)
    setResult(null)
    try {
      const res = await fetch('/api/sync/vault', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      })
      const data = await res.json()
      setResult(data)
      await loadPending()
    } catch (e) {
      setResult({ error: e instanceof Error ? e.message : String(e) })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-4 mb-8">
      <div className="glass-card apple-lift-sm p-5">
        <div className="relative z-10 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="text-[15px] font-semibold text-[var(--apple-label)] tracking-[-0.02em]">
              Second Brain (Obsidian)
            </h2>
            <p className="text-[13px] text-[var(--apple-label-secondary)] mt-0.5">
              Reconcilia el vault → índice SQLite (upsert + purga de huérfanos + FTS).
            </p>
            {pending?.lastVaultSync && (
              <p className="text-[11px] text-[var(--apple-label-tertiary)] mt-1 tabular-nums">
                Último sync:{' '}
                {new Date(pending.lastVaultSync).toLocaleString('es')}
                {pending.needsSync && (
                  <span className="text-[var(--apple-orange)]"> · hay cambios pendientes</span>
                )}
              </p>
            )}
          </div>
          <button
            onClick={sync}
            disabled={busy}
            className="apple-btn apple-btn-primary disabled:opacity-50 shrink-0"
          >
            {busy ? <Loader2 size={15} className="animate-spin" /> : <RefreshCw size={15} strokeWidth={1.75} />}
            {busy ? 'Indexando…' : 'Sincronizar vault'}
          </button>
        </div>

        {result && (
          <div className="relative z-10 mt-4 text-[13px] space-y-3">
            {result.error || !result.success ? (
              <div className="flex items-start gap-2 text-[var(--apple-red)]">
                <AlertCircle size={16} className="mt-0.5 shrink-0" strokeWidth={1.75} />
                <span>{result.error ?? 'Error de sincronización'}</span>
              </div>
            ) : (
              <>
                <div className="flex items-start gap-2 text-[var(--apple-green)]">
                  <CheckCircle size={16} className="mt-0.5 shrink-0" strokeWidth={1.75} />
                  <span>
                    {result.upserted} nodos · {result.links} wikilinks · {result.categories}{' '}
                    dominios
                    {(result.purged ?? 0) > 0 && (
                      <span className="text-[var(--apple-orange)]"> · {result.purged} purgados</span>
                    )}
                    {(result.pendingProcess ?? 0) > 0 && (
                      <span className="text-[var(--apple-orange)]">
                        {' '}
                        · {result.pendingProcess} por procesar
                      </span>
                    )}
                  </span>
                </div>
                {result.partial && (result.errors?.length ?? 0) > 0 && (
                  <div className="flex items-start gap-2 text-[var(--apple-orange)]">
                    <AlertCircle size={16} className="mt-0.5 shrink-0" strokeWidth={1.75} />
                    <span>
                      Sync parcial: se conservaron los nodos y enlaces anteriores de los archivos que no se pudieron leer.
                      {' '}{result.errors?.length} incidencia(s) para revisar.
                    </span>
                  </div>
                )}
                <div className="flex flex-wrap gap-2">
                  <Link href="/ask" className="apple-btn apple-btn-primary text-xs py-1.5 px-3">
                    Preguntar al cerebro <ArrowRight size={12} />
                  </Link>
                  <Link href="/feed" className="apple-btn apple-btn-secondary text-xs py-1.5 px-3">
                    Ir al Feed
                  </Link>
                </div>
              </>
            )}
          </div>
        )}
      </div>

      {pending && pending.pendingCount > 0 ? (
        <div className="glass-card p-4 border-[var(--apple-orange)]/20">
          <div className="relative z-10">
            <h3 className="text-[13px] font-semibold text-[var(--apple-orange)] mb-1 tracking-[-0.01em]">
              Capturas pendientes ({pending.pendingCount})
            </h3>
            <p className="text-[11px] text-[var(--apple-label-secondary)] mb-3">
              URLs capturadas que aún son stubs. Procesa con <code className="text-[var(--apple-label)]">ytvault</code>{' '}
              / <code className="text-[var(--apple-label)]">cerebro-x</code> / <code className="text-[var(--apple-label)]">/ingest</code>{' '}
              y vuelve a sincronizar.
            </p>
            <ul className="space-y-1.5 max-h-40 overflow-y-auto">
              {pending.pending.slice(0, 15).map((p) => (
                <li
                  key={p.id}
                  className="text-[12px] text-[var(--apple-label-secondary)] flex items-center justify-between gap-2"
                >
                  <span className="truncate">{p.title ?? p.vaultPath}</span>
                  <code className="text-[10px] text-[var(--apple-label-tertiary)] shrink-0 max-w-[40%] truncate">
                    {p.vaultPath}
                  </code>
                </li>
              ))}
            </ul>
          </div>
        </div>
      ) : (
        pending && (
          <div className="glass-thin rounded-[16px] px-4 py-3 text-[12px] text-[var(--apple-green)]">
            Sin capturas pendientes. Las notas de YouTube/X ya indexadas no aparecen aquí.
          </div>
        )
      )}
    </div>
  )
}
