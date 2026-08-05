'use client'

import { useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { Loader2 } from 'lucide-react'

/** Legacy Siftly reading queue → Feed de estudio */
export default function QueueRedirect() {
  const router = useRouter()
  useEffect(() => {
    router.replace('/feed')
  }, [router])
  return (
    <div className="flex min-h-screen items-center justify-center text-[var(--apple-label-tertiary)] gap-2">
      <Loader2 className="animate-spin" size={18} />
      Redirigiendo al Feed…
    </div>
  )
}
