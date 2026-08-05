import prisma from '@/lib/db'

/** SM-2 lite quality: 0-5 */
export async function reviewCard(cardId: string, quality: number) {
  const card = await prisma.learningCard.findUnique({ where: { id: cardId } })
  if (!card) throw new Error('Card not found')

  const q = Math.max(0, Math.min(5, quality))
  let { easeFactor, intervalDays, repetitions } = card

  if (q < 3) {
    repetitions = 0
    intervalDays = 0
  } else {
    if (repetitions === 0) intervalDays = 1
    else if (repetitions === 1) intervalDays = 3
    else intervalDays = Math.round(intervalDays * easeFactor)
    repetitions += 1
    easeFactor = Math.max(1.3, easeFactor + (0.1 - (5 - q) * (0.08 + (5 - q) * 0.02)))
  }

  const dueAt = new Date()
  dueAt.setDate(dueAt.getDate() + Math.max(intervalDays, q < 3 ? 0 : intervalDays))

  return prisma.learningCard.update({
    where: { id: cardId },
    data: {
      easeFactor,
      intervalDays,
      repetitions,
      dueAt,
      lastReviewedAt: new Date(),
    },
  })
}
