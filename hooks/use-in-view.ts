'use client'

import { useEffect, useRef, useState } from 'react'

export type UseInViewOptions = {
  /** Fire once when first visible (default true) */
  once?: boolean
  threshold?: number
  rootMargin?: string
}

/**
 * Lightweight IntersectionObserver hook for Apple-style scroll reveals.
 */
export function useInView<T extends HTMLElement = HTMLDivElement>(
  options: UseInViewOptions = {},
) {
  const { once = true, threshold = 0.12, rootMargin = '0px 0px -48px 0px' } = options
  const ref = useRef<T | null>(null)
  const [inView, setInView] = useState(() =>
    typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  )

  useEffect(() => {
    const el = ref.current
    if (!el) return

    // Prefer reduced motion: show immediately
    if (typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      return
    }

    const io = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) {
          setInView(true)
          if (once) io.disconnect()
        } else if (!once) {
          setInView(false)
        }
      },
      { threshold, rootMargin },
    )

    io.observe(el)
    return () => io.disconnect()
  }, [once, threshold, rootMargin])

  return { ref, inView }
}
