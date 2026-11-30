import { NextResponse } from 'next/server'
import { redactDiagnostic } from '@/lib/redact-diagnostic'
import prisma from '@/lib/db'

/**
 * Wipe local index (bookmarks, categories, curricula) but KEEP API keys & vault path.
 * For a new user / new vault without inheriting another person's taxonomy.
 */
export async function POST() {
  // Order: children first
  const steps: Array<() => Promise<unknown>> = [
    () => prisma.curriculumMessage.deleteMany(),
    () => prisma.learningQuizItem.deleteMany(),
    () => prisma.learningExercise.deleteMany(),
    () => prisma.learningLesson.deleteMany(),
    () => prisma.learningCurriculum.deleteMany(),
    () => prisma.learningCard.deleteMany(),
    () => prisma.prerequisiteEdge.deleteMany(),
    () => prisma.wikiLink.deleteMany(),
    () => prisma.bookmarkCollection.deleteMany(),
    () => prisma.bookmarkCategory.deleteMany(),
    () => prisma.bookmark.deleteMany(),
    () => prisma.category.deleteMany(),
  ]

  for (const step of steps) {
    try {
      await step()
    } catch (e) {
      console.warn(`[reset-index] step skipped ${redactDiagnostic(e)}`)
    }
  }

  const keep = new Set([
    'anthropicApiKey',
    'openaiApiKey',
    'xaiApiKey',
    'geminiApiKey',
    'aiProvider',
    'anthropicModel',
    'openaiModel',
    'xaiModel',
    'geminiModel',
    'vaultPath',
  ])
  const all = await prisma.setting.findMany()
  for (const s of all) {
    if (!keep.has(s.key)) {
      await prisma.setting.delete({ where: { key: s.key } }).catch(() => {})
    }
  }

  await prisma.setting.upsert({
    where: { key: 'needsSync' },
    update: { value: '1' },
    create: { key: 'needsSync', value: '1' },
  })

  return NextResponse.json({
    ok: true,
    message:
      'Índice vaciado. Claves API y vaultPath se conservan. Sincronizá el vault para generar taxonomía propia.',
  })
}
