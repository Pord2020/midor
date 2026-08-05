'use client'

import { useEffect } from 'react'
import { openExternal } from '@/lib/open-external'

/**
 * Global capture: any <a href="http(s)://…"> click opens the system browser
 * inside the Tauri WebView (and is a no-op upgrade on normal browsers).
 */
export default function ExternalLinkInterceptor() {
  useEffect(() => {
    function onClick(e: MouseEvent) {
      if (e.defaultPrevented) return
      if (e.button !== 0) return
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return

      const path = e.composedPath?.() ?? []
      let el: Element | null = null
      for (const n of path) {
        if (n instanceof HTMLAnchorElement) {
          el = n
          break
        }
      }
      if (!el) {
        const t = e.target
        el = t instanceof Element ? t.closest('a[href]') : null
      }
      if (!(el instanceof HTMLAnchorElement)) return

      const href = el.getAttribute('href')
      if (!href) return
      if (href.startsWith('/') || href.startsWith('#') || href.startsWith('mailto:')) return

      let url: URL
      try {
        url = new URL(href, window.location.href)
      } catch {
        return
      }
      if (url.protocol !== 'http:' && url.protocol !== 'https:') return
      // same-origin app routes stay in WebView
      if (url.origin === window.location.origin) return

      e.preventDefault()
      e.stopPropagation()
      void openExternal(url.toString())
    }

    document.addEventListener('click', onClick, true)
    return () => document.removeEventListener('click', onClick, true)
  }, [])

  return null
}
