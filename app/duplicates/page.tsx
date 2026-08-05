'use client'

import { useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { Loader2 } from 'lucide-react'

/** Legacy Siftly duplicates — no es superficie Midor */
export default function DuplicatesRedirect() {
  const router = useRouter()
  useEffect(() => {
    router.replace('/')
  }, [router])
  return (
    <div className="flex min-h-screen items-center justify-center text-[var(--apple-label-tertiary)] gap-2">
      <Loader2 className="animate-spin" size={18} />
      Función legacy. Volviendo al inicio…
    </div>
  )
}
