import prisma from '@/lib/db'

/** SM-2 lite card state (pure algorithm inputs/outputs). */
export type Sm2CardState = {
  easeFactor: number
  intervalDays: number
  repetitions: number
}

/**
 * Pure SM-2 lite step. quality clamped to 0–5; ease never below 1.3;
 * fail (q < 3) resets reps/interval; success advances interval.
 * Mirrors reviewCard body exactly.
 */
export function applySm2Step(
  state: Sm2CardState,
  quality: number,
  now: Date = new Date(),
): Sm2CardState & { dueAt: Date; quality: number } {
  const q = Math.max(0, Math.min(5, Number.isFinite(quality) ? quality : 0))
  let easeFactor = Number.isFinite(state.easeFactor) ? state.easeFactor : 2.5
  let intervalDays = Math.max(0, Number.isFinite(state.intervalDays) ? state.intervalDays : 0)
  let repetitions = Math.max(0, Number.isFinite(state.repetitions) ? state.repetitions : 0)

  // Floor ease before formula so bad stored values recover.
  easeFactor = Math.max(1.3, easeFactor)

  if (q < 3) {
    repetitions = 0
    intervalDays = 0
  } else {
    if (repetitions === 0) intervalDays = 1
    else if (repetitions === 1) intervalDays = 3
    else intervalDays = Math.max(0, Math.round(intervalDays * easeFactor))
    repetitions += 1
    easeFactor = Math.max(1.3, easeFactor + (0.1 - (5 - q) * (0.08 + (5 - q) * 0.02)))
  }

  intervalDays = Math.max(0, intervalDays)
  easeFactor = Math.max(1.3, easeFactor)

  const dueAt = new Date(now.getTime())
  dueAt.setDate(dueAt.getDate() + Math.max(intervalDays, q < 3 ? 0 : intervalDays))

  return { easeFactor, intervalDays, repetitions, dueAt, quality: q }
}

/** SM-2 lite quality: 0-5 */
export async function reviewCard(cardId: string, quality: number) {
  const card = await prisma.learningCard.findUnique({ where: { id: cardId } })
  if (!card) throw new Error('Card not found')

  const next = applySm2Step(
    {
      easeFactor: card.easeFactor,
      intervalDays: card.intervalDays,
      repetitions: card.repetitions,
    },
    quality,
  )

  return prisma.learningCard.update({
    where: { id: cardId },
    data: {
      easeFactor: next.easeFactor,
      intervalDays: next.intervalDays,
      repetitions: next.repetitions,
      dueAt: next.dueAt,
      lastReviewedAt: new Date(),
    },
  })
}
