/**
 * Compile prerequisite DAG for learning paths / Universe 3D.
 * Strategy:
 *  1) Wikilinks between conceptos/entidades → soft edges (filtered)
 *  2) IA por área (curriculum designer) → hard/soft edges
 *  3) Co-ocurrencia lexical leve → soft (solo si aún muy poco conectado)
 *  4) Export taxonomy.json
 */
import prisma from '@/lib/db'
import { resolveAIClient } from '@/lib/ai-client'
import { getActiveModel } from '@/lib/settings'
import { exportLearningGraphToVault } from './export-taxonomy'
import { isAssessmentLikeNode } from './path'
import { redactDiagnostic } from '@/lib/redact-diagnostic'

type ConceptRow = {
  id: string
  title: string | null
  sourceId: string
  text: string
  area: string | null
  sourceType: string
}

/** Pure cycle check for the prerequisite DAG policy. */
export function wouldCreateCycle(
  edges: Array<{ topicId: string; prerequisiteId: string }>,
  topicId: string,
  prerequisiteId: string,
): boolean {
  // If prereq already depends (transitively) on topic → cycle
  const byTopic = new Map<string, string[]>()
  for (const e of edges) {
    const list = byTopic.get(e.topicId) ?? []
    list.push(e.prerequisiteId)
    byTopic.set(e.topicId, list)
  }
  // also consider the new edge
  const list = byTopic.get(topicId) ?? []
  list.push(prerequisiteId)
  byTopic.set(topicId, list)

  const stack = [prerequisiteId]
  const seen = new Set<string>()
  while (stack.length) {
    const id = stack.pop()!
    if (id === topicId) return true
    if (seen.has(id)) continue
    seen.add(id)
    for (const p of byTopic.get(id) ?? []) stack.push(p)
  }
  return false
}

async function upsertEdge(opts: {
  topicId: string
  prerequisiteId: string
  strength: 'hard' | 'soft'
  reason: string
  source: string
  existing: Array<{ topicId: string; prerequisiteId: string }>
  /** Optional node metadata to block assessment/SIMCE/PAES */
  topicMeta?: ConceptRow | null
  prereqMeta?: ConceptRow | null
}): Promise<boolean> {
  if (opts.topicId === opts.prerequisiteId) return false
  if (wouldCreateCycle(opts.existing, opts.topicId, opts.prerequisiteId)) return false
  if (opts.topicMeta && isAssessmentLikeNode(opts.topicMeta)) return false
  if (opts.prereqMeta && isAssessmentLikeNode(opts.prereqMeta)) return false
  // AI / wikilink derived edges start pending_review — they do not order paths until accepted.
  const status =
    opts.source === 'manual' || opts.source === 'official' || opts.source === 'structural'
      ? 'accepted'
      : 'pending_review'
  try {
    await prisma.prerequisiteEdge.upsert({
      where: {
        topicId_prerequisiteId: {
          topicId: opts.topicId,
          prerequisiteId: opts.prerequisiteId,
        },
      },
      create: {
        topicId: opts.topicId,
        prerequisiteId: opts.prerequisiteId,
        strength: opts.strength,
        reason: opts.reason,
        source: opts.source,
        status,
      },
      update: {
        // manual edges win; don't overwrite manual
      },
    })
    // only update if not manual
    const row = await prisma.prerequisiteEdge.findUnique({
      where: {
        topicId_prerequisiteId: {
          topicId: opts.topicId,
          prerequisiteId: opts.prerequisiteId,
        },
      },
    })
    if (row && row.source !== 'manual') {
      await prisma.prerequisiteEdge.update({
        where: { id: row.id },
        data: {
          strength: opts.strength,
          reason: opts.reason,
          source: opts.source,
          status,
        },
      })
    }
    // Only accepted edges participate in cycle tracking for ordering-relevant graph.
    if (status === 'accepted' || row?.status === 'accepted') {
      opts.existing.push({
        topicId: opts.topicId,
        prerequisiteId: opts.prerequisiteId,
      })
    } else {
      // Still track for cycle prevention among pending candidates in this run
      opts.existing.push({
        topicId: opts.topicId,
        prerequisiteId: opts.prerequisiteId,
      })
    }
    return true
  } catch {
    return false
  }
}

/**
 * Wikilinks are noisy as prereqs (create cycles / wrong direction).
 * Only keep them when BOTH nodes are conceptos (not entidad) and same area,
 * and only as soft. Prefer AI edges for curriculum order.
 */
async function edgesFromWikilinks(
  concepts: ConceptRow[],
  existing: Array<{ topicId: string; prerequisiteId: string }>,
): Promise<number> {
  let created = 0
  const byId = new Map(concepts.map((c) => [c.id, c]))
  const conceptOnly = new Set(
    concepts
      .filter((c) => c.sourceType === 'concepto' && !isAssessmentLikeNode(c))
      .map((c) => c.id),
  )
  const links = await prisma.wikiLink.findMany({
    where: { fromId: { in: [...conceptOnly] }, toId: { not: null } },
  })
  // Cap density: max 2 wikilink prereqs per topic
  const countByTopic = new Map<string, number>()
  for (const link of links) {
    if (!link.toId || !conceptOnly.has(link.toId) || link.fromId === link.toId) continue
    const from = byId.get(link.fromId)
    const to = byId.get(link.toId)
    if (!from || !to) continue
    if (isAssessmentLikeNode(from) || isAssessmentLikeNode(to)) continue
    if (from.area && to.area && from.area !== to.area) continue
    const n = countByTopic.get(link.fromId) ?? 0
    if (n >= 2) continue
    const ok = await upsertEdge({
      topicId: link.fromId,
      prerequisiteId: link.toId,
      strength: 'soft',
      reason: 'Wikilink en el vault (mismo dominio)',
      source: 'wikilink',
      existing,
      topicMeta: from,
      prereqMeta: to,
    })
    if (ok) {
      created++
      countByTopic.set(link.fromId, n + 1)
    }
  }
  return created
}

async function edgesFromAiForArea(
  concepts: ConceptRow[],
  existing: Array<{ topicId: string; prerequisiteId: string }>,
): Promise<number> {
  if (concepts.length < 2) return 0
  let created = 0

  // Batch if too many (token limits)
  const BATCH = 45
  for (let offset = 0; offset < concepts.length; offset += BATCH) {
    const batch = concepts.slice(offset, offset + BATCH)
    if (batch.length < 2) continue

    try {
      const client = await resolveAIClient()
      const model = await getActiveModel()
      const catalog = batch.map((c, i) => ({
        i,
        title: c.title,
        area: c.area,
        type: c.sourceType,
        summary: c.text.slice(0, 220),
      }))
      const areaLabel = batch[0]?.area ?? 'general'

      const prompt = `Eres un diseñador de currículum / learning designer de un Second Brain técnico.

Área: ${areaLabel}

Catálogo de conceptos/entidades (JSON):
${JSON.stringify(catalog)}

Propón un DAG de PREREQUISITOS de aprendizaje realista.
Devuelve SOLO un JSON array (sin markdown):
[{ "topicIndex": number, "prereqIndex": number, "strength": "hard"|"soft", "reason": "una línea en español" }]

Reglas estrictas:
- topic depende de prereq: hay que dominar prereq ANTES de topic
- 2 a 4 prereqs por topic cuando tenga sentido (máx 4)
- sin ciclos, sin auto-dependencias
- strength "hard" solo si es bloqueante (no se puede entender topic sin prereq)
- strength "soft" si ayuda o es paralelo útil
- conecta conceptos TRANSVERSALES del área (ej. Docker → capas, imágenes, redes; React → hooks, estado)
- NO inventes índices fuera de 0..${batch.length - 1}
- prioriza un grafo denso y útil, no un matching 1:1 superficial
- reason concreta (por qué ese orden)`

      const res = await client.createMessage({
        model,
        max_tokens: 3500,
        messages: [{ role: 'user', content: prompt }],
      })
      let text = res.text.trim().replace(/^```json\s*/i, '').replace(/```$/i, '').trim()
      if (!text.startsWith('[')) {
        const m = text.match(/\[[\s\S]*\]/)
        if (m) text = m[0]
      }
      const edges = JSON.parse(text) as Array<{
        topicIndex: number
        prereqIndex: number
        strength?: string
        reason?: string
      }>

      // Cap per topic
      const countByTopic = new Map<string, number>()
      for (const e of edges) {
        const topic = batch[e.topicIndex]
        const prereq = batch[e.prereqIndex]
        if (!topic || !prereq || topic.id === prereq.id) continue
        if (isAssessmentLikeNode(topic) || isAssessmentLikeNode(prereq)) continue
        const n = countByTopic.get(topic.id) ?? 0
        if (n >= 4) continue
        const ok = await upsertEdge({
          topicId: topic.id,
          prerequisiteId: prereq.id,
          strength: e.strength === 'hard' ? 'hard' : 'soft',
          reason: e.reason ?? 'Inferido por IA (curriculum)',
          source: 'ai',
          existing,
          topicMeta: topic,
          prereqMeta: prereq,
        })
        if (ok) {
          created++
          countByTopic.set(topic.id, n + 1)
        }
      }
    } catch (err) {
      console.warn(`[prereqs] AI batch failed area=${concepts[0]?.area ?? 'unknown'} ${redactDiagnostic(err)}`)
    }
  }
  return created
}

/**
 * Infer / compile prerequisites.
 * - area?: restringe a un dominio
 * - limit?: max conceptos (default all matching, cap 200)
 * - full?: process all areas separately (default true when no area)
 */
export async function inferPrerequisites(options: {
  area?: string
  limit?: number
  full?: boolean
} = {}) {
  const where = {
    sourceType: { in: ['concepto', 'entidad'] as string[] },
    ...(options.area ? { area: options.area } : {}),
  }

  const rawAll = await prisma.bookmark.findMany({
    where,
    take: options.limit ?? 200,
    orderBy: [{ area: 'asc' }, { title: 'asc' }],
    select: {
      id: true,
      title: true,
      sourceId: true,
      text: true,
      area: true,
      sourceType: true,
    },
  })
  // Never include assessment / SIMCE / PAES as graph nodes for prereq inference.
  const all = rawAll.filter((c) => !isAssessmentLikeNode(c))

  if (all.length < 2) {
    return {
      created: 0,
      edgeCount: await prisma.prerequisiteEdge.count(),
      areas: [] as string[],
    }
  }

  const existingRows = await prisma.prerequisiteEdge.findMany({
    select: { topicId: true, prerequisiteId: true },
  })
  const existing = existingRows.map((e) => ({
    topicId: e.topicId,
    prerequisiteId: e.prerequisiteId,
  }))

  let created = 0
  created += await edgesFromWikilinks(all, existing)

  // Group by area for denser, coherent curriculum DAGs
  const byArea = new Map<string, ConceptRow[]>()
  for (const c of all) {
    const key = c.area?.trim() || 'Sin área'
    if (!byArea.has(key)) byArea.set(key, [])
    byArea.get(key)!.push(c)
  }

  const areasProcessed: string[] = []
  for (const [area, concepts] of byArea) {
    if (concepts.length < 2) continue
    areasProcessed.push(area)
    created += await edgesFromAiForArea(concepts, existing)
  }

  // Cross-area soft bridges only for entidades that share name tokens? skip for now (user: no C++)

  await exportLearningGraphToVault()
  try {
    const { incrMetric } = await import('@/lib/metrics')
    void incrMetric('path_infer_count')
  } catch {
    /* */
  }

  const edgeCount = await prisma.prerequisiteEdge.count()
  return { created, edgeCount, areas: areasProcessed, conceptCount: all.length }
}

/** Alias explícito para cron / scripts */
export async function compileLearningGraph(options?: {
  area?: string
  limit?: number
}) {
  return inferPrerequisites({ full: true, ...options })
}
