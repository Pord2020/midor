import type { ComponentType, ReactNode } from 'react'

type PageHeroProps = {
  icon?: ComponentType<{ size?: number; className?: string; strokeWidth?: number }>
  eyebrow: string
  title: string
  subtitle?: ReactNode
  /** Accent for eyebrow/icon — CSS color or var() */
  accent?: string
  actions?: ReactNode
  className?: string
}

/**
 * Shared subpage header — same type scale / tracking as home hero family.
 */
export default function PageHero({
  icon: Icon,
  eyebrow,
  title,
  subtitle,
  accent = 'var(--apple-blue)',
  actions,
  className = '',
}: PageHeroProps) {
  return (
    <header
      className={`midor-page-hero${className ? ` ${className}` : ''}${
        actions ? ' flex flex-col md:flex-row md:items-start md:justify-between gap-4' : ''
      }`}
    >
      <div className="min-w-0">
        <p className="midor-section-label" style={{ color: accent }}>
          {Icon && <Icon size={14} strokeWidth={1.75} aria-hidden />}
          {eyebrow}
        </p>
        <h1 className="midor-title">{title}</h1>
        {subtitle != null && subtitle !== '' && (
          <p className="midor-subtitle">{subtitle}</p>
        )}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2 shrink-0">{actions}</div>}
    </header>
  )
}
