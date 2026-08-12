import prisma from '@/lib/db'

export type SourceMode = 'free_text' | 'bookmarks' | 'taxonomy_thread'

export type CreateGoalInput = {
  title: string
  description?: string
  purpose?: string
  horizonDays?: number
  sourceMode?: SourceMode
  freeTextQuery?: string
  level?: string
  minutesPerDay?: number
  seedIds?: string[]
}

/** Resolve seed bookmark ids from free-text query (FTS/LIKE, deterministic). */
export async function resolveSeedsFromQuery(query: string, limit = 8): Promise<string[]> {
  const q = query.trim()
  if (!q) return []
  const keywords = q
    .toLowerCase()
    .replace(/[^\w\sáéíóúñü]/gi, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 2)
    .slice(0, 6)
  if (!keywords.length) return []

  const clauses = keywords.map(() => `(text LIKE ? OR title LIKE ? OR IFNULL(content,'') LIKE ?)`)
  const params: string[] = []
  for (const k of keywords) {
    const p = `%${k}%`
    params.push(p, p, p)
  }

  // Prefer conceptos first via ordering
  const rows = await prisma.$queryRawUnsafe<Array<{ id: string }>>(
    `SELECT id FROM Bookmark
     WHERE ${clauses.join(' AND ')}
     ORDER BY CASE sourceType WHEN 'concepto' THEN 0 WHEN 'entidad' THEN 1 ELSE 2 END, updatedAt DESC
     LIMIT ?`,
    ...params,
    limit,
  )
  return rows.map((r) => r.id)
}

export async function createGoal(input: CreateGoalInput) {
  const title = input.title?.trim()
  if (!title) throw new Error('El título de la meta es obligatorio')

  const level = input.level ?? 'intermedio'
  const minutesPerDay = Math.max(5, Math.min(240, input.minutesPerDay ?? 25))
  let seedIds = (input.seedIds ?? []).filter(Boolean)
  const freeTextQuery = input.freeTextQuery?.trim() || null
  const sourceMode = input.sourceMode ?? (seedIds.length ? 'bookmarks' : freeTextQuery ? 'free_text' : 'bookmarks')

  if (!seedIds.length && freeTextQuery) {
    seedIds = await resolveSeedsFromQuery(freeTextQuery)
  }

  if (seedIds.length) {
    const found = await prisma.bookmark.findMany({
      where: { id: { in: seedIds } },
      select: { id: true },
    })
    if (found.length !== seedIds.length) {
      throw new Error('Uno o más nodos semilla no existen')
    }
  }

  if (!seedIds.length && sourceMode !== 'taxonomy_thread') {
    throw new Error(
      'No hay nodos semilla. Escribe un tema más específico, elige bookmarks del Second Brain, o una hebra de Taxonomy.',
    )
  }

  const horizonDays =
    input.horizonDays != null
      ? Math.max(7, Math.min(365, Math.floor(input.horizonDays)))
      : null

  const goal = await prisma.learningGoal.create({
    data: {
      title,
      description: input.description?.trim() || null,
      purpose: input.purpose?.trim() || null,
      horizonDays,
      sourceMode,
      freeTextQuery,
      level,
      minutesPerDay,
      seedIdsJson: seedIds.length ? JSON.stringify(seedIds) : null,
      status: 'active',
    },
  })

  await prisma.learningEvent.create({
    data: {
      kind: 'goal_created',
      payload: JSON.stringify({
        goalId: goal.id,
        title: goal.title,
        seedIds,
        sourceMode,
        purpose: goal.purpose,
        horizonDays,
      }),
    },
  })

  return goal
}

export async function listGoals(status?: string) {
  return prisma.learningGoal.findMany({
    where: status ? { status } : undefined,
    include: {
      paths: {
        where: { status: { in: ['ready', 'generating', 'error', 'draft'] } },
        orderBy: [{ version: 'desc' }],
        take: 3,
        select: {
          id: true,
          title: true,
          status: true,
          version: true,
          familyKey: true,
          provenanceJson: true,
          updatedAt: true,
        },
      },
    },
    orderBy: { updatedAt: 'desc' },
    take: 50,
  })
}

export async function getGoal(id: string) {
  return prisma.learningGoal.findUnique({
    where: { id },
    include: {
      paths: {
        orderBy: [{ version: 'desc' }],
        include: {
          steps: { orderBy: { order: 'asc' } },
          enrollments: { where: { status: 'active' }, take: 1 },
        },
      },
    },
  })
}

export function parseSeedIds(goal: { seedIdsJson: string | null }): string[] {
  if (!goal.seedIdsJson) return []
  try {
    const arr = JSON.parse(goal.seedIdsJson) as unknown
    return Array.isArray(arr) ? arr.filter((x): x is string => typeof x === 'string') : []
  } catch {
    return []
  }
}
