'use client'

import { usePathname } from 'next/navigation'
import type { ReactNode } from 'react'

/**
 * Route-change entrance: fade + translateY(8px) with the same easing as home reveals.
 */
export default function PageEnter({ children }: { children: ReactNode }) {
  const pathname = usePathname()
  return (
    <div key={pathname} className="apple-page-enter min-h-full">
      {children}
    </div>
  )
}
