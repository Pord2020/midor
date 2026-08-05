'use client'

import { useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { Loader2 } from 'lucide-react'

/** Búsqueda IA unificada en /ask */
export default function AISearchRedirect() {
  const router = useRouter()
  useEffect(() => {
    router.replace('/ask')
  }, [router])
  return (
    <div className="flex min-h-screen items-center justify-center text-[var(--apple-label-tertiary)] gap-2">
      <Loader2 className="animate-spin" size={18} />
      Redirigiendo a Preguntar…
    </div>
  )
}
