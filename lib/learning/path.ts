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

/**
 * Ordered learning path: foundations → seed.
 * Uses longest-path levels on the prereq DAG; tolerates residual cycles.
 */
export async function buildLearningPath(seedId: string): Promise<PathStep[]> {
  const edges = await prisma.prerequisiteEdge.findMany()
  // topic depends on prereq
  const prereqsOf = new Map<string, string[]>()
  const edgeMeta = new Map<string, { strength: string; reason: string | null }>()
  for (const e of edges) {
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
    // reason from direct edge seed←this if any
    const meta = edgeMeta.get(`${seedId}→${id}`)
    steps.push({
      step: i + 1,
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
      where: { topicId: nodeId },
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
      where: { prerequisiteId: nodeId },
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
    prerequisites: directPrereqs.map((e) => ({
      id: e.prerequisite.id,
      title: e.prerequisite.title,
      text: e.prerequisite.text?.slice(0, 200) ?? null,
      area: e.prerequisite.area,
      sourceType: e.prerequisite.sourceType,
      strength: e.strength,
      reason: e.reason,
    })),
    unlocks: directUnlocks.map((e) => ({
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
