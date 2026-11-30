/**
 * Deterministic validators for learning paths and prerequisite graphs.
 * Reject cycles, missing refs, empty paths before persistence.
 */

export type PathStepInput = {
  order: number
  title: string
  bookmarkId?: string | null
  phase?: string
}

export type EdgeInput = {
  topicId: string
  prerequisiteId: string
}

export type ValidationIssue = {
  code: 'empty_path' | 'missing_ref' | 'cycle' | 'duplicate_order' | 'self_edge' | 'stale_generating'
  message: string
  detail?: string
}

/** Stable path family identifiers are data keys, never path fragments. */
export function assertSafeFamilyKey(value: string): void {
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,95}$/.test(value)) {
    throw new Error('familyKey inválido')
  }
}

export function validatePathSteps(
  steps: PathStepInput[],
  knownBookmarkIds: Set<string>,
): ValidationIssue[] {
  const issues: ValidationIssue[] = []
  if (!steps.length) {
    issues.push({ code: 'empty_path', message: 'La ruta no puede estar vacía' })
    return issues
  }

  const orders = new Set<number>()
  for (const s of steps) {
    if (orders.has(s.order)) {
      issues.push({
        code: 'duplicate_order',
        message: `Orden duplicado: ${s.order}`,
        detail: s.title,
      })
    }
    orders.add(s.order)
    if (s.bookmarkId && !knownBookmarkIds.has(s.bookmarkId)) {
      issues.push({
        code: 'missing_ref',
        message: `Nodo inexistente en paso ${s.order}`,
        detail: s.bookmarkId,
      })
    }
    if (!s.title?.trim()) {
      issues.push({
        code: 'empty_path',
        message: `Paso ${s.order} sin título`,
      })
    }
  }
  return issues
}

/** Detect cycles in directed edges topic → depends on prerequisite (edge direction: topicId needs prerequisiteId). */
export function findCycles(edges: EdgeInput[]): string[][] {
  const adj = new Map<string, string[]>()
  const nodes = new Set<string>()
  for (const e of edges) {
    if (e.topicId === e.prerequisiteId) continue
    nodes.add(e.topicId)
    nodes.add(e.prerequisiteId)
    const list = adj.get(e.topicId) ?? []
    list.push(e.prerequisiteId)
    adj.set(e.topicId, list)
  }

  const cycles: string[][] = []
  const visited = new Set<string>()
  const stack = new Set<string>()
  const path: string[] = []

  function dfs(id: string) {
    if (stack.has(id)) {
      const i = path.indexOf(id)
      if (i >= 0) cycles.push(path.slice(i).concat(id))
      return
    }
    if (visited.has(id)) return
    visited.add(id)
    stack.add(id)
    path.push(id)
    for (const n of adj.get(id) ?? []) dfs(n)
    path.pop()
    stack.delete(id)
  }

  for (const n of nodes) dfs(n)
  return cycles
}

export function validateEdges(
  edges: EdgeInput[],
  knownIds: Set<string>,
): ValidationIssue[] {
  const issues: ValidationIssue[] = []
  for (const e of edges) {
    if (e.topicId === e.prerequisiteId) {
      issues.push({
        code: 'self_edge',
        message: 'Arista reflexiva rechazada',
        detail: e.topicId,
      })
    }
    if (!knownIds.has(e.topicId) || !knownIds.has(e.prerequisiteId)) {
      issues.push({
        code: 'missing_ref',
        message: 'Arista con nodo inexistente',
        detail: `${e.topicId}→${e.prerequisiteId}`,
      })
    }
  }
  const cycles = findCycles(edges)
  for (const c of cycles) {
    issues.push({
      code: 'cycle',
      message: 'Ciclo detectado en prerrequisitos',
      detail: c.join(' → '),
    })
  }
  return issues
}

/** Mark stuck generating paths as error after maxAgeMs. */
export function isStaleGenerating(
  generatingSince: Date | null | undefined,
  maxAgeMs = 15 * 60 * 1000,
  nowMs: number = Date.now(),
): boolean {
  if (!generatingSince) return false
  return nowMs - generatingSince.getTime() > maxAgeMs
}

export function assertNoIssues(issues: ValidationIssue[]): void {
  if (issues.length === 0) return
  const msg = issues.map((i) => `${i.code}: ${i.message}${i.detail ? ` (${i.detail})` : ''}`).join('; ')
  throw new Error(`Validación de ruta falló: ${msg}`)
}
