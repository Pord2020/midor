/**
 * Unit experience: explanation, source material, retrieval, application, reflection.
 * Builds a structured view from path step + bookmark + optional curriculum.
 */
import prisma from '@/lib/db'

export type UnitView = {
  step: {
    id: string
    order: number
    phase: string
    title: string
    objective: string | null
    reason: string | null
    evidenceKind: string | null
    evidenceSource: string | null
    estimatedMin: number
  }
  source: {
    bookmarkId: string | null
    title: string | null
    text: string
    vaultPath: string | null
    sourceType: string | null
    contentExcerpt: string | null
  } | null
  explanation: string
  retrievalPrompt: string
  applicationPrompt: string
  reflectionPrompt: string
  curriculum: {
    id: string
    lessons: Array<{ id: string; order: number; title: string; bodyMd: string; durationMin: number }>
    exercises: Array<{ id: string; title: string; prompt: string; difficulty: string }>
    quizzes: Array<{
      id: string
      question: string
      answer: string
      explanation: string | null
      kind: string
      choices: string[] | null
    }>
  } | null
  progress: {
    status: string
    evidenceScore: number
    lessonsDone: number
    quizCorrect: number
    quizTotal: number
    reflectionText: string | null
    lastDifficulty: string | null
    errorStreak: number
  } | null
  provenanceLabel: string
}

export async function getUnitView(opts: {
  pathId: string
  stepId: string
}): Promise<UnitView> {
  const step = await prisma.learningPathStep.findFirst({
    where: { id: opts.stepId, pathId: opts.pathId },
    include: {
      bookmark: {
        select: {
          id: true,
          title: true,
          text: true,
          content: true,
          vaultPath: true,
          sourceType: true,
        },
      },
    },
  })
  if (!step) throw new Error('Paso no encontrado en esta ruta')

  const enr = await prisma.learningEnrollment.findFirst({
    where: { pathId: opts.pathId, status: 'active' },
  })
  let progress = null
  if (enr) {
    progress = await prisma.learningStepProgress.findUnique({
      where: {
        enrollmentId_stepId: { enrollmentId: enr.id, stepId: step.id },
      },
    })
  }

  let curriculum: UnitView['curriculum'] = null
  if (step.bookmarkId) {
    const cur = await prisma.learningCurriculum.findUnique({
      where: { bookmarkId: step.bookmarkId },
      include: {
        lessons: { orderBy: { order: 'asc' } },
        exercises: { orderBy: { order: 'asc' } },
        quizzes: { orderBy: { order: 'asc' } },
      },
    })
    if (cur) {
      curriculum = {
        id: cur.id,
        lessons: cur.lessons.map((l) => ({
          id: l.id,
          order: l.order,
          title: l.title,
          bodyMd: l.bodyMd,
          durationMin: l.durationMin,
        })),
        exercises: cur.exercises.map((e) => ({
          id: e.id,
          title: e.title,
          prompt: e.prompt,
          difficulty: e.difficulty,
        })),
        quizzes: cur.quizzes.map((q) => {
          let choices: string[] | null = null
          if (q.choicesJson) {
            try {
              choices = JSON.parse(q.choicesJson) as string[]
            } catch {
              choices = null
            }
          }
          return {
            id: q.id,
            question: q.question,
            answer: q.answer,
            explanation: q.explanation,
            kind: q.kind,
            choices,
          }
        }),
      }
    }
  }

  const title = step.title
  const objective = step.objective || step.bookmark?.text?.slice(0, 280) || ''
  const explanation = [
    `## ${title}`,
    '',
    objective ? `**Objetivo:** ${objective}` : '',
    '',
    step.reason ? `**Por qué este orden:** ${step.reason}` : '',
    '',
    step.bookmark?.text
      ? `### Resumen de la fuente\n\n${step.bookmark.text.slice(0, 1200)}`
      : 'Sin resumen indexado. Abre el material fuente en el vault.',
  ]
    .filter(Boolean)
    .join('\n')

  const provenanceLabel =
    step.evidenceKind === 'os_taxonomy'
      ? 'Sugerencia OS Taxonomy (pending_review)'
      : step.evidenceKind === 'ai'
        ? 'Generado / asistido por IA'
        : step.evidenceKind === 'manual'
          ? 'Editado manualmente'
          : step.bookmark?.vaultPath
            ? 'Contenido propio del Second Brain'
            : 'Grafo de prerrequisitos'

  return {
    step: {
      id: step.id,
      order: step.order,
      phase: step.phase,
      title: step.title,
      objective: step.objective,
      reason: step.reason,
      evidenceKind: step.evidenceKind,
      evidenceSource: step.evidenceSource,
      estimatedMin: step.estimatedMin,
    },
    source: step.bookmark
      ? {
          bookmarkId: step.bookmark.id,
          title: step.bookmark.title,
          text: step.bookmark.text,
          vaultPath: step.bookmark.vaultPath,
          sourceType: step.bookmark.sourceType,
          contentExcerpt: step.bookmark.content?.slice(0, 4000) ?? null,
        }
      : null,
    explanation,
    retrievalPrompt: `Sin mirar el material: ¿qué idea central de «${title}» recuerdas y por qué importa?`,
    applicationPrompt: `Aplica «${title}» a un caso real de tu trabajo o estudio en 3–5 oraciones.`,
    reflectionPrompt: `¿Qué te falta aún para dominar este paso? ¿Qué repasarías mañana?`,
    curriculum,
    progress: progress
      ? {
          status: progress.status,
          evidenceScore: progress.evidenceScore,
          lessonsDone: progress.lessonsDone,
          quizCorrect: progress.quizCorrect,
          quizTotal: progress.quizTotal,
          reflectionText: progress.reflectionText,
          lastDifficulty: progress.lastDifficulty,
          errorStreak: progress.errorStreak,
        }
      : null,
    provenanceLabel,
  }
}
