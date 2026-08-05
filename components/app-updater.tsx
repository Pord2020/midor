'use client'

import { useCallback, useEffect, useState } from 'react'
import { Download, Loader2, RefreshCw, ExternalLink } from 'lucide-react'
import {
  checkForDesktopUpdate,
  installDesktopUpdate,
  isTauriRuntime,
  RELEASES_URL,
  type UpdateInfo,
} from '@/lib/desktop-updater'
import { openExternal } from '@/lib/open-external'

/**
 * Banner + actions for desktop updates.
 * In the browser it only shows a link to GitHub Releases.
 */
export default function AppUpdater({
  autoCheck = true,
  compact = false,
}: {
  autoCheck?: boolean
  compact?: boolean
}) {
  const [info, setInfo] = useState<UpdateInfo | null>(null)
  const [checking, setChecking] = useState(false)
  const [installing, setInstalling] = useState(false)
  const [progress, setProgress] = useState<string>('')
  const [error, setError] = useState('')
  const tauri = typeof window !== 'undefined' && isTauriRuntime()

  const check = useCallback(async () => {
    setChecking(true)
    setError('')
    try {
      if (!isTauriRuntime()) {
        setInfo({ available: false, currentVersion: 'web' })
        return
      }
      const r = await checkForDesktopUpdate()
      setInfo(r)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setChecking(false)
    }
  }, [])

  useEffect(() => {
    if (autoCheck && tauri) void check()
  }, [autoCheck, tauri, check])

  async function install() {
    setInstalling(true)
    setError('')
    try {
      await installDesktopUpdate((_pct, label) => setProgress(label))
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
      setInstalling(false)
    }
  }

  if (!tauri && compact) {
    return (
      <button
        type="button"
        onClick={() => void openExternal(RELEASES_URL)}
        className="apple-btn apple-btn-secondary text-xs"
      >
        <ExternalLink size={13} /> Descargas en GitHub
      </button>
    )
  }

  return (
    <div className={compact ? '' : 'glass-card p-5 space-y-3'}>
      {!compact && (
        <div>
          <h3 className="text-sm font-semibold text-[var(--apple-label)] flex items-center gap-2">
            <RefreshCw size={14} /> Actualizaciones
          </h3>
          <p className="text-xs text-[var(--apple-label-tertiary)] mt-1">
            {tauri
              ? 'La app consulta GitHub Releases y puede instalar sola la última versión firmada.'
              : 'En el navegador no hay auto-update. Usá el DMG de GitHub Releases.'}
          </p>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        {tauri && (
          <button
            type="button"
            onClick={() => void check()}
            disabled={checking || installing}
            className="apple-btn apple-btn-secondary text-xs disabled:opacity-50"
          >
            {checking ? (
              <>
                <Loader2 size={13} className="animate-spin" /> Buscando…
              </>
            ) : (
              <>
                <RefreshCw size={13} /> Buscar actualizaciones
              </>
            )}
          </button>
        )}
        <button
          type="button"
          onClick={() => void openExternal(RELEASES_URL)}
          className="apple-btn apple-btn-secondary text-xs"
        >
          <ExternalLink size={13} /> Ver releases
        </button>
        {info?.available && tauri && (
          <button
            type="button"
            onClick={() => void install()}
            disabled={installing}
            className="apple-btn apple-btn-study text-xs disabled:opacity-50"
          >
            {installing ? (
              <>
                <Loader2 size={13} className="animate-spin" /> {progress || 'Instalando…'}
              </>
            ) : (
              <>
                <Download size={13} /> Instalar {info.version}
              </>
            )}
          </button>
        )}
      </div>

      {info && !info.available && tauri && !checking && (
        <p className="text-xs text-emerald-400/90">
          Estás al día (v{info.currentVersion}).
        </p>
      )}
      {info?.available && (
        <div className="text-xs text-[var(--apple-label-secondary)] space-y-1">
          <p>
            Nueva versión <strong className="text-[var(--apple-label)]">v{info.version}</strong>
            {info.currentVersion ? ` (tenés v${info.currentVersion})` : ''}
          </p>
          {info.notes && (
            <p className="whitespace-pre-wrap text-[var(--apple-label-tertiary)]">{info.notes}</p>
          )}
        </div>
      )}
      {error && <p className="text-xs text-red-400">{error}</p>}
    </div>
  )
}

/** Floating toast when an update is available (desktop only). */
export function UpdateBanner() {
  const [show, setShow] = useState(false)
  const [version, setVersion] = useState('')
  const [installing, setInstalling] = useState(false)

  useEffect(() => {
    if (!isTauriRuntime()) return
    let cancelled = false
    ;(async () => {
      try {
        const r = await checkForDesktopUpdate()
        if (!cancelled && r.available && r.version) {
          setVersion(r.version)
          setShow(true)
        }
      } catch {
        /* offline / first install */
      }
    })()
    return () => {
      cancelled = true
    }
  }, [])

  if (!show) return null

  return (
    <div className="fixed bottom-4 right-4 z-[100] max-w-sm glass-card p-4 shadow-xl border border-[var(--apple-green)]/30">
      <p className="text-sm font-medium text-[var(--apple-label)]">
        Midor v{version} disponible
      </p>
      <p className="text-xs text-[var(--apple-label-tertiary)] mt-1 mb-3">
        Hay una actualización lista para instalar.
      </p>
      <div className="flex gap-2">
        <button
          type="button"
          className="apple-btn apple-btn-study text-xs"
          disabled={installing}
          onClick={() => {
            setInstalling(true)
            void installDesktopUpdate().catch(() => setInstalling(false))
          }}
        >
          {installing ? <Loader2 size={13} className="animate-spin" /> : <Download size={13} />}
          Actualizar
        </button>
        <button
          type="button"
          className="apple-btn apple-btn-secondary text-xs"
          onClick={() => setShow(false)}
        >
          Después
        </button>
      </div>
    </div>
  )
}
