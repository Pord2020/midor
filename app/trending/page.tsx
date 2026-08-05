'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import {
  ArrowDown,
  ArrowUp,
  Loader2,
  Minus,
  TrendingUp,
  Users,
} from 'lucide-react'

interface TrendDomain {
  domain: string
  count: number
  prev: number
  trend: 'new' | 'up' | 'down' | 'stable'
}
interface TrendAuthor {
  name: string
  handle: string | null
  count: number
  origin: string | null
}
interface HotConcept {
  id: string
  title: string | null
  area: string | null
}

interface TrendData {
  period: { days: number; nodeCount: number; prevCount: number }
  topDomains: TrendDomain[]
  hotConcepts: HotConcept[]
  topAuthors: TrendAuthor[]
  activityByDay: Array<{ date: string; count: number }>
  composition: Array<{ type: string; count: number }>
}

function TrendIcon({ trend }: { trend: string }) {
  if (trend === 'new')
    return (
      <span className="text-[9px] font-bold text-emerald-400 px-1.5 py-0.5 rounded-full bg-emerald-500/10">
        NEW
      </span>
    )
  if (trend === 'up') return <ArrowUp size={11} className="text-emerald-400" />
  if (trend === 'down') return <ArrowDown size={11} className="text-zinc-600" />
  return <Minus size={11} className="text-zinc-700" />
}

export default function TrendingPage() {
  const [data, setData] = useState<TrendData | null>(null)
  const [period, setPeriod] = useState(30)

  useEffect(() => {
    fetch(`/api/trending?days=${period}`)
      .then((r) => r.json())
      .then((d: TrendData) => {
        setData(d)
      })
      .catch(() => setData(null))
  }, [period])

  const loading = !data || data.period.days !== period
  const maxDomain = data?.topDomains[0]?.count ?? 1

  return (
    <div className="midor-page max-w-5xl mx-auto space-y-8">
      <header className="midor-page-hero flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
        <div className="min-w-0">
          <p className="midor-section-label" style={{ color: 'var(--apple-orange)' }}>
            <TrendingUp size={14} strokeWidth={1.75} aria-hidden />
            Radar
          </p>
          <h1 className="midor-title">Tendencias del cerebro</h1>
          <p className="midor-subtitle">
            De qué se está hablando en tu vault — dominios y conceptos, no etiquetas basura
          </p>
        </div>
        <div className="flex gap-1.5 shrink-0">
          {([7, 14, 30, 90] as const).map((d) => (
            <button
              key={d}
              onClick={() => setPeriod(d)}
              className={`apple-btn text-sm ${
                period === d ? 'apple-btn-primary' : 'apple-btn-secondary'
              }`}
            >
              {d}d
            </button>
          ))}
        </div>
      </header>

      {loading || !data ? (
        <div className="flex justify-center py-24 text-zinc-500">
          <Loader2 className="animate-spin" />
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
            <div className="glass-card apple-lift-sm p-5">
              <div className="relative z-10">
                <p className="text-[11px] text-[var(--apple-label-tertiary)] uppercase tracking-[0.06em]">
                  Nodos activos
                </p>
                <p className="text-[28px] font-bold text-[var(--apple-label)] tracking-[-0.02em] tabular-nums">
                  {data.period.nodeCount}
                </p>
              </div>
            </div>
            <div className="glass-card apple-lift-sm p-5">
              <div className="relative z-10">
                <p className="text-[11px] text-[var(--apple-label-tertiary)] uppercase tracking-[0.06em]">
                  Dominios
                </p>
                <p className="text-[28px] font-bold text-[var(--apple-label)] tracking-[-0.02em] tabular-nums">
                  {data.topDomains.length}
                </p>
              </div>
            </div>
            <div className="glass-card apple-lift-sm p-5">
              <div className="relative z-10">
                <p className="text-[11px] text-[var(--apple-label-tertiary)] uppercase tracking-[0.06em]">
                  Voces reales
                </p>
                <p className="text-[28px] font-bold text-[var(--apple-label)] tracking-[-0.02em] tabular-nums">
                  {data.topAuthors.length}
                </p>
              </div>
            </div>
          </div>

          <section>
            <h2 className="text-sm font-semibold text-zinc-300 mb-3">
              Temas de los que se habla (dominios)
            </h2>
            <p className="text-[11px] text-zinc-600 mb-2">
              Click → estudiar en Feed · Explorar nodos del dominio
            </p>
            <div className="space-y-2">
              {data.topDomains.map((d) => (
                <div
                  key={d.domain}
                  className="flex items-center gap-3 glass-card apple-lift-sm px-4 py-3 group"
                >
                  <TrendIcon trend={d.trend} />
                  <Link
                    href={`/feed?area=${encodeURIComponent(d.domain)}`}
                    className="text-sm text-zinc-200 flex-1 truncate hover:text-amber-300 min-w-0"
                    title={`Estudiar dominio: ${d.domain}`}
                  >
                    {d.domain}
                  </Link>
                  <div className="w-24 h-1.5 rounded-full bg-zinc-800 overflow-hidden shrink-0">
                    <div
                      className="h-full rounded-full bg-amber-500/70"
                      style={{ width: `${(d.count / maxDomain) * 100}%` }}
                    />
                  </div>
                  <span className="text-xs text-zinc-500 tabular-nums w-6 text-right shrink-0">
                    {d.count}
                  </span>
                  <Link
                    href={`/bookmarks?q=${encodeURIComponent(d.domain)}&source=vault`}
                    className="text-[10px] text-zinc-600 hover:text-indigo-400 shrink-0 opacity-0 group-hover:opacity-100 transition-opacity"
                    title="Explorar nodos"
                  >
                    Explorar
                  </Link>
                </div>
              ))}
              {data.topDomains.length === 0 && (
                <p className="text-sm text-zinc-500">
                  Sin actividad de dominios en este periodo. Amplía a 90d o sincroniza el vault.
                </p>
              )}
            </div>
          </section>

          <div className="grid md:grid-cols-2 gap-8">
            <section>
              <h2 className="text-sm font-semibold text-zinc-300 mb-3">Conceptos calientes</h2>
              <div className="space-y-1">
                {data.hotConcepts.map((c) => (
                  <Link
                    key={c.id}
                    href={`/paths?seed=${c.id}`}
                    className="block px-3 py-2 rounded-lg hover:bg-zinc-900 border border-transparent hover:border-zinc-800"
                  >
                    <div className="text-sm text-zinc-200">{c.title}</div>
                    <div className="text-[11px] text-zinc-500">{c.area}</div>
                  </Link>
                ))}
                {data.hotConcepts.length === 0 && (
                  <p className="text-sm text-zinc-500">Sin conceptos recientes.</p>
                )}
              </div>
            </section>

            <section>
              <h2 className="text-sm font-semibold text-zinc-300 mb-3 flex items-center gap-1.5">
                <Users size={14} /> Autores y canales reales
              </h2>
              <div className="space-y-1">
                {data.topAuthors.map((a) => {
                  const profile =
                    a.handle &&
                    (a.origin === 'youtube'
                      ? `https://www.youtube.com/@${a.handle.replace(/^@/, '')}`
                      : `https://x.com/${a.handle.replace(/^@/, '')}`)
                  return (
                    <div
                      key={a.name}
                      className="flex items-center justify-between px-3 py-2 rounded-lg hover:bg-zinc-900"
                    >
                      {profile ? (
                        <a
                          href={profile}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-sm text-indigo-400 hover:underline"
                        >
                          {a.name}
                        </a>
                      ) : (
                        <span className="text-sm text-zinc-200">{a.name}</span>
                      )}
                      <span className="text-xs text-zinc-500">×{a.count}</span>
                    </div>
                  )
                })}
                {data.topAuthors.length === 0 && (
                  <p className="text-sm text-zinc-500">
                    No hay autores con handle real indexados aún. Re-sincroniza el vault (fix para speakers de YouTube y @ de X).
                  </p>
                )}
              </div>
            </section>
          </div>
        </>
      )}
    </div>
  )
}
