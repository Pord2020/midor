/**
 * Semanario del Second Brain — estilo periódico.
 * 5–6 nodos destacados de la semana + narrativa, no "298 bookmarks".
 */
import prisma from '@/lib/db'
import { resolveAIClient } from '@/lib/ai-client'
import { getActiveModel } from '@/lib/settings'
import { parseEntities } from '@/lib/resource'

export interface DigestFeature {
  id: string
  title: string
  area: string | null
  sourceType: string
  summary: string
  sourceUrl: string | null
  author: string | null
  why: string
}

export interface DigestData {
  period: { start: string; end: string; nodeCount: number }
  headline: string
  lede: string
  features: DigestFeature[]
  domains: Array<{ name: string; count: number }>
  realAuthors: Array<{ name: string; handle: string | null; count: number }>
  aiSummary: string
  bookmarkIds: string[]
}

export async function generateDigest(days = 7): Promise<DigestData> {
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000)
  const until = new Date()

  const nodes = await prisma.bookmark.findMany({
    where: {
      OR: [
        { importedAt: { gte: since } },
        { updatedAt: { gte: since } },
      ],
      source: 'vault',
    },
    select: {
      id: true,
      title: true,
      text: true,
      area: true,
      sourceType: true,
      authorHandle: true,
      authorName: true,
      entities: true,
      vaultPath: true,
    },
    orderBy: { updatedAt: 'desc' },
    take: 80,
  })

  if (nodes.length === 0) {
    return {
      period: { start: since.toISOString(), end: until.toISOString(), nodeCount: 0 },
      headline: 'Semana en silencio',
      lede: 'No se indexaron nodos nuevos esta semana.',
      features: [],
      domains: [],
      realAuthors: [],
      aiSummary: 'Sin actividad en el vault este periodo.',
      bookmarkIds: [],
    }
  }

  // Domains (areas) — real taxonomy, not sourceType noise
  const domainCounts = new Map<string, number>()
  const authorCounts = new Map<string, { name: string; handle: string | null; count: number }>()

  for (const n of nodes) {
    if (n.area) domainCounts.set(n.area, (domainCounts.get(n.area) ?? 0) + 1)

    const name = n.authorName
    const handle = n.authorHandle
    // Skip domain-as-author bugs
    if (handle && handle.includes('-') && handle === handle.toLowerCase()) continue
    if (name && name.includes('-') && name === name.toLowerCase() && !name.startsWith('@')) continue
    if (!name && !handle) continue

    const key = handle || name || 'unknown'
    if (key === 'unknown' || key === 'YouTube') continue
    const prev = authorCounts.get(key) ?? { name: name || `@${handle}`, handle, count: 0 }
    authorCounts.set(key, { ...prev, count: prev.count + 1 })
  }

  const domains = Array.from(domainCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([name, count]) => ({ name, count }))

  const realAuthors = Array.from(authorCounts.values())
    .sort((a, b) => b.count - a.count)
    .slice(0, 8)

  // Pick 6 diverse feature candidates (prefer fuentes + conceptos)
  const candidates = [...nodes]
    .filter((n) => n.sourceType === 'fuente' || n.sourceType === 'concepto' || n.sourceType === 'insight')
    .slice(0, 24)

  const picked: typeof candidates = []
  const usedAreas = new Set<string>()
  for (const c of candidates) {
    if (picked.length >= 6) break
    const a = c.area ?? '_'
    if (usedAreas.has(a) && picked.length < 4) continue
    usedAreas.add(a)
    picked.push(c)
  }
  while (picked.length < 6 && candidates.length > picked.length) {
    const next = candidates.find((c) => !picked.includes(c))
    if (!next) break
    picked.push(next)
  }

  const catalog = picked.map((n, i) => {
    const meta = parseEntities(n.entities)
    return {
      i,
      id: n.id,
      title: n.title,
      area: n.area,
      type: n.sourceType,
      summary: n.text.slice(0, 220),
      sourceUrl: meta.sourceUrl,
      author: n.authorName || (n.authorHandle ? `@${n.authorHandle}` : null),
    }
  })

  let headline = `Lo que entró al cerebro · ${days} días`
  let lede = `${nodes.length} nodos tocados en ${domains.length} dominios.`
  let features: DigestFeature[] = catalog.map((c) => ({
    id: c.id,
    title: c.title ?? 'Sin título',
    area: c.area,
    sourceType: c.type,
    summary: c.summary,
    sourceUrl: c.sourceUrl,
    author: c.author,
    why: c.area ? `Dominio: ${c.area}` : 'Destacado de la semana',
  }))
  let aiSummary = lede

  try {
    const client = await resolveAIClient()
    const model = await getActiveModel()
    const prompt = `Eres el editor de un semanario personal (estilo periódico) sobre un Second Brain.

Periodo: últimos ${days} días
Nodos tocados: ${nodes.length}
Dominios: ${domains.map((d) => `${d.name} (${d.count})`).join(', ')}
Autores reales: ${realAuthors.map((a) => a.name).join(', ') || 'varios'}

Candidatos a portada (JSON):
${JSON.stringify(catalog)}

Devuelve SOLO un JSON:
{
  "headline": "titular corto estilo periódico",
  "lede": "párrafo de apertura (2-3 frases)",
  "features": [
    { "index": 0, "why": "por qué importa esta semana (1 frase)" }
  ],
  "aiSummary": "columna editorial 3-5 frases conectando temas"
}

Reglas: español; máximo 6 features; usa indices de candidatos; no digas "bookmarks"; habla de nodos, fuentes, conceptos.`

    const res = await client.createMessage({
      model,
      max_tokens: 1800,
      messages: [{ role: 'user', content: prompt }],
    })
    const text = res.text.trim().replace(/^```json\s*/i, '').replace(/```$/i, '').trim()
    const parsed = JSON.parse(text) as {
      headline?: string
      lede?: string
      features?: Array<{ index: number; why: string }>
      aiSummary?: string
    }
    if (parsed.headline) headline = parsed.headline
    if (parsed.lede) lede = parsed.lede
    if (parsed.aiSummary) aiSummary = parsed.aiSummary
    if (parsed.features?.length) {
      features = parsed.features
        .map((f) => {
          const c = catalog[f.index]
          if (!c) return null
          return {
            id: c.id,
            title: c.title ?? 'Sin título',
            area: c.area,
            sourceType: c.type,
            summary: c.summary,
            sourceUrl: c.sourceUrl,
            author: c.author,
            why: f.why,
          }
        })
        .filter(Boolean) as DigestFeature[]
    }
  } catch {
    /* keep fallbacks */
  }

  return {
    period: { start: since.toISOString(), end: until.toISOString(), nodeCount: nodes.length },
    headline,
    lede,
    features,
    domains,
    realAuthors,
    aiSummary,
    bookmarkIds: features.map((f) => f.id),
  }
}
