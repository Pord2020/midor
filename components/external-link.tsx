'use client'

import { openExternal } from '@/lib/open-external'
import type { ComponentPropsWithoutRef, MouseEvent, ReactNode } from 'react'

type Props = Omit<ComponentPropsWithoutRef<'a'>, 'href' | 'onClick'> & {
  href: string
  children: ReactNode
  /** If true, stopPropagation (cards inside clickable parents). */
  stopPropagation?: boolean
}

/**
 * Link that always opens in the system browser when possible (Tauri + web).
 */
export default function ExternalLink({
  href,
  children,
  stopPropagation = true,
  className,
  ...rest
}: Props) {
  function onClick(e: MouseEvent<HTMLAnchorElement>) {
    if (stopPropagation) e.stopPropagation()
    // Allow modified clicks (cmd/ctrl) to use native behaviour
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return
    e.preventDefault()
    void openExternal(href)
  }

  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className={className}
      onClick={onClick}
      {...rest}
    >
      {children}
    </a>
  )
}
