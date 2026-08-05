import { NextRequest, NextResponse } from 'next/server'
import prisma from '@/lib/db'

/**
 * Radar de tendencias del Second Brain.
 * Habla de DOMINIOS y CONCEPTOS, no de etiquetas basura ni sourceType (entidad/fuente).
 * Autores = personas/canales reales (speaker, @handle de X), nunca slugs de dominio.
 */
export async function GET(request: NextRequest): Promise<NextResponse> {
  const { searchParams } = new URL(request.url)
  const days = parseInt(searchParams.get('days') ?? '30', 10)
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000)
  const prevSince = new Date(since.getTime() - days * 24 * 60 * 60 * 1000)

  const [recent, prev] = await Promise.all([
    prisma.bookmark.findMany({
      where: {
        source: 'vault',
        OR: [{ importedAt: { gte: since } }, { updatedAt: { gte: since } }],
      },
      select: {
        id: true,
        title: true,
        area: true,
        sourceType: true,
        authorHandle: true,
        authorName: true,
        entities: true,
        importedAt: true,
        updatedAt: true,
      },
    }),
    prisma.bookmark.findMany({
      where: {
        source: 'vault',
        updatedAt: { gte: prevSince, lt: since },
      },
      select: { area: true, sourceType: true },
    }),
  ])

  // Domains (areas) — the real "topics being discussed"
  const domainNow = new Map<string, number>()
  const domainPrev = new Map<string, number>()
  for (const n of recent) {
    if (n.area) domainNow.set(n.area, (domainNow.get(n.area) ?? 0) + 1)
  }
  for (const n of prev) {
    if (n.area) domainPrev.set(n.area, (domainPrev.get(n.area) ?? 0) + 1)
  }

  const topDomains = Array.from(domainNow.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 12)
    .map(([domain, count]) => {
      const p = domainPrev.get(domain) ?? 0
      const trend = p === 0 ? 'new' : count > p * 1.3 ? 'up' : count < p * 0.7 ? 'down' : 'stable'
      return { domain, count, prev: p, trend }
    })

  // Concepts recently active (not fuentes as "topics")
  const concepts = recent
    .filter((n) => n.sourceType === 'concepto')
    .slice(0, 20)
    .map((n) => ({
      id: n.id,
      title: n.title,
      area: n.area,
    }))

  // Real authors only
  const authorMap = new Map<string, { name: string; handle: string | null; count: number; origin: string | null }>()
  for (const n of recent) {
    let handle = n.authorHandle
    let name = n.authorName
    // Reject domain slugs used as fake authors
    if (handle && looksLikeDomainSlug(handle)) handle = null
    if (name && looksLikeDomainSlug(name)) name = null
    if (!handle && !name) continue
    if (name === 'YouTube') continue

    const key = (handle || name)!.toLowerCase()
    const prevA = authorMap.get(key) ?? {
      name: name || `@${handle}`,
      handle,
      count: 0,
      origin: null,
    }
    let origin: string | null = null
    try {
      if (n.entities) origin = (JSON.parse(n.entities) as { origin?: string }).origin ?? null
    } catch { /* */ }
    authorMap.set(key, {
      ...prevA,
      count: prevA.count + 1,
      origin: origin || prevA.origin,
    })
  }

  const topAuthors = Array.from(authorMap.values())
    .sort((a, b) => b.count - a.count)
    .slice(0, 12)

  // Activity by day
  const dayBuckets = new Map<string, number>()
  for (const b of recent) {
    const day = new Date(b.updatedAt ?? b.importedAt).toISOString().slice(0, 10)
    dayBuckets.set(day, (dayBuckets.get(day) ?? 0) + 1)
  }
  const activityByDay = Array.from(dayBuckets.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, count]) => ({ date, count }))

  // Composition of node types (for transparency, not as "trends")
  const typeCounts = new Map<string, number>()
  for (const n of recent) {
    typeCounts.set(n.sourceType, (typeCounts.get(n.sourceType) ?? 0) + 1)
  }

  return NextResponse.json({
    period: {
      days,
      since: since.toISOString(),
      nodeCount: recent.length,
      prevCount: prev.length,
    },
    topDomains,
    hotConcepts: concepts,
    topAuthors,
    activityByDay,
    composition: Array.from(typeCounts.entries()).map(([type, count]) => ({ type, count })),
  })
}

function looksLikeDomainSlug(s: string): boolean {
  if (s.includes('-') && s === s.toLowerCase() && !s.startsWith('@')) return true
  return ['concepto', 'entidad', 'fuente', 'moc', 'insight', 'vault'].includes(s.toLowerCase())
}
