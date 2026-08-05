/**
 * Desktop auto-update helpers (Tauri only).
 *
 * Flow:
 * 1. You tag + release on GitHub (see docs/ops/UPDATES.md)
 * 2. App checks latest.json from GitHub Releases
 * 3. User installs → app restarts on new version
 */

export const MIDOR_GITHUB_REPO =
  process.env.NEXT_PUBLIC_MIDOR_GITHUB_REPO || 'Pord2020/midor'

export const RELEASES_URL = `https://github.com/${MIDOR_GITHUB_REPO}/releases`
export const LATEST_JSON_URL = `https://github.com/${MIDOR_GITHUB_REPO}/releases/latest/download/latest.json`

export function isTauriRuntime(): boolean {
  if (typeof window === 'undefined') return false
  return !!(window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__
}

export type UpdateInfo = {
  available: boolean
  currentVersion: string
  version?: string
  notes?: string | null
  date?: string | null
}

/** Check GitHub Releases via Tauri updater plugin. */
export async function checkForDesktopUpdate(): Promise<UpdateInfo> {
  if (!isTauriRuntime()) {
    return { available: false, currentVersion: 'web' }
  }
  const { check } = await import('@tauri-apps/plugin-updater')
  let currentVersion = '0.0.0'
  try {
    const appApi = await import('@tauri-apps/api/app')
    currentVersion = await appApi.getVersion()
  } catch {
    /* ignore */
  }
  const update = await check()
  if (!update) {
    return { available: false, currentVersion }
  }
  return {
    available: true,
    currentVersion: update.currentVersion,
    version: update.version,
    notes: update.body,
    date: update.date,
  }
}

/** Download, install and relaunch. */
export async function installDesktopUpdate(
  onProgress?: (pct: number | null, label: string) => void,
): Promise<void> {
  if (!isTauriRuntime()) throw new Error('Solo en la app de escritorio')
  const { check } = await import('@tauri-apps/plugin-updater')
  const { relaunch } = await import('@tauri-apps/plugin-process')
  const update = await check()
  if (!update) throw new Error('No hay actualización disponible')

  let downloaded = 0
  let total: number | undefined
  await update.downloadAndInstall((event) => {
    if (event.event === 'Started') {
      total = event.data.contentLength
      onProgress?.(0, 'Descargando…')
    } else if (event.event === 'Progress') {
      downloaded += event.data.chunkLength
      if (total) {
        onProgress?.(Math.min(99, Math.round((downloaded / total) * 100)), 'Descargando…')
      } else {
        onProgress?.(null, `Descargado ${Math.round(downloaded / 1024)} KB…`)
      }
    } else if (event.event === 'Finished') {
      onProgress?.(100, 'Instalando…')
    }
  })
  onProgress?.(100, 'Reiniciando…')
  await relaunch()
}
