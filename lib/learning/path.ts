import prisma from '@/lib/db'

export type PathStep = {
  step: number
  id: string
  title: string | null
  text: string
  area: string | null
  sourceType: string
  sourceId: string
  vaultPath: string | null
  isTarget: boolean
  strength?: string | null
  reason?: string | null
}

/** Assessment / SIMCE / PAES never act as curricular prerequisites. */
export function isAssessmentNode(n: {
  sourceType?: string | null
  sourceId?: string | null
  title?: string | null
  text?: string | null
}): boolean {
  const type = (n.sourceType ?? '').toLowerCase()
  if (type === 'assessment' || type === 'evaluacion' || type === 'evaluación') return true
  const blob = `${n.sourceId ?? ''} ${n.title ?? ''} ${n.text ?? ''}`.toLowerCase()
  return /\bsimce\b|\bpaes\b|\bassessment\b|evaluaci[oó]n\s+estandarizada/.test(blob)
}

/** Alias used by prereqs / call sites. */
export const isAssessmentLikeNode = isAssessmentNode

/**
 * Ordered learning path: foundations → seed.
 * Uses longest-path levels on the prereq DAG; tolerates residual cycles.
 * Policy:
 * - only `accepted` edges order the path
 * - `rejected` and `pending_review` never order
 * - assessment / SIMCE / PAES nodes never act as prerequisites
 */
export async function buildLearningPath(seedId: string): Promise<PathStep[]> {
  const edges = await prisma.prerequisiteEdge.findMany({
    where: { status: 'accepted' },
  })
  const bookmarkMeta = await prisma.bookmark.findMany({
    select: { id: true, sourceType: true, sourceId: true, title: true, text: true },
  })
  const byIdMeta = new Map(bookmarkMeta.map((b) => [b.id, b]))

  // topic depends on prereq — only accepted, non-assessment edges
  const prereqsOf = new Map<string, string[]>()
  const edgeMeta = new Map<string, { strength: string; reason: string | null }>()
  for (const e of edges) {
    if (e.topicId === e.prerequisiteId) continue
    const prereqNode = byIdMeta.get(e.prerequisiteId)
    if (prereqNode && isAssessmentNode(prereqNode)) continue
    const topicNode = byIdMeta.get(e.topicId)
    if (topicNode && isAssessmentNode(topicNode) && e.topicId !== seedId) continue
    const list = prereqsOf.get(e.topicId) ?? []
    list.push(e.prerequisiteId)
    prereqsOf.set(e.topicId, list)
    edgeMeta.set(`${e.topicId}→${e.prerequisiteId}`, {
      strength: e.strength,
      reason: e.reason,
    })
  }

  // Collect ancestors of seed (all prereqs transitive)
  const needed = new Set<string>([seedId])
  const stack = [seedId]
  while (stack.length) {
    const id = stack.pop()!
    for (const p of prereqsOf.get(id) ?? []) {
      if (!needed.has(p)) {
        needed.add(p)
        stack.push(p)
      }
    }
  }

  // Level = 1 + max(level of prereqs in subgraph); break cycles with visited stack
  const level = new Map<string, number>()
  const visiting = new Set<string>()

  function levelOf(id: string): number {
    if (level.has(id)) return level.get(id)!
    if (visiting.has(id)) return 0 // cycle: treat as foundation
    visiting.add(id)
    const prereqs = (prereqsOf.get(id) ?? []).filter((p) => needed.has(p))
    let maxP = -1
    for (const p of prereqs) {
      maxP = Math.max(maxP, levelOf(p))
    }
    visiting.delete(id)
    const lv = maxP + 1
    level.set(id, lv)
    return lv
  }

  for (const id of needed) levelOf(id)

  const ordered = [...needed].sort((a, b) => {
    const la = level.get(a) ?? 0
    const lb = level.get(b) ?? 0
    if (la !== lb) return la - lb
    // seed last within same level
    if (a === seedId) return 1
    if (b === seedId) return -1
    return a.localeCompare(b)
  })

  const bookmarks = await prisma.bookmark.findMany({
    where: { id: { in: ordered } },
    select: {
      id: true,
      title: true,
      text: true,
      area: true,
      sourceType: true,
      sourceId: true,
      vaultPath: true,
    },
  })
  const byId = new Map(bookmarks.map((b) => [b.id, b]))

  const steps: PathStep[] = []
  for (let i = 0; i < ordered.length; i++) {
    const id = ordered[i]!
    const b = byId.get(id)
    if (!b) continue
    // Never include assessment nodes as ordered foundations (seed alone ok if user picked it)
    if (isAssessmentNode(b) && id !== seedId) continue
    const meta = edgeMeta.get(`${seedId}→${id}`)
    steps.push({
      step: steps.length + 1,
      id: b.id,
      title: b.title,
      text: b.text,
      area: b.area,
      sourceType: b.sourceType,
      sourceId: b.sourceId,
      vaultPath: b.vaultPath,
      isTarget: id === seedId,
      strength: meta?.strength ?? null,
      reason: meta?.reason ?? null,
    })
  }
  return steps
}

/** Immediate prereqs + unlocks + full ordered path for Universe panel. */
export async function getNodeLearningContext(nodeId: string) {
  const [directPrereqs, directUnlocks, path] = await Promise.all([
    prisma.prerequisiteEdge.findMany({
      where: { topicId: nodeId, status: 'accepted' },
      include: {
        prerequisite: {
          select: {
            id: true,
            title: true,
            text: true,
            area: true,
            sourceType: true,
          },
        },
      },
      orderBy: [{ strength: 'asc' }, { reason: 'asc' }],
    }),
    prisma.prerequisiteEdge.findMany({
      where: { prerequisiteId: nodeId, status: 'accepted' },
      include: {
        topic: {
          select: {
            id: true,
            title: true,
            text: true,
            area: true,
            sourceType: true,
          },
        },
      },
    }),
    buildLearningPath(nodeId),
  ])

  return {
    path,
    prerequisites: directPrereqs
      .filter((e) => !isAssessmentNode(e.prerequisite))
      .map((e) => ({
        id: e.prerequisite.id,
        title: e.prerequisite.title,
        text: e.prerequisite.text?.slice(0, 200) ?? null,
        area: e.prerequisite.area,
        sourceType: e.prerequisite.sourceType,
        strength: e.strength,
        reason: e.reason,
      })),
    unlocks: directUnlocks
      .filter((e) => !isAssessmentNode(e.topic))
      .map((e) => ({
        id: e.topic.id,
        title: e.topic.title,
        text: e.topic.text?.slice(0, 200) ?? null,
        area: e.topic.area,
        sourceType: e.topic.sourceType,
        strength: e.strength,
        reason: e.reason,
      })),
  }
}
