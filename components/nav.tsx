'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useEffect, useState } from 'react'
import { motion } from 'framer-motion'
import ThemeToggle from './theme-toggle'
import {
  LayoutDashboard,
  Upload,
  Search,
  Settings,
  Sparkles,
  ChevronDown,
  Command,
  MessageSquare,
  FolderOpen,
  TrendingUp,
  Newspaper,
  Brain,
  Route,
  Network,
  Bookmark,
  Menu,
  X,
  GraduationCap,
  Gift,
} from 'lucide-react'

interface NavItem {
  href: string
  label: string
  icon: React.ComponentType<{ size?: number; className?: string; strokeWidth?: number }>
}

const PRIMARY: NavItem[] = [
  { href: '/', label: 'Inicio', icon: LayoutDashboard },
  { href: '/ask', label: 'Preguntar', icon: MessageSquare },
  { href: '/learn', label: 'Aprendizaje', icon: GraduationCap },
  { href: '/feed', label: 'Feed de estudio', icon: Brain },
  { href: '/paths', label: 'Rutas', icon: Route },
  { href: '/paths/universe', label: 'Universo 3D', icon: Network },
  { href: '/import', label: 'Capturar', icon: Upload },
]

const SECONDARY: NavItem[] = [
  { href: '/graph', label: 'Grafo wikilinks', icon: Network },
  { href: '/bookmarks', label: 'Explorar nodos', icon: Search },
  { href: '/collections', label: 'Colecciones', icon: FolderOpen },
  { href: '/digest', label: 'Semanario', icon: Newspaper },
  { href: '/trending', label: 'Tendencias', icon: TrendingUp },
  { href: '/settings', label: 'Configuración', icon: Settings },
]

interface DomainItem {
  name: string
  slug: string
  color: string
  bookmarkCount: number
}

function isActive(pathname: string, href: string): boolean {
  if (href === '/') return pathname === '/'
  if (href === '/paths') return pathname === '/paths' || pathname === '/paths/'
  return pathname === href || pathname.startsWith(href + '/')
}

/** Prefer more specific match when both primary and secondary could apply */
function activePrimaryHref(pathname: string): string | null {
  // universe before paths
  if (isActive(pathname, '/paths/universe')) return '/paths/universe'
  for (const item of PRIMARY) {
    if (item.href === '/paths/universe') continue
    if (isActive(pathname, item.href)) return item.href
  }
  return null
}

function activeSecondaryHref(pathname: string): string | null {
  for (const item of SECONDARY) {
    if (isActive(pathname, item.href)) return item.href
  }
  return null
}

const pillTransition = {
  type: 'spring' as const,
  stiffness: 420,
  damping: 36,
  mass: 0.7,
  // ~300–400ms feel with spring; layout spring mirrors home capsule
}

function NavLink({
  item,
  active,
  layoutId,
  onNavigate,
}: {
  item: NavItem
  active: boolean
  layoutId: string
  onNavigate?: () => void
}) {
  const Icon = item.icon
  return (
    <Link
      href={item.href}
      onClick={onNavigate}
      className={`midor-nav-link${active ? ' midor-nav-link--active' : ''}`}
      aria-current={active ? 'page' : undefined}
      style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: 10 }}
    >
      {active && (
        <motion.span
          layoutId={layoutId}
          className="midor-nav-pill"
          transition={pillTransition}
          style={{ position: 'absolute', inset: 0 }}
          aria-hidden
        />
      )}
      <Icon size={15} strokeWidth={1.75} className="midor-nav-icon" aria-hidden />
      <span className="truncate relative z-[1]">{item.label}</span>
    </Link>
  )
}

function SidebarBody({
  pathname,
  domains,
  domainsOpen,
  setDomainsOpen,
  moreOpen,
  setMoreOpen,
  nodeCount,
  onNavigate,
  displayName,
}: {
  pathname: string
  domains: DomainItem[]
  domainsOpen: boolean
  setDomainsOpen: (v: boolean | ((p: boolean) => boolean)) => void
  moreOpen: boolean
  setMoreOpen: (v: boolean | ((p: boolean) => boolean)) => void
  nodeCount: number | null
  onNavigate?: () => void
  displayName?: string | null
}) {
  const primaryActive = activePrimaryHref(pathname)
  const secondaryActive = activeSecondaryHref(pathname)

  function openSearch() {
    window.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true }),
    )
  }

  return (
    <>
      <div className="flex items-center justify-between gap-2 px-4 py-3.5 border-b border-[var(--apple-separator)] shrink-0">
        <Link href="/" onClick={onNavigate} className="flex items-center gap-2.5 min-w-0 group">
          <div className="w-8 h-8 rounded-[var(--radius-sm)] bg-gradient-to-br from-[#0a84ff] to-[#5e5ce6] flex items-center justify-center shrink-0 shadow-[0_2px_8px_rgba(10,132,255,0.35)]">
            <Sparkles size={14} className="text-white" strokeWidth={2} />
          </div>
          <div className="min-w-0">
            <div className="text-[var(--apple-label)] font-semibold text-[15px] tracking-[-0.02em] truncate">
              Midor
            </div>
            <div className="text-[11px] text-[var(--apple-label-tertiary)] tracking-[-0.01em] truncate">
              {displayName ? `Hola, ${displayName}` : 'Second Brain'}
            </div>
          </div>
        </Link>
        <ThemeToggle />
      </div>

      <div className="px-3 pt-3 pb-1 shrink-0">
        <button
          type="button"
          onClick={openSearch}
          className="w-full flex items-center gap-2 px-3 py-2 rounded-[var(--radius-sm)] glass-thin text-[var(--apple-label-tertiary)] hover:text-[var(--apple-label-secondary)] transition-all text-[12px] tracking-[-0.01em] apple-lift-sm"
        >
          <Search size={13} strokeWidth={1.75} className="shrink-0" />
          <span className="flex-1 text-left">Buscar nodos…</span>
          <kbd className="apple-kbd flex items-center gap-0.5 font-mono">
            <Command size={9} />K
          </kbd>
        </button>
        {nodeCount != null && (
          <p className="px-1 mt-2 text-[11px] text-[var(--apple-label-tertiary)] tabular-nums">
            {nodeCount.toLocaleString()} nodos indexados
          </p>
        )}
      </div>

      <nav className="flex flex-col gap-0.5 px-2 py-2 shrink-0">
        <p className="px-3 pb-1.5 text-[10px] text-[var(--apple-label-tertiary)] uppercase tracking-[0.08em] font-semibold">
          Principal
        </p>
        <div className="midor-nav-list">
          {PRIMARY.map((item) => (
            <NavLink
              key={item.href}
              item={item}
              active={primaryActive === item.href}
              layoutId="sidebar-primary-pill"
              onNavigate={onNavigate}
            />
          ))}
        </div>
      </nav>

      <div className="px-2 shrink-0">
        <button
          type="button"
          onClick={() => setMoreOpen((v) => !v)}
          className="midor-nav-group-btn"
          aria-expanded={moreOpen}
        >
          Más
          <ChevronDown
            size={12}
            strokeWidth={2}
            className={`midor-nav-chevron${moreOpen ? ' midor-nav-chevron--open' : ''}`}
          />
        </button>
        <div className={`midor-nav-collapse${moreOpen ? ' midor-nav-collapse--open' : ''}`}>
          <div className="midor-nav-collapse-inner">
            <nav className="midor-nav-list pb-2 pt-0.5">
              {SECONDARY.map((item) => (
                <NavLink
                  key={item.href}
                  item={item}
                  active={secondaryActive === item.href}
                  layoutId="sidebar-secondary-pill"
                  onNavigate={onNavigate}
                />
              ))}
            </nav>
          </div>
        </div>
      </div>

      <div className="mx-3 border-t border-[var(--apple-separator)] shrink-0" />

      <div className="px-2 py-2 flex-1 min-h-0 flex flex-col overflow-hidden">
        <button
          type="button"
          onClick={() => setDomainsOpen((v) => !v)}
          className="midor-nav-group-btn shrink-0"
          aria-expanded={domainsOpen}
        >
          <span>Dominios ({domains.length})</span>
          <ChevronDown
            size={12}
            strokeWidth={2}
            className={`midor-nav-chevron${domainsOpen ? ' midor-nav-chevron--open' : ''}`}
          />
        </button>

        <div
          className={`midor-nav-collapse flex-1 min-h-0${domainsOpen ? ' midor-nav-collapse--open' : ''}`}
        >
          <div className="midor-nav-collapse-inner h-full">
            <div className="flex flex-col gap-0.5 overflow-y-auto max-h-[min(40vh,320px)] pr-0.5 pb-1">
              {domains.map((cat) => {
                const catActive = pathname === `/categories/${cat.slug}`
                return (
                  <Link
                    key={cat.slug}
                    href={`/categories/${cat.slug}`}
                    title={cat.name}
                    onClick={onNavigate}
                    className={`midor-nav-domain${catActive ? ' midor-nav-domain--active' : ''}`}
                  >
                    <Bookmark
                      size={11}
                      className="shrink-0"
                      style={{ color: cat.color, fill: cat.color }}
                    />
                    <span className="truncate flex-1 min-w-0">{cat.name}</span>
                    <span className="text-[10px] text-[var(--apple-label-tertiary)] tabular-nums shrink-0">
                      {cat.bookmarkCount}
                    </span>
                  </Link>
                )
              })}
              {domains.length === 0 && (
                <p className="px-2 py-2 text-[11px] text-[var(--apple-label-tertiary)]">
                  Sincroniza el vault en Capturar
                </p>
              )}
            </div>
          </div>
        </div>
      </div>

      <div className="mx-3 mb-3 pt-2 border-t border-[var(--apple-separator)] shrink-0">
        <NavLink
          item={{ href: '/novedades', label: 'Novedades', icon: Gift }}
          active={isActive(pathname, '/novedades')}
          layoutId="sidebar-whats-new-pill"
          onNavigate={onNavigate}
        />
        <p className="px-2 text-[10px] text-[var(--apple-label-tertiary)] tracking-[-0.01em]">
          Midor Studio · v0.1.9
        </p>
      </div>
    </>
  )
}

export default function Nav() {
  const pathname = usePathname()
  const [domains, setDomains] = useState<DomainItem[]>([])
  const [domainsOpen, setDomainsOpen] = useState(true)
  const [moreOpen, setMoreOpen] = useState(false)
  const [nodeCount, setNodeCount] = useState<number | null>(null)
  const [mobileOpen, setMobileOpen] = useState(false)
  const [displayName, setDisplayName] = useState<string | null>(null)

  useEffect(() => {
    fetch('/api/onboarding/status', { cache: 'no-store' })
      .then((r) => r.json())
      .then((d: { name?: string | null }) => setDisplayName(d.name ?? null))
      .catch(() => {})
    fetch('/api/stats')
      .then((r) => r.json())
      .then((d: { totalBookmarks?: number }) => {
        if (d.totalBookmarks !== undefined) setNodeCount(d.totalBookmarks)
      })
      .catch(() => {})

    fetch('/api/categories')
      .then((r) => r.json())
      .then((d: { categories: DomainItem[] }) => setDomains(d.categories ?? []))
      .catch(() => {})
  }, [pathname])

  const secondaryRouteActive = SECONDARY.some((i) => isActive(pathname, i.href))

  if (pathname === '/onboarding') return null

  const bodyProps = {
    pathname,
    domains,
    domainsOpen,
    setDomainsOpen,
    moreOpen: moreOpen || secondaryRouteActive,
    setMoreOpen,
    nodeCount,
    displayName,
  }

  return (
    <>
      <div className="md:hidden fixed top-0 left-0 right-0 z-40 h-12 glass-strong flex items-center px-3 gap-3 border-b border-[var(--apple-separator)]">
        <button
          type="button"
          onClick={() => setMobileOpen(true)}
          className="p-2 rounded-full text-[var(--apple-label-secondary)] hover:text-[var(--apple-label)] hover:bg-[var(--apple-fill)]"
          aria-label="Abrir menú"
        >
          <Menu size={18} strokeWidth={1.75} />
        </button>
        <Link href="/" className="font-semibold text-[var(--apple-label)] text-sm tracking-[-0.02em]">
          {displayName ? `Hola, ${displayName}` : 'Midor'}
        </Link>
        <span className="text-[10px] text-[var(--apple-label-tertiary)] ml-auto tabular-nums">
          {nodeCount != null ? `${nodeCount} nodos` : ''}
        </span>
      </div>

      {mobileOpen && (
        <div className="md:hidden fixed inset-0 z-50 flex">
          <div
            className="absolute inset-0 bg-black/40 backdrop-blur-sm"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="relative flex flex-col w-[min(300px,88vw)] h-full glass-strong shadow-2xl overflow-hidden">
            <button
              type="button"
              onClick={() => setMobileOpen(false)}
              className="absolute top-3 right-3 z-10 p-1.5 rounded-full text-[var(--apple-label-tertiary)] hover:text-[var(--apple-label)] hover:bg-[var(--apple-fill)]"
              aria-label="Cerrar"
            >
              <X size={16} strokeWidth={1.75} />
            </button>
            <SidebarBody {...bodyProps} onNavigate={() => setMobileOpen(false)} />
          </aside>
        </div>
      )}

      <aside
        className="midor-sidebar hidden md:flex flex-col glass-strong shrink-0 sticky top-0 h-screen overflow-hidden border-r border-[var(--apple-separator)]"
        style={{ width: '248px' }}
      >
        <SidebarBody {...bodyProps} />
      </aside>
    </>
  )
}
