'use client'

import { useEffect, useState } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { Loader2 } from 'lucide-react'

type Status = { completed: boolean; required: boolean }

export default function OnboardingGate({ children }: { children: React.ReactNode }) {
  const pathname = usePathname()
  const router = useRouter()
  const [status, setStatus] = useState<Status | null>(null)
  const [error, setError] = useState(false)

  useEffect(() => {
    let active = true
    fetch('/api/onboarding/status', { cache: 'no-store' })
      .then(async (response) => {
        if (!response.ok) throw new Error('status')
        return response.json() as Promise<Status>
      })
      .then((next) => {
        if (!active) return
        setStatus(next)
        setError(false)
        if (next.required && pathname !== '/onboarding') {
          router.replace(`/onboarding?next=${encodeURIComponent(pathname)}`)
        }
      })
      .catch(() => active && setError(true))
    return () => { active = false }
  }, [pathname, router])

  if (error) {
    return (
      <main className="min-h-screen w-full flex items-center justify-center p-6">
        <div className="glass-card p-6 max-w-md text-center">
          <h1 className="text-lg font-semibold">No pudimos comprobar la configuración inicial</h1>
          <p className="midor-body mt-2">Revisa que Midor tenga acceso a su base local y vuelve a intentar.</p>
          <button className="apple-btn apple-btn-primary mt-4" onClick={() => window.location.reload()}>
            Volver a intentar
          </button>
        </div>
      </main>
    )
  }

  if (!status || (status.required && pathname !== '/onboarding')) {
    return (
      <div className="min-h-screen w-full flex items-center justify-center gap-2 text-[var(--apple-label-secondary)]" role="status">
        <Loader2 size={18} className="animate-spin" aria-hidden />
        Preparando Midor…
      </div>
    )
  }

  return <>{children}</>
}
