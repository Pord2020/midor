'use client'

import { useEffect } from 'react'

/**
 * Midor Studio is a local vault UI — we do NOT use a service worker.
 * Unregister any leftover Siftly SW that would serve stale "Configuration"
 * bundles and cause hydration mismatches on localhost.
 */
export default function SWRegister() {
  useEffect(() => {
    if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return

    void (async () => {
      try {
        const regs = await navigator.serviceWorker.getRegistrations()
        await Promise.all(regs.map((r) => r.unregister()))
      } catch {
        /* ignore */
      }

      try {
        if ('caches' in window) {
          const keys = await caches.keys()
          await Promise.all(
            keys
              .filter((k) => k.startsWith('siftly') || k.startsWith('midor') || k.includes('workbox'))
              .map((k) => caches.delete(k)),
          )
        }
      } catch {
        /* ignore */
      }
    })()
  }, [])

  return null
}
