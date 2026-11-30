/**
 * Build versioned learning paths from seeds + prerequisite DAG.
 * Idempotent family versions: regenerating creates v+1 without wiping old progress.
 * Concurrent identical builds share familyKey and do not double-create.
 */

import { createHash } from 'crypto'
import prisma from '@/lib/db'
import { buildLearningPath } from '@/lib/learning/path'
import {
  assertNoIssues,
  assertSafeFamilyKey,
  isStaleGenerating,
  validatePathSteps,
  type PathStepInput,
} from '@/lib/learning/validators'
import { suggestOrderHints, getTaxonomyStatus } from '@/lib/os-taxonomy/adapter'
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

/** Stable family key for concurrent dedup (same seeds + level + goal). */
export function stableFamilyKey(opts: {
  seedIds: string[]
  level?: string
  goalId?: string
}): string {
  const payload = [
    [...opts.seedIds].sort().join(','),
    opts.level ?? 'intermedio',
    opts.goalId ?? '',
  ].join('|')
  const hash = createHash('sha256').update(payload).digest('hex').slice(0, 16)
  return `path_${hash}`
}

/** Next version under a family: exactly +1 over latest (null/0 → 1). Does not mutate past. */
export function nextPathVersion(latestVersion: number | null | undefined): number {
  return (latestVersion ?? 0) + 1
}

/**
 * Ready uniqueness: at most one ready path per familyKey after supersede.
 * Past versions may remain as superseded; ready count ≤ 1.
 */
export function atMostOneReadyPerFamily(
  paths: Array<{ familyKey: string; status: string }>,
  familyKey: string,
): boolean {
  return paths.filter((p) => p.familyKey === familyKey && p.status === 'ready').length <= 1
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
  if (!seedIds.length) {
    throw new Error(
      'Ruta vacía: se requiere al menos un nodo semilla del Second Brain. Elige bookmarks, texto libre con coincidencias, o una hebra Taxonomy con nodos enlazables.',
    )
  }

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
    const found = new Set(seeds.map((s) => s.id))
    const missing = seedIds.filter((id) => !found.has(id))
    throw new Error(
      `Referencias inexistentes: ${missing.slice(0, 5).join(', ')}. Reindexa el vault o elige otras semillas.`,
    )
  }

  const familyKey = opts.familyKey ?? stableFamilyKey({
    seedIds,
    level: opts.level,
    goalId: opts.goalId,
  })
  assertSafeFamilyKey(familyKey)

  // Concurrent / identical request: reuse ready or wait-on generating
  const latest = await prisma.learningPath.findFirst({
    where: { familyKey },
    orderBy: { version: 'desc' },
  })

  if (latest && !opts.force) {
    if (latest.status === 'ready' && !opts.familyKey) {
      return getPathDetail(latest.id)
    }
    if (latest.status === 'generating' && !isStaleGenerating(latest.generatingSince)) {
      // Another request in flight — return that path (idempotent)
      return getPathDetail(latest.id)
    }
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

  if (ordered.length > 12) {
    const targets = ordered.filter((o) => o.isTarget)
    const foundations = ordered.filter((o) => !o.isTarget).slice(0, 12 - targets.length)
    ordered = [...foundations, ...targets]
  }

  if (!ordered.length) {
    throw new Error(
      'Ruta vacía tras expandir el grafo. Añade prerrequisitos o elige más semillas del Second Brain.',
    )
  }

  // OS taxonomy hints (best-effort)
  let osHints: Awaited<ReturnType<typeof suggestOrderHints>> = []
  const taxStatus = getTaxonomyStatus()
  try {
    if (taxStatus.available) {
      osHints = await suggestOrderHints(
        ordered.map((o) => ({ nodeId: o.id, title: o.title, area: o.area, text: o.text })),
      )
    }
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

  // Re-check concurrent after validation (cheap race window)
  const latest2 = await prisma.learningPath.findFirst({
    where: { familyKey },
    orderBy: { version: 'desc' },
  })
  if (latest2 && !opts.force) {
    if (latest2.status === 'ready') return getPathDetail(latest2.id)
    if (latest2.status === 'generating' && !isStaleGenerating(latest2.generatingSince)) {
      return getPathDetail(latest2.id)
    }
  }

  const version = nextPathVersion(latest2?.version ?? latest?.version)
  if (latest2?.status === 'ready' || latest?.status === 'ready') {
    const toSuper = latest2?.status === 'ready' ? latest2 : latest
    if (toSuper) {
      await prisma.learningPath.update({
        where: { id: toSuper.id },
        data: { status: 'superseded' },
      })
    }
  }

  const title =
    opts.title?.trim() ||
    (seeds.length === 1
      ? `Ruta: ${seeds[0]!.title ?? seeds[0]!.sourceId}`
      : `Ruta: ${seeds.map((s) => s.title ?? s.sourceId).slice(0, 3).join(' · ')}`)

  const ownCount = ordered.filter((o) => o.vaultPath).length
  const taxCount = osHints.length
  const provenance = {
    own_content: ownCount,
    taxonomy_hints: taxCount,
    ai_generated: 0,
    sources: [
      ownCount ? 'own_content' : null,
      taxCount ? 'taxonomy' : null,
      'prereq_graph',
    ].filter(Boolean),
    taxonomyAvailable: Boolean(taxStatus.available),
    taxonomyVersion: taxStatus.available ? taxStatus.version : null,
    degraded: !taxStatus.available
      ? 'Taxonomy no disponible — ruta solo con grafo personal y Second Brain'
      : null,
  }

  let path
  try {
    path = await prisma.learningPath.create({
      data: {
        goalId: opts.goalId ?? null,
        title,
        summary: explainPathSummary(ordered.length, opts.level, provenance),
        level: opts.level ?? 'intermedio',
        status: 'generating',
        version,
        familyKey,
        minutesBudget: opts.minutesBudget ?? null,
        generatingSince: new Date(),
        provenanceJson: JSON.stringify(provenance),
        provider: 'deterministic',
        model: null,
      },
    })
  } catch (e) {
    // Unique constraint race: another create won
    const winner = await prisma.learningPath.findFirst({
      where: { familyKey },
      orderBy: { version: 'desc' },
    })
    if (winner) return getPathDetail(winner.id)
    throw e
  }

  try {
    await prisma.learningPathStep.createMany({
      data: ordered.map((o, i) => {
        const hint = hintById.get(o.id)
        const reasonParts = [
          o.reason,
          o.isTarget ? 'Objetivo de la meta' : null,
          o.vaultPath ? `Fuente propia: ${o.vaultPath}` : null,
          hint
            ? `Taxonomy (${hint.status}): ${hint.suggestion}`
            : null,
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
          estimatedMin: estimateMinutes(opts.level, i, ordered.length),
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
          orderRationale:
            'Fundamentos del grafo de prerrequisitos primero; objetivos de la meta al final; hints Taxonomy solo como sugerencia pending_review.',
        }),
      },
    })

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
        payload: JSON.stringify({ version, steps: steps.length, enrollmentId: enrollment.id, familyKey }),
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

function explainPathSummary(
  stepCount: number,
  level: string | undefined,
  provenance: { sources: unknown[]; degraded: string | null },
): string {
  const src = (provenance.sources as string[]).join(', ')
  const deg = provenance.degraded ? ` · ${provenance.degraded}` : ''
  return `Ruta de ${stepCount} unidades · nivel ${level ?? 'intermedio'} · origen: ${src}${deg}`
}

function estimateMinutes(level: string | undefined, index: number, total: number): number {
  const base = level === 'intro' ? 12 : level === 'avanzado' ? 20 : 15
  if (index === 0 || index === total - 1) return base + 5
  return base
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
    where: { status: { in: ['ready', 'generating', 'error', 'draft'] } },
    orderBy: { updatedAt: 'desc' },
    take: 40,
    include: {
      goal: { select: { id: true, title: true, minutesPerDay: true, purpose: true } },
      steps: {
        select: {
          id: true,
          order: true,
          title: true,
          phase: true,
          evidenceKind: true,
          estimatedMin: true,
        },
        orderBy: { order: 'asc' },
      },
      enrollments: {
        where: { status: 'active' },
        take: 1,
        select: { id: true, resumeStepOrder: true, masteryScore: true, status: true, lastUnitTab: true },
      },
    },
  })
}

/** Regenerate next version (explicit). */
export async function regeneratePath(pathId: string) {
  const path = await prisma.learningPath.findUnique({
    where: { id: pathId },
    include: { steps: true, goal: true },
  })
  if (!path) throw new Error('Ruta no encontrada')
  if (path.status === 'superseded') {
    throw new Error('Versión obsoleta: regenera desde la versión actual de la familia')
  }
  let seedIds = path.steps
    .map((s) => s.bookmarkId)
    .filter((x): x is string => Boolean(x))
  if (!seedIds.length && path.goal?.seedIdsJson) {
    try {
      const parsed = JSON.parse(path.goal.seedIdsJson) as string[]
      seedIds = parsed.filter(Boolean)
    } catch { /* */ }
  }
  if (!seedIds.length) throw new Error('No hay semillas para regenerar')

  return buildPathFromSeeds({
    goalId: path.goalId ?? undefined,
    seedIds,
    title: path.title,
    level: path.level,
    minutesBudget: path.minutesBudget ?? undefined,
    familyKey: path.familyKey,
    force: true,
  })
}
