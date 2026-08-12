export const dynamic = 'force-dynamic'

import Link from 'next/link'
import {
  ArrowRight,
  Brain,
  MessageSquare,
  Upload,
  AlertCircle,
} from 'lucide-react'
import prisma from '@/lib/db'
import NoteCard from '@/components/note-card'
import HomeCapsuleNav from '@/components/home-capsule-nav'
import ScrollReveal from '@/components/scroll-reveal'
import type { BookmarkWithMedia } from '@/lib/types'

async function getCockpitData() {
  try {
    const { getMetrics } = await import('@/lib/metrics')
    const [totalNodes, pending, recent, domains, needsSync, lastSync, metrics] =
      await Promise.all([
        prisma.bookmark.count({ where: { source: 'vault' } }),
        prisma.bookmark.count({
          where: {
            source: 'vault',
            OR: [{ status: 'por procesar' }, { status: 'por ver' }],
          },
        }),
        prisma.bookmark.findMany({
          where: { source: 'vault' },
          take: 6,
          orderBy: { updatedAt: 'desc' },
          select: {
            id: true,
            sourceId: true,
            sourceType: true,
            title: true,
            content: true,
            text: true,
            authorHandle: true,
            authorName: true,
            tweetCreatedAt: true,
            importedAt: true,
            area: true,
            vaultPath: true,
            status: true,
            entities: true,
            mediaItems: {
              select: { id: true, type: true, url: true, thumbnailUrl: true },
            },
            categories: {
              include: {
                category: {
                  select: { id: true, name: true, slug: true, color: true },
                },
              },
            },
          },
        }),
        prisma.category.findMany({
          include: { _count: { select: { bookmarks: true } } },
          orderBy: { bookmarks: { _count: 'desc' } },
          take: 8,
        }),
        prisma.setting.findUnique({ where: { key: 'needsSync' } }),
        prisma.setting.findUnique({ where: { key: 'lastVaultSync' } }),
        getMetrics(),
      ])

    const recentNodes: BookmarkWithMedia[] = recent.map((b) => ({
      id: b.id,
      sourceId: b.sourceId,
      sourceType: b.sourceType,
      title: b.title,
      content: b.content,
      text: b.text,
      authorHandle: b.authorHandle,
      authorName: b.authorName,
      tweetCreatedAt: b.tweetCreatedAt?.toISOString() ?? null,
      importedAt: b.importedAt.toISOString(),
      area: b.area,
      vaultPath: b.vaultPath,
      status: b.status,
      entities: b.entities,
      mediaItems: b.mediaItems,
      categories: b.categories.map((bc) => ({
        id: bc.category.id,
        name: bc.category.name,
        slug: bc.category.slug,
        color: bc.category.color,
        confidence: null,
      })),
    }))

    return {
      totalNodes,
      pending,
      recentNodes,
      domains: domains.map((d) => ({
        name: d.name,
        slug: d.slug,
        color: d.color,
        count: d._count.bookmarks,
      })),
      needsSync: needsSync?.value === '1',
      lastSync: lastSync?.value ?? null,
      metrics,
    }
  } catch {
    return {
      totalNodes: 0,
      pending: 0,
      recentNodes: [] as BookmarkWithMedia[],
      domains: [] as { name: string; slug: string; color: string; count: number }[],
      needsSync: false,
      lastSync: null as string | null,
      metrics: {} as Record<string, number>,
    }
  }
}

function formatSync(iso: string | null): string {
  if (!iso) return 'Nunca'
  try {
    return new Date(iso).toLocaleString('es', {
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    })
  } catch {
    return iso
  }
}

export default async function DashboardPage() {
  const data = await getCockpitData()
  const hasMetrics = !!(
    data.metrics.ask_count ||
    data.metrics.sync_count ||
    data.metrics.ingest_count ||
    data.metrics.feed_deepen_count
  )

  if (data.totalNodes === 0) {
    return (
      <div className="home-apple min-h-screen flex items-center justify-center">
        <ScrollReveal className="text-center max-w-md mx-auto glass-card p-8 md:p-10" style={{ borderRadius: 'var(--radius-hero)' }}>
          <div className="relative z-10">
            <div
              className="flex items-center justify-center w-20 h-20 mx-auto mb-6 shadow-[0_8px_32px_rgba(10,132,255,0.35)]"
              style={{
                borderRadius: 'var(--radius-hero)',
                background: 'linear-gradient(135deg, var(--apple-blue), var(--apple-indigo))',
              }}
            >
              <Brain size={34} className="text-[var(--apple-label)] opacity-95" strokeWidth={1.5} />
            </div>
            <h2 className="midor-title text-[clamp(32px,5vw,40px)] mb-4">Second Brain vacío en el índice</h2>
            <p className="midor-subtitle mx-auto mb-8">
              Sincroniza tu vault Obsidian para indexar conceptos, entidades y fuentes. Después
              podrás preguntar, estudiar y armar rutas.
            </p>
            <div className="flex flex-col sm:flex-row gap-3 justify-center">
              <Link href="/import" className="apple-btn apple-btn-primary">
                <Upload size={15} strokeWidth={1.75} />
                Sincronizar vault
              </Link>
              <Link href="/settings" className="apple-btn apple-btn-secondary">
                Configurar proveedor de IA
              </Link>
            </div>
            <ol className="mt-10 text-left midor-body text-[13px] text-[var(--apple-label-tertiary)] space-y-2 max-w-xs mx-auto">
              <li>1. Capturar → Sync vault</li>
              <li>2. Preguntar algo de ejemplo</li>
              <li>3. Abrir el Feed de estudio</li>
            </ol>
          </div>
        </ScrollReveal>
      </div>
    )
  }

  return (
    <div className="home-apple">
      {/* Sticky floating capsule */}
      <div className="apple-capsule-wrap pt-3 md:pt-4">
        <HomeCapsuleNav />
      </div>

      {/* ── Hero ─────────────────────────────────────────────────────────── */}
      <section className="apple-section apple-section--tight">
        <div className="apple-section-inner">
          <ScrollReveal className="text-center md:text-left max-w-4xl mx-auto md:mx-0">
            <p className="midor-section-label mb-4">Midor · Second Brain</p>
            <h1 className="midor-title mb-6">Tu cerebro, listo para usar</h1>
            <p className="midor-subtitle mx-auto md:mx-0">
              <span className="text-[var(--apple-label)] font-semibold tabular-nums">
                {data.totalNodes.toLocaleString()}
              </span>{' '}
              nodos indexados
              {data.pending > 0 && (
                <span className="text-[var(--apple-orange)]"> · {data.pending} por procesar</span>
              )}
              <span className="text-[var(--apple-label-tertiary)]">
                {' '}
                · sync {formatSync(data.lastSync)}
              </span>
            </p>
          </ScrollReveal>

          {data.needsSync && (
            <ScrollReveal delay={80} className="mt-10 max-w-3xl mx-auto md:mx-0">
              <div className="glass-card apple-lift flex items-start gap-3 px-5 py-4">
                <div className="relative z-10 flex items-start gap-3 w-full">
                  <AlertCircle
                    size={18}
                    className="text-[var(--apple-orange)] shrink-0 mt-0.5"
                    strokeWidth={1.75}
                  />
                  <div className="flex-1 min-w-0">
                    <p className="text-[15px] text-[var(--apple-label)] font-medium tracking-[-0.01em]">
                      El índice puede estar desactualizado
                    </p>
                    <p className="midor-body text-[13px] mt-1">
                      Hay capturas nuevas en el vault. Sincroniza para que Ask y el Feed las vean.
                    </p>
                  </div>
                  <Link
                    href="/import"
                    className="apple-btn apple-btn-primary shrink-0 text-xs py-1.5 px-3"
                  >
                    Sync ahora
                  </Link>
                </div>
              </div>
            </ScrollReveal>
          )}
        </div>
      </section>

      {/* ── Primary jobs ─────────────────────────────────────────────────── */}
      <section className="apple-section apple-section--alt">
        <div className="apple-section-inner">
          <div className="grid sm:grid-cols-3 gap-6">
            <ScrollReveal delay={0}>
              <Link href="/ask" className="ai-border group block p-6 h-full">
                <div className="w-11 h-11 rounded-[var(--radius-sm)] bg-[var(--apple-purple)]/15 flex items-center justify-center mb-5">
                  <MessageSquare className="text-[var(--apple-purple)]" size={22} strokeWidth={1.75} />
                </div>
                <h2 className="text-[17px] font-semibold text-[var(--apple-label)] tracking-[-0.02em]">
                  Preguntar
                </h2>
                <p className="midor-body text-[15px] mt-2 leading-relaxed">
                  Consulta tu vault con el proveedor de IA activo y citas a nodos reales
                </p>
              </Link>
            </ScrollReveal>

            <ScrollReveal delay={120}>
              <Link href="/feed" className="ai-border group block p-6 h-full">
                <div className="w-11 h-11 rounded-[var(--radius-sm)] bg-[var(--apple-green)]/15 flex items-center justify-center mb-5">
                  <Brain className="text-[var(--apple-green)]" size={22} strokeWidth={1.75} />
                </div>
                <h2 className="text-[17px] font-semibold text-[var(--apple-label)] tracking-[-0.02em]">
                  Feed de estudio
                </h2>
                <p className="midor-body text-[15px] mt-2 leading-relaxed">
                  Elige qué estudiar hoy — no son flashcards
                </p>
              </Link>
            </ScrollReveal>

            <ScrollReveal delay={240}>
              <Link href="/import" className="glass-card apple-lift group block p-6 h-full">
                <div className="relative z-10">
                  <div className="w-11 h-11 rounded-[var(--radius-sm)] bg-[var(--apple-blue)]/15 flex items-center justify-center mb-5">
                    <Upload className="text-[var(--apple-blue)]" size={22} strokeWidth={1.75} />
                  </div>
                  <h2 className="text-[17px] font-semibold text-[var(--apple-label)] tracking-[-0.02em]">
                    Capturar / Sync
                  </h2>
                  <p className="midor-body text-[15px] mt-2 leading-relaxed">
                    URLs al vault e índice fresco
                  </p>
                </div>
              </Link>
            </ScrollReveal>
          </div>
        </div>
      </section>

      {/* ── Activity stats ───────────────────────────────────────────────── */}
      {hasMetrics && (
        <section className="apple-section">
          <div className="apple-section-inner">
            <ScrollReveal>
              <section className="glass-card apple-lift px-6 py-6 md:px-8 md:py-7">
                <div className="relative z-10">
                  <p className="midor-section-label mb-4">Actividad del cerebro</p>
                  <div className="flex flex-wrap gap-x-8 gap-y-3 text-[15px]">
                    <span className="text-[var(--apple-label-secondary)]">
                      <span className="text-[var(--apple-label)] font-semibold tabular-nums text-[20px] tracking-[-0.02em]">
                        {data.metrics.ask_count ?? 0}
                      </span>{' '}
                      preguntas
                    </span>
                    <span className="text-[var(--apple-label-secondary)]">
                      <span className="text-[var(--apple-label)] font-semibold tabular-nums text-[20px] tracking-[-0.02em]">
                        {data.metrics.sync_count ?? 0}
                      </span>{' '}
                      syncs
                    </span>
                    <span className="text-[var(--apple-label-secondary)]">
                      <span className="text-[var(--apple-label)] font-semibold tabular-nums text-[20px] tracking-[-0.02em]">
                        {data.metrics.ingest_count ?? 0}
                      </span>{' '}
                      capturas
                    </span>
                    <span className="text-[var(--apple-label-secondary)]">
                      <span className="text-[var(--apple-label)] font-semibold tabular-nums text-[20px] tracking-[-0.02em]">
                        {data.metrics.feed_deepen_count ?? 0}
                      </span>{' '}
                      profundizados
                    </span>
                    {(data.metrics.path_infer_count ?? 0) > 0 && (
                      <span className="text-[var(--apple-label-secondary)]">
                        <span className="text-[var(--apple-label)] font-semibold tabular-nums text-[20px] tracking-[-0.02em]">
                          {data.metrics.path_infer_count}
                        </span>{' '}
                        rutas IA
                      </span>
                    )}
                  </div>
                </div>
              </section>
            </ScrollReveal>
          </div>
        </section>
      )}

      {/* ── Dominios activos ─────────────────────────────────────────────── */}
      {data.domains.length > 0 && (
        <section className={`apple-section${hasMetrics ? ' apple-section--alt' : ''}`}>
          <div className="apple-section-inner">
            <ScrollReveal className="flex items-end justify-between gap-4 mb-8">
              <h2 className="midor-section-heading">Dominios activos</h2>
              <Link
                href="/bookmarks"
                className="text-[15px] text-[var(--apple-blue)] hover:underline flex items-center gap-1 font-medium shrink-0 mb-1"
              >
                Explorar nodos <ArrowRight size={14} strokeWidth={2} />
              </Link>
            </ScrollReveal>
            <div className="flex flex-wrap gap-3">
              {data.domains.map((d, i) => (
                <ScrollReveal key={d.slug} delay={i * 100}>
                  <Link
                    href={`/categories/${d.slug}`}
                    className="inline-flex items-center gap-2.5 px-4 py-2.5 rounded-full glass-thin text-[15px] apple-lift"
                  >
                    <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: d.color }} />
                    <span className="text-[var(--apple-label)] font-medium tracking-[-0.01em]">
                      {d.name}
                    </span>
                    <span className="text-[var(--apple-label-tertiary)] tabular-nums text-[13px]">
                      {d.count}
                    </span>
                  </Link>
                </ScrollReveal>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* ── Recién tocados ───────────────────────────────────────────────── */}
      {data.recentNodes.length > 0 && (
        <section
          className={`apple-section${
            hasMetrics || data.domains.length === 0 ? '' : ' apple-section--alt'
          }`}
        >
          <div className="apple-section-inner">
            <ScrollReveal className="mb-8">
              <h2 className="midor-section-heading">Recién tocados en el índice</h2>
            </ScrollReveal>
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-6">
              {data.recentNodes.map((n, i) => (
                <ScrollReveal key={n.id} delay={i * 120} className="h-full">
                  <NoteCard bookmark={n} compact />
                </ScrollReveal>
              ))}
            </div>
          </div>
        </section>
      )}
    </div>
  )
}
