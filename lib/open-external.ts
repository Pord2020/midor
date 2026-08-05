/**
 * Open http(s) links in the system default browser.
 * In Tauri WebView, target=_blank often does nothing useful.
 */

function isHttpUrl(url: string): boolean {
  try {
    const u = new URL(url)
    return u.protocol === 'http:' || u.protocol === 'https:'
  } catch {
    return false
  }
}

/** Detect Tauri runtime (v2 injects __TAURI_INTERNALS__). */
export function isTauri(): boolean {
  if (typeof window === 'undefined') return false
  return !!(window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__
}

/**
 * Open URL externally. Prefer Tauri opener/shell; fallback window.open / location.
 */
export async function openExternal(url: string): Promise<void> {
  if (!url || !isHttpUrl(url)) return

  // Tauri 2 plugin-opener (optional — installed when bundled)
  try {
    // dynamic import so web build doesn't fail if package missing at typecheck
    const mod = await import('@tauri-apps/plugin-opener').catch(() => null)
    if (mod && typeof mod.openUrl === 'function') {
      await mod.openUrl(url)
      return
    }
  } catch {
    /* continue */
  }

  // Browser / WebView fallback
  const w = window.open(url, '_blank', 'noopener,noreferrer')
  if (!w) {
    // last resort: same tab (better than nothing)
    window.location.href = url
  }
}


