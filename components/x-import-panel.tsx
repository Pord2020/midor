'use client'

import { useCallback, useEffect, useState } from 'react'
import { Loader2, RefreshCw, Unplug } from 'lucide-react'
import Link from 'next/link'

type Status = {
  status: string
  username: string | null
  lastSync: string | null
  jobs?: Job[]
  costEstimate7d?: {
    estimatedRequests: number
    ownedReadUsdPerResource: number
    disclaimer: string
    docsUrl: string
  }
  costEstimate60d?: { estimatedRequests: number }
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

  async function pollJob(jobId: string) {
    for (let attempt = 0; attempt < 400; attempt++) {
      try {
        const res = await fetch(`/api/import/x-oauth/sync?jobId=${encodeURIComponent(jobId)}`)
        const data = (await res.json()) as { job?: Job; error?: string }
        if (!res.ok) throw new Error(data.error || 'No se pudo consultar el job')
        if (!data.job) throw new Error('Job no encontrado')
        setJob(data.job)
        if (['done', 'error', 'cancelled', 'paused'].includes(data.job.status)) {
          await load()
          return
        }
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Error consultando el job')
        return
      }
      await new Promise((resolve) => setTimeout(resolve, 750))
    }
    setError('El job sigue en curso; vuelve a abrir Capturar para consultar su estado.')
  }

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/import/x-oauth/status')
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'No se pudo cargar el estado de X')
      setStatus(data)
      const active = (data.jobs as Job[] | undefined)?.find((j) =>
        ['pending', 'running', 'paused'].includes(j.status),
      )
      if (active) {
        setJob(active)
        if (active.status !== 'paused') void pollJob(active.id)
      }
    } catch {
      setError('No se pudo cargar el estado de X')
    }
    // pollJob is intentionally stable for the lifetime of this mounted panel.
    // eslint-disable-next-line react-hooks/exhaustive-deps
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
      void pollJob(data.job.id)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error')
    } finally {
      setBusy(false)
    }
  }

  async function cancel() {
    if (!job?.id) return
    try {
      const res = await fetch('/api/import/x-oauth/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'cancel', jobId: job.id }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'No se pudo cancelar')
      setJob(data.job)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo cancelar')
    }
  }

  async function runManualFile(file: File) {
    setBusy(true)
    setError('')
    try {
      const text = await file.text()
      const res = await fetch('/api/import/x-oauth/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'manual_json', payload: text, fileName: file.name }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Import manual falló')
      setJob(data.job)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="glass-thin rounded-2xl p-5 space-y-3" aria-labelledby="x-import-heading">
      <h2 id="x-import-heading" className="font-semibold flex items-center gap-2">
        <RefreshCw size={16} />
        Bookmarks de X (API oficial)
      </h2>
      <p className="text-xs text-[var(--apple-label-tertiary)]">
        OAuth 2.0 PKCE. El sync por cookies fue retirado (HTTP 410).{' '}
        <Link href="/settings" className="text-[var(--apple-blue)] underline underline-offset-2">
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
          Solicitudes orientativas: 7d ~{status.costEstimate7d.estimatedRequests}; 60d ~
          {status.costEstimate60d?.estimatedRequests}. Precio de Owned Read: US$
          {status.costEstimate7d.ownedReadUsdPerResource.toFixed(3)} por recurso devuelto.{' '}
          {status.costEstimate7d.disclaimer}{' '}
          <a
            href={status.costEstimate7d.docsUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="text-[var(--apple-blue)] underline underline-offset-2"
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
          disabled={busy || ['pending', 'running'].includes(job?.status ?? '') || status?.status !== 'connected'}
          onClick={() => void runImport(7, false)}
        >
          {busy ? <Loader2 size={12} className="animate-spin" /> : null}
          Procesar bookmarks (7 días)
        </button>
        <button
          type="button"
          className="apple-btn apple-btn-secondary text-xs disabled:opacity-40"
          disabled={busy || ['pending', 'running'].includes(job?.status ?? '') || status?.status !== 'connected'}
          onClick={() => void runImport(60, false)}
        >
          Importar últimos 60 días
        </button>
        {job && ['pending', 'running'].includes(job.status) && (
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
        <div
          className="text-xs text-[var(--apple-label-secondary)] space-y-1"
          role="status"
          aria-live="polite"
        >
          <p>
            Job {job.kind}: <strong>{jobStatusLabel(job)}</strong>
          </p>
          <p>
            encontrados {job.found} · nuevos {job.created} · duplicados {job.duplicated} ·
            actualizados {job.updated} · inaccesibles {job.inaccessible} · errores {job.errors}
          </p>
          {job.errorMessage && <p className="text-red-300">{job.errorMessage}</p>}
          {job.status === 'done' && job.errors === 0 && (
            <p className="text-emerald-400/90">Sincronización completa (job done, sin errores).</p>
          )}
          {(job.status === 'error' || job.status === 'cancelled' || (job.status === 'done' && job.errors > 0)) && (
            <p className="text-amber-300">
              No se considera sincronización completa: estado {job.status}
              {job.errors > 0 ? ` con ${job.errors} error(es)` : ''}.
            </p>
          )}
          {job.status === 'running' || job.status === 'paused' || job.status === 'pending' ? (
            <p className="text-amber-200/90">En curso o parcial — aún no digas “sincronizado”.</p>
          ) : null}
        </div>
      )}

      <div className="rounded-xl border border-[var(--apple-separator)]/40 p-3 space-y-2">
        <p className="text-xs font-medium">Importación manual (export JSON)</p>
        <p className="text-[11px] text-[var(--apple-label-tertiary)]">
          Alternativa a la API oficial. No usa OAuth ni cookies. Formato: array de tweets o{' '}
          <code className="text-[10px]">{`{ data: [...] }`}</code>.
        </p>
        <input
          type="file"
          accept="application/json,.json"
          className="block w-full text-xs"
          aria-label="Archivo JSON de bookmarks de X"
          disabled={busy}
          onChange={(e) => {
            const f = e.target.files?.[0]
            if (f) void runManualFile(f)
          }}
        />
      </div>
    </section>
  )
}

function jobStatusLabel(job: Job): string {
  if (job.status === 'done' && job.errors === 0) return 'completado'
  if (job.status === 'done' && job.errors > 0) return 'parcial con errores'
  if (job.status === 'error') return 'fallido'
  if (job.status === 'cancelled') return 'cancelado'
  if (job.status === 'running') return 'en curso'
  if (job.status === 'paused') return 'pausado (p. ej. rate limit)'
  if (job.status === 'pending') return 'pendiente'
  return job.status
}
