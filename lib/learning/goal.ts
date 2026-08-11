import prisma from '@/lib/db'

export type CreateGoalInput = {
  title: string
  description?: string
  level?: string
  minutesPerDay?: number
  seedIds?: string[]
}

export async function createGoal(input: CreateGoalInput) {
  const title = input.title?.trim()
  if (!title) throw new Error('El título de la meta es obligatorio')

  const level = input.level ?? 'intermedio'
  const minutesPerDay = Math.max(5, Math.min(240, input.minutesPerDay ?? 25))
  const seedIds = (input.seedIds ?? []).filter(Boolean)

  if (seedIds.length) {
    const found = await prisma.bookmark.findMany({
      where: { id: { in: seedIds } },
      select: { id: true },
    })
    if (found.length !== seedIds.length) {
      throw new Error('Uno o más nodos semilla no existen')
    }
  }

  const goal = await prisma.learningGoal.create({
    data: {
      title,
      description: input.description?.trim() || null,
      level,
      minutesPerDay,
      seedIdsJson: seedIds.length ? JSON.stringify(seedIds) : null,
      status: 'active',
    },
  })

  await prisma.learningEvent.create({
    data: {
      kind: 'goal_created',
      payload: JSON.stringify({ goalId: goal.id, title: goal.title, seedIds }),
    },
  })

  return goal
}

export async function listGoals(status?: string) {
  return prisma.learningGoal.findMany({
    where: status ? { status } : undefined,
    include: {
      paths: {
        where: { status: { in: ['ready', 'generating', 'error'] } },
        orderBy: [{ version: 'desc' }],
        take: 3,
        select: {
          id: true,
          title: true,
          status: true,
          version: true,
          familyKey: true,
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
