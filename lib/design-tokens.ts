/**
 * Midor design tokens — Apple marketing / liquid glass (apple.com/macos).
 * CSS mirrors: app/globals.css :root
 */

export const MIDOR = {
  roles: {
    ask: '#bf5af2',
    askStrong: '#a855f7',
    study: '#30d158',
    studyStrong: '#28c84a',
    capture: '#0a84ff',
    captureStrong: '#0071e3',
    radar: '#ff9f0a',
    radarStrong: '#ff9f0a',
  },
  surface: {
    bg: '#000000',
    card: 'rgba(255, 255, 255, 0.08)',
    cardLight: 'rgba(255, 255, 255, 0.6)',
    border: 'rgba(255, 255, 255, 0.12)',
    borderLight: 'rgba(0, 0, 0, 0.06)',
    muted: 'rgba(235, 235, 245, 0.55)',
    sectionAlt: '#f5f5f7',
  },
  type: {
    h1: 'clamp(56px, 7vw, 72px)',
    subtitle: 'clamp(20px, 2.2vw, 24px)',
    body: '16px',
    trackingH1: '-0.02em',
    gray: '#86868b',
  },
  space: {
    1: 8,
    2: 16,
    3: 24,
    4: 32,
    5: 48,
    6: 64,
    7: 96,
    section: 'clamp(96px, 10vw, 140px)',
  },
  radius: {
    sm: 12,
    card: 20,
    xl: 24,
    hero: 28,
    pill: 9999,
  },
  apple: {
    blue: '#0a84ff',
    green: '#30d158',
    orange: '#ff9f0a',
    red: '#ff453a',
    purple: '#bf5af2',
    indigo: '#5e5ce6',
    teal: '#64d2ff',
    gray: '#86868b',
  },
  /** Same order as --midor-domain-* and universe AREA_PALETTE */
  domainPalette: [
    '#5e5ce6',
    '#bf5af2',
    '#ff375f',
    '#ff453a',
    '#ff9f0a',
    '#ffd60a',
    '#30d158',
    '#64d2ff',
    '#0a84ff',
    '#64d2ff',
    '#bf5af2',
    '#30d158',
    '#0a84ff',
    '#8e8e93',
    '#ff375f',
  ] as const,
} as const

/** Tailwind-oriented class bundles for primary product jobs */
export const midorClasses = {
  ask: {
    text: 'text-violet-400',
    border: 'border-violet-500/25',
    bgSoft: 'bg-violet-500/10',
    btn: 'bg-[var(--apple-purple)] hover:brightness-110 text-white',
  },
  study: {
    text: 'text-emerald-400',
    border: 'border-emerald-500/25',
    bgSoft: 'bg-emerald-500/10',
    btn: 'bg-[var(--apple-green)] hover:brightness-110 text-black',
  },
  capture: {
    text: 'text-[var(--apple-blue)]',
    border: 'border-[var(--apple-blue)]/25',
    bgSoft: 'bg-[var(--apple-blue)]/10',
    btn: 'bg-[var(--apple-blue)] hover:brightness-110 text-white',
  },
  radar: {
    text: 'text-amber-400',
    border: 'border-amber-500/25',
    bgSoft: 'bg-amber-500/10',
    btn: 'bg-[var(--apple-orange)] hover:brightness-110 text-black',
  },
} as const

export function colorForDomain(area: string | null | undefined): string {
  if (!area) return '#8e8e93'
  let h = 0
  for (let i = 0; i < area.length; i++) h = (h * 31 + area.charCodeAt(i)) >>> 0
  return MIDOR.domainPalette[h % MIDOR.domainPalette.length]
}
