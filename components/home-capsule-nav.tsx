'use client'

import { useState } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { motion } from 'framer-motion'
import { Network, RefreshCw, Route } from 'lucide-react'

const ITEMS = [
  { href: '/paths', icon: Route, label: 'Rutas' },
  { href: '/graph', icon: Network, label: 'Grafo' },
  { href: '/digest', icon: null, label: 'Semanario' },
  { href: '/import', icon: RefreshCw, label: 'Re-sync' },
] as const

/**
 * Floating pill segment control — Apple-style capsule with sliding fill
 * (framer-motion layoutId) between buttons.
 */
export default function HomeCapsuleNav() {
  const pathname = usePathname()
  const [hovered, setHovered] = useState<string | null>(null)

  const routeActive = ITEMS.find(
    (item) => pathname === item.href || pathname.startsWith(item.href + '/'),
  )?.href

  /** Prefer hover highlight; fall back to route match when present */
  const highlightKey = hovered ?? routeActive ?? null

  return (
    <nav
      className="apple-capsule"
      aria-label="Acciones rápidas"
      onMouseLeave={() => setHovered(null)}
    >
      {ITEMS.map((item) => {
        const key = item.href + item.label
        const highlighted = highlightKey === item.href
        const routeIsActive = routeActive === item.href
        const Icon = item.icon
        return (
          <Link
            key={key}
            href={item.href}
            className={`apple-capsule-pill${highlighted ? ' apple-capsule-pill--active' : ''}`}
            aria-current={routeIsActive ? 'page' : undefined}
            onMouseEnter={() => setHovered(item.href)}
            onFocus={() => setHovered(item.href)}
            onBlur={() => setHovered(null)}
          >
            {highlighted && (
              <motion.span
                layoutId="home-capsule-active"
                className="apple-capsule-pill-bg"
                transition={{ type: 'spring', stiffness: 420, damping: 36, mass: 0.7 }}
              />
            )}
            <span className="apple-capsule-pill-label relative z-[1] inline-flex items-center gap-1.5">
              {Icon && <Icon size={13} strokeWidth={1.75} aria-hidden />}
              {item.label}
            </span>
          </Link>
        )
      })}
    </nav>
  )
}
