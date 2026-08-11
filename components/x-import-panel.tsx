'use client'

import { useCallback, useEffect, useState } from 'react'
import { Loader2, RefreshCw, Unplug } from 'lucide-react'
import Link from 'next/link'

type Status = {
  status: string
  username: string | null
  lastSync: string | null
  costEstimate7d?: { reads: number; usdEstimate: number; disclaimer: string; docsUrl: string }
  costEstimate60d?: { reads: number; usdEstimate: number }
}

type Job = {
  id: string
  kind: string
  status: string
  found: number
  created: number
  duplicated: number
  updated: number
  inaccessible: number
  errors: number
  errorMessage: string | null
}

export default function XImportPanel() {
  const [status, setStatus] = useState<Status | null>(null)
  const [job, setJob] = useState<Job | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [confirmDays, setConfirmDays] = useState<7 | 60 | null>(null)

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/import/x-oauth/status')
      const data = await res.json()
      setStatus(data)
    } catch {
      /* ignore */
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  async function runImport(days: 7 | 60, confirm: boolean) {
    setBusy(true)
    setError('')
    try {
      const res = await fetch('/api/import/x-oauth/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'start', windowDays: days, confirm }),
      })
      const data = await res.json()
      if (data.requiresConfirm) {
        setConfirmDays(days)
        return
      }
      if (!res.ok) throw new Error(data.error || 'Import falló')
      setJob(data.job)
      setConfirmDays(null)
      await load()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error')
    } finally {
      setBusy(false)
    }
  }

  async function cancel() {
    if (!job?.id) return
    await fetch('/api/import/x-oauth/sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'cancel', jobId: job.id }),
    })
  }

  return (
    <section className="glass-thin rounded-2xl p-5 space-y-3" aria-labelledby="x-import-heading">
      <h2 id="x-import-heading" className="font-semibold flex items-center gap-2">
        <RefreshCw size={16} />
        Bookmarks de X (API oficial)
      </h2>
      <p className="text-xs text-[var(--apple-label-tertiary)]">
        OAuth 2.0 PKCE. El sync por cookies está deprecado (HTTP 410).{' '}
        <Link href="/settings" className="text-[var(--apple-blue)] hover:underline">
          Configurar / conectar
        </Link>
      </p>

      <p className="text-sm">
        Estado:{' '}
        <strong>
          {status?.status === 'connected'
            ? `conectado @${status.username ?? '…'}`
            : status?.status ?? '…'}
        </strong>
        {status?.lastSync
          ? ` · última sync ${new Date(status.lastSync).toLocaleString('es')}`
          : ''}
      </p>

      {status?.costEstimate7d && (
        <p className="text-xs text-[var(--apple-label-tertiary)] leading-relaxed">
          Estimación 7d: ~{status.costEstimate7d.reads} lecturas / ~US$
          {status.costEstimate7d.usdEstimate.toFixed(3)}. 60d: ~{status.costEstimate60d?.reads}{' '}
          lecturas. {status.costEstimate7d.disclaimer}{' '}
          <a
            href={status.costEstimate7d.docsUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="text-[var(--apple-blue)] hover:underline"
          >
            Docs
          </a>
        </p>
      )}

      {confirmDays && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-sm space-y-2">
          <p>
            Confirma importar bookmarks de los últimos <strong>{confirmDays} días</strong>. Se
            usarán lecturas de la API de X (costo estimado no vinculante).
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              className="apple-btn apple-btn-primary text-xs"
              disabled={busy}
              onClick={() => void runImport(confirmDays, true)}
            >
              Confirmar e importar
            </button>
            <button
              type="button"
              className="apple-btn apple-btn-secondary text-xs"
              onClick={() => setConfirmDays(null)}
            >
              Cancelar
            </button>
          </div>
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className="apple-btn apple-btn-primary text-xs disabled:opacity-40"
          disabled={busy || status?.status !== 'connected'}
          onClick={() => void runImport(7, false)}
        >
          {busy ? <Loader2 size={12} className="animate-spin" /> : null}
          Procesar bookmarks (7 días)
        </button>
        <button
          type="button"
          className="apple-btn apple-btn-secondary text-xs disabled:opacity-40"
          disabled={busy || status?.status !== 'connected'}
          onClick={() => void runImport(60, false)}
        >
          Importar últimos 60 días
        </button>
        {job?.status === 'running' && (
          <button type="button" className="apple-btn apple-btn-secondary text-xs" onClick={() => void cancel()}>
            <Unplug size={12} />
            Cancelar job
          </button>
        )}
      </div>

      {error && (
        <p className="text-sm text-red-300" role="alert">
          {error}
        </p>
      )}

      {job && (
        <div className="text-xs text-[var(--apple-label-secondary)] space-y-1">
          <p>
            Job {job.kind}: <strong>{job.status}</strong>
          </p>
          <p>
            encontrados {job.found} · nuevos {job.created} · duplicados {job.duplicated} ·
            actualizados {job.updated} · inaccesibles {job.inaccessible} · errores {job.errors}
          </p>
          {job.errorMessage && <p className="text-red-300">{job.errorMessage}</p>}
        </div>
      )}
    </section>
  )
}
