/**
 * Edit learning path steps before evidence starts.
 * After any attempt/evidence, edits require regeneration (new version).
 */
import prisma from '@/lib/db'
import {
  assertNoIssues,
  validatePathSteps,
  type PathStepInput,
} from '@/lib/learning/validators'
import { exportPathToVault } from '@/lib/learning/export-path'
import { getPathDetail } from '@/lib/learning/path-builder'

export type StepEdit =
  | { op: 'move'; stepId: string; toOrder: number }
  | { op: 'remove'; stepId: string }
  | { op: 'replace'; stepId: string; bookmarkId: string; title?: string; reason?: string }

export async function pathHasEvidence(pathId: string): Promise<boolean> {
  const enr = await prisma.learningEnrollment.findFirst({
    where: { pathId },
    include: {
      stepProgress: true,
      attempts: { take: 1 },
    },
  })
  if (!enr) return false
  if (enr.attempts.length > 0) return true
  return enr.stepProgress.some(
    (p) => p.evidenceScore > 0 || p.lessonsDone > 0 || p.quizTotal > 0 || p.reflectionText,
  )
}

/** Pure hard-prereq order check (prereq must appear before topic). */
export function checkHardPrereqOrder(
  steps: Array<{ order: number; bookmarkId: string | null }>,
  edges: Array<{ topicId: string; prerequisiteId: string }>,
): { ok: true } | { ok: false; message: string } {
  const withBm = steps.filter((s) => s.bookmarkId) as Array<{ order: number; bookmarkId: string }>
  if (withBm.length < 2) return { ok: true }
  const orderOf = new Map(withBm.map((s) => [s.bookmarkId, s.order]))
  for (const e of edges) {
    const t = orderOf.get(e.topicId)
    const p = orderOf.get(e.prerequisiteId)
    if (t != null && p != null && p > t) {
      return {
        ok: false,
        message: `Prerrequisito hard violado: el fundamento debe ir antes del paso que lo requiere (${e.prerequisiteId} → ${e.topicId}).`,
      }
    }
  }
  return { ok: true }
}

/** Re-number steps 1..n after move/remove (matches applyPathEdits). */
export function renumberSteps<T extends { order: number }>(steps: T[]): Array<T & { order: number }> {
  return steps.map((s, i) => ({ ...s, order: i + 1 }))
}

/** Orders are unique, positive integers 1..n contiguous. */
export function pathOrdersAreValid(orders: number[]): boolean {
  if (!orders.length) return false
  const sorted = [...orders].sort((a, b) => a - b)
  for (let i = 0; i < sorted.length; i++) {
    if (sorted[i] !== i + 1) return false
  }
  return new Set(orders).size === orders.length
}

/** Ensure hard prereqs among path steps keep prerequisite before topic. */
export async function validateStepPrereqOrder(
  steps: Array<{ order: number; bookmarkId: string | null }>,
): Promise<{ ok: true } | { ok: false; message: string }> {
  const withBm = steps.filter((s) => s.bookmarkId) as Array<{ order: number; bookmarkId: string }>
  if (withBm.length < 2) return { ok: true }
  const ids = withBm.map((s) => s.bookmarkId)
  // Only accepted hard edges order the path; rejected and pending_review never force order.
  const edges = await prisma.prerequisiteEdge.findMany({
    where: {
      strength: 'hard',
      topicId: { in: ids },
      prerequisiteId: { in: ids },
      status: 'accepted',
    },
    select: { topicId: true, prerequisiteId: true },
  })
  return checkHardPrereqOrder(steps, edges)
}

export async function applyPathEdits(pathId: string, edits: StepEdit[]) {
  const path = await prisma.learningPath.findUnique({
    where: { id: pathId },
    include: { steps: { orderBy: { order: 'asc' } } },
  })
  if (!path) throw new Error('Ruta no encontrada')
  if (path.status === 'superseded') {
    throw new Error('Esta versión está obsoleta. Abre la versión actual o regenera.')
  }
  if (path.status === 'generating') {
    throw new Error('La ruta aún se está generando. Espera o reintenta.')
  }
  if (!['ready', 'draft'].includes(path.status)) {
    throw new Error(`No se puede editar una ruta en estado ${path.status}`)
  }
  if (!edits.length) throw new Error('Sin cambios')

  if (await pathHasEvidence(pathId)) {
    throw new Error(
      'Ya hay evidencia de progreso en esta versión. Regenera la ruta (nueva versión) para reordenar sin perder el historial.',
    )
  }

  let steps = [...path.steps]

  for (const edit of edits) {
    if (edit.op === 'remove') {
      if (steps.length <= 1) {
        throw new Error(
          'La ruta no puede quedar vacía. Quita el paso solo si queda al menos uno, o regenera con otras semillas.',
        )
      }
      steps = steps.filter((s) => s.id !== edit.stepId)
    } else if (edit.op === 'move') {
      const idx = steps.findIndex((s) => s.id === edit.stepId)
      if (idx < 0) throw new Error(`Paso no encontrado: ${edit.stepId}`)
      const [item] = steps.splice(idx, 1)
      const target = Math.max(0, Math.min(steps.length, edit.toOrder - 1))
      steps.splice(target, 0, item!)
    } else if (edit.op === 'replace') {
      const idx = steps.findIndex((s) => s.id === edit.stepId)
      if (idx < 0) throw new Error(`Paso no encontrado: ${edit.stepId}`)
      const bm = await prisma.bookmark.findUnique({
        where: { id: edit.bookmarkId },
        select: { id: true, title: true, text: true, vaultPath: true },
      })
      if (!bm) throw new Error(`Nodo de reemplazo inexistente: ${edit.bookmarkId}`)
      steps[idx] = {
        ...steps[idx]!,
        bookmarkId: bm.id,
        title: edit.title?.trim() || bm.title || bm.id,
        objective: bm.text?.slice(0, 280) || steps[idx]!.objective,
        reason: edit.reason ?? `Reemplazado manualmente · fuente: ${bm.vaultPath ?? bm.id}`,
        evidenceSource: bm.vaultPath ?? bm.id,
        evidenceKind: 'manual',
      }
    }
  }

  // Re-number
  const renumbered = renumberSteps(steps)

  const inputs: PathStepInput[] = renumbered.map((s) => ({
    order: s.order,
    title: s.title,
    bookmarkId: s.bookmarkId,
    phase: s.phase,
  }))
  const known = new Set(
    renumbered.map((s) => s.bookmarkId).filter((x): x is string => Boolean(x)),
  )
  // Allow missing external ids only if present in DB
  if (known.size) {
    const found = await prisma.bookmark.findMany({
      where: { id: { in: [...known] } },
      select: { id: true },
    })
    assertNoIssues(validatePathSteps(inputs, new Set(found.map((f) => f.id))))
  } else {
    assertNoIssues(validatePathSteps(inputs, new Set()))
  }

  const prereq = await validateStepPrereqOrder(
    renumbered.map((s) => ({ order: s.order, bookmarkId: s.bookmarkId })),
  )
  if (!prereq.ok) throw new Error(prereq.message)

  // SQLite unique (pathId, order): two-phase renumber to avoid collisions
  await prisma.$transaction(async (tx) => {
    for (const s of renumbered) {
      await tx.learningPathStep.update({
        where: { id: s.id },
        data: { order: s.order + 10_000 },
      })
    }
    // Delete removed steps
    const keep = new Set(renumbered.map((s) => s.id))
    for (const old of path.steps) {
      if (!keep.has(old.id)) {
        await tx.learningStepProgress.deleteMany({ where: { stepId: old.id } })
        await tx.learningPathStep.delete({ where: { id: old.id } })
      }
    }
    for (const s of renumbered) {
      await tx.learningPathStep.update({
        where: { id: s.id },
        data: {
          order: s.order,
          title: s.title,
          objective: s.objective,
          bookmarkId: s.bookmarkId,
          reason: s.reason,
          evidenceSource: s.evidenceSource,
          evidenceKind: s.evidenceKind,
          phase: s.phase,
        },
      })
    }
    // Sync enrollment progress rows for remaining steps
    const enr = await tx.learningEnrollment.findFirst({
      where: { pathId, status: 'active' },
    })
    if (enr) {
      for (const s of renumbered) {
        await tx.learningStepProgress.upsert({
          where: {
            enrollmentId_stepId: { enrollmentId: enr.id, stepId: s.id },
          },
          create: {
            enrollmentId: enr.id,
            stepId: s.id,
            status: 'not_started',
          },
          update: {},
        })
      }
      await tx.learningEnrollment.update({
        where: { id: enr.id },
        data: { resumeStepOrder: 1, updatedAt: new Date() },
      })
    }
    await tx.learningPath.update({
      where: { id: pathId },
      data: {
        summary: `Ruta de ${renumbered.length} unidades · editada manualmente`,
        updatedAt: new Date(),
      },
    })
    await tx.learningEvent.create({
      data: {
        pathId,
        kind: 'path_edited',
        payload: JSON.stringify({ edits, stepCount: renumbered.length }),
      },
    })
  })

  await exportPathToVault(pathId)
  return getPathDetail(pathId)
}
