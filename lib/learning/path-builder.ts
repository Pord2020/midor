/**
 * Build versioned learning paths from seeds + prerequisite DAG.
 * Idempotent family versions: regenerating creates v+1 without wiping old progress.
 */

import { randomBytes } from 'crypto'
import prisma from '@/lib/db'
import { buildLearningPath } from '@/lib/learning/path'
import {
  assertNoIssues,
  isStaleGenerating,
  validatePathSteps,
  type PathStepInput,
} from '@/lib/learning/validators'
import { suggestOrderHints } from '@/lib/os-taxonomy/adapter'
import { exportPathToVault } from '@/lib/learning/export-path'

type PathPhase = 'foundation' | 'intermediate' | 'application' | 'deep'

function phaseForIndex(i: number, total: number): PathPhase {
  if (total <= 1) return 'application'
  const ratio = i / (total - 1)
  if (ratio < 0.25) return 'foundation'
  if (ratio < 0.55) return 'intermediate'
  if (ratio < 0.8) return 'application'
  return 'deep'
}

function familyKeyFromSeeds(seedIds: string[]): string {
  const sorted = [...seedIds].sort().join('|')
  const hash = randomBytes(4).toString('hex')
  return `path_${sorted.slice(0, 40).replace(/[^a-zA-Z0-9]/g, '_')}_${hash}`
}

export type BuildPathOptions = {
  goalId?: string
  seedIds: string[]
  title?: string
  level?: string
  minutesBudget?: number
  /** Explicit regenerate: create next version under same familyKey */
  familyKey?: string
  force?: boolean
}

export async function expireStaleGeneratingPaths(): Promise<number> {
  const stuck = await prisma.learningPath.findMany({
    where: { status: 'generating' },
    select: { id: true, generatingSince: true },
  })
  let n = 0
  for (const p of stuck) {
    if (isStaleGenerating(p.generatingSince)) {
      await prisma.learningPath.update({
        where: { id: p.id },
        data: {
          status: 'error',
          errorMessage: 'Generación expirada (timeout). Reintenta sin perder progreso previo.',
          generatingSince: null,
        },
      })
      n++
    }
  }
  return n
}

/**
 * Deterministic path from prerequisite graph (no LLM required for structure).
 * Optional OS taxonomy hints enrich reasons.
 */
export async function buildPathFromSeeds(opts: BuildPathOptions) {
  await expireStaleGeneratingPaths()

  const seedIds = [...new Set(opts.seedIds.filter(Boolean))]
  if (!seedIds.length) throw new Error('Se requiere al menos un nodo semilla')

  const seeds = await prisma.bookmark.findMany({
    where: { id: { in: seedIds } },
    select: {
      id: true,
      title: true,
      text: true,
      area: true,
      sourceType: true,
      vaultPath: true,
      sourceId: true,
    },
  })
  if (seeds.length !== seedIds.length) {
    throw new Error('Una o más semillas no existen en el índice')
  }

  // Merge ancestor paths for all seeds
  const stepMap = new Map<
    string,
    {
      id: string
      title: string | null
      text: string
      area: string | null
      sourceType: string
      vaultPath: string | null
      reason: string | null
      strength: string | null
      isTarget: boolean
      level: number
    }
  >()

  for (const seed of seeds) {
    const path = await buildLearningPath(seed.id)
    path.forEach((s, idx) => {
      const prev = stepMap.get(s.id)
      if (!prev || idx < prev.level) {
        stepMap.set(s.id, {
          id: s.id,
          title: s.title,
          text: s.text,
          area: s.area,
          sourceType: s.sourceType,
          vaultPath: s.vaultPath,
          reason: s.reason ?? null,
          strength: s.strength ?? null,
          isTarget: s.isTarget || seedIds.includes(s.id),
          level: idx,
        })
      } else if (s.isTarget) {
        prev.isTarget = true
      }
    })
  }

  // If graph is sparse, ensure all seeds appear
  for (const s of seeds) {
    if (!stepMap.has(s.id)) {
      stepMap.set(s.id, {
        id: s.id,
        title: s.title,
        text: s.text,
        area: s.area,
        sourceType: s.sourceType,
        vaultPath: s.vaultPath,
        reason: 'Nodo objetivo de la meta',
        strength: 'hard',
        isTarget: true,
        level: 999,
      })
    }
  }

  let ordered = [...stepMap.values()].sort((a, b) => {
    if (a.level !== b.level) return a.level - b.level
    if (a.isTarget !== b.isTarget) return a.isTarget ? 1 : -1
    return (a.title ?? '').localeCompare(b.title ?? '')
  })

  // Cap path length for UX while keeping foundations + targets
  if (ordered.length > 12) {
    const targets = ordered.filter((o) => o.isTarget)
    const foundations = ordered.filter((o) => !o.isTarget).slice(0, 12 - targets.length)
    ordered = [...foundations, ...targets]
  }

  // OS taxonomy hints (best-effort, never hard-fail)
  let osHints: Awaited<ReturnType<typeof suggestOrderHints>> = []
  try {
    osHints = await suggestOrderHints(
      ordered.map((o) => ({ nodeId: o.id, title: o.title, area: o.area, text: o.text })),
    )
  } catch {
    /* taxonomy optional */
  }
  const hintById = new Map(osHints.map((h) => [h.nodeId, h]))

  const stepInputs: PathStepInput[] = ordered.map((o, i) => ({
    order: i + 1,
    title: o.title ?? o.id,
    bookmarkId: o.id,
    phase: phaseForIndex(i, ordered.length),
  }))

  const known = new Set(ordered.map((o) => o.id))
  assertNoIssues(validatePathSteps(stepInputs, known))

  const familyKey = opts.familyKey ?? familyKeyFromSeeds(seedIds)
  const latest = await prisma.learningPath.findFirst({
    where: { familyKey },
    orderBy: { version: 'desc' },
  })

  if (latest && !opts.force && latest.status === 'ready' && !opts.familyKey) {
    // Same seeds without force: return existing ready path if seed set matches goal
    return getPathDetail(latest.id)
  }

  const version = (latest?.version ?? 0) + 1
  if (latest?.status === 'ready') {
    await prisma.learningPath.update({
      where: { id: latest.id },
      data: { status: 'superseded' },
    })
  }

  const title =
    opts.title?.trim() ||
    (seeds.length === 1
      ? `Ruta: ${seeds[0]!.title ?? seeds[0]!.sourceId}`
      : `Ruta: ${seeds.map((s) => s.title ?? s.sourceId).slice(0, 3).join(' · ')}`)

  const path = await prisma.learningPath.create({
    data: {
      goalId: opts.goalId ?? null,
      title,
      summary: `Ruta de ${ordered.length} unidades · nivel ${opts.level ?? 'intermedio'}`,
      level: opts.level ?? 'intermedio',
      status: 'generating',
      version,
      familyKey,
      minutesBudget: opts.minutesBudget ?? null,
      generatingSince: new Date(),
    },
  })

  try {
    await prisma.learningPathStep.createMany({
      data: ordered.map((o, i) => {
        const hint = hintById.get(o.id)
        const reasonParts = [
          o.reason,
          o.isTarget ? 'Objetivo de la meta' : null,
          o.vaultPath ? `Fuente: ${o.vaultPath}` : null,
          hint?.suggestion,
        ].filter(Boolean)
        return {
          pathId: path.id,
          order: i + 1,
          phase: phaseForIndex(i, ordered.length),
          title: o.title ?? o.id,
          objective: o.text?.slice(0, 280) || null,
          bookmarkId: o.id,
          reason: reasonParts.join(' · ') || 'Derivado del grafo de prerrequisitos',
          evidenceSource: o.vaultPath ?? hint?.oaId ?? o.id,
          evidenceKind: hint ? 'os_taxonomy' : o.reason ? 'prereq' : 'source',
          estimatedMin: 15,
        }
      }),
    })

    const vaultPath = await exportPathToVault(path.id)

    await prisma.learningPath.update({
      where: { id: path.id },
      data: {
        status: 'ready',
        generatingSince: null,
        vaultPath,
        rawJson: JSON.stringify({
          seedIds,
          stepCount: ordered.length,
          osHints: osHints.length,
          builtAt: new Date().toISOString(),
        }),
      },
    })

    // Auto-enroll
    const enrollment = await prisma.learningEnrollment.create({
      data: {
        pathId: path.id,
        status: 'active',
        resumeStepOrder: 1,
      },
    })

    const steps = await prisma.learningPathStep.findMany({
      where: { pathId: path.id },
      orderBy: { order: 'asc' },
    })
    if (steps.length) {
      await prisma.learningStepProgress.createMany({
        data: steps.map((s) => ({
          enrollmentId: enrollment.id,
          stepId: s.id,
          status: 'not_started',
        })),
      })
    }

    await prisma.learningEvent.create({
      data: {
        pathId: path.id,
        kind: 'path_ready',
        payload: JSON.stringify({ version, steps: steps.length, enrollmentId: enrollment.id }),
      },
    })

    return getPathDetail(path.id)
  } catch (e) {
    await prisma.learningPath.update({
      where: { id: path.id },
      data: {
        status: 'error',
        generatingSince: null,
        errorMessage: e instanceof Error ? e.message : String(e),
      },
    })
    throw e
  }
}

export async function getPathDetail(pathId: string) {
  return prisma.learningPath.findUnique({
    where: { id: pathId },
    include: {
      goal: true,
      steps: {
        orderBy: { order: 'asc' },
        include: {
          bookmark: {
            select: {
              id: true,
              title: true,
              text: true,
              area: true,
              sourceType: true,
              vaultPath: true,
              sourceId: true,
            },
          },
        },
      },
      enrollments: {
        where: { status: 'active' },
        take: 1,
        include: {
          stepProgress: true,
        },
      },
    },
  })
}

export async function listPaths() {
  await expireStaleGeneratingPaths()
  return prisma.learningPath.findMany({
    where: { status: { in: ['ready', 'generating', 'error'] } },
    orderBy: { updatedAt: 'desc' },
    take: 40,
    include: {
      goal: { select: { id: true, title: true } },
      steps: { select: { id: true, order: true, title: true, phase: true }, orderBy: { order: 'asc' } },
      enrollments: {
        where: { status: 'active' },
        take: 1,
        select: { id: true, resumeStepOrder: true, masteryScore: true, status: true },
      },
    },
  })
}
