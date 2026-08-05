'use client'

import { type CSSProperties, type ReactNode } from 'react'
import { useInView } from '@/hooks/use-in-view'

type ScrollRevealProps = {
  children: ReactNode
  className?: string
  /** Stagger delay in ms (100–150 recommended between siblings) */
  delay?: number
  style?: CSSProperties
}

/**
 * Opacity + translateY reveal when entering the viewport.
 * Timing: cubic-bezier(0.16, 1, 0.3, 1) · 800ms (see .apple-reveal in globals.css).
 */
export default function ScrollReveal({
  children,
  className = '',
  delay = 0,
  style,
}: ScrollRevealProps) {
  const { ref, inView } = useInView<HTMLDivElement>()

  return (
    <div
      ref={ref}
      className={`apple-reveal${inView ? ' apple-reveal--in' : ''}${className ? ` ${className}` : ''}`}
      style={{
        transitionDelay: delay ? `${delay}ms` : undefined,
        ...style,
      }}
    >
      {children}
    </div>
  )
}
