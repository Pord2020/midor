/**
 * Generate a robust, teaching-oriented curriculum from a vault node.
 * Not a 3-line summary — lessons, exercises, evaluations, study plan.
 */

import prisma from '@/lib/db'
import { resolveAIClient } from '@/lib/ai-client'
import { getActiveModel } from '@/lib/settings'

export type CurriculumPayload = {
  title: string
  summary: string
  level: string
  lessons: Array<{ title: string; bodyMd: string; durationMin?: number }>
  exercises: Array<{
    title: string
    prompt: string
    solution?: string
    difficulty?: string
  }>
  quizzes: Array<{
    question: string
    answer: string
    explanation?: string
    kind?: string
    choices?: string[]
  }>
}

function stripFences(text: string): string {
  return text
    .trim()
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/```$/i, '')
    .trim()
}

export async function getCurriculumForBookmark(bookmarkId: string) {
  return prisma.learningCurriculum.findUnique({
    where: { bookmarkId },
    include: {
      lessons: { orderBy: { order: 'asc' } },
      exercises: { orderBy: { order: 'asc' } },
      quizzes: { orderBy: { order: 'asc' } },
    },
  })
}

export async function generateCurriculum(
  bookmarkId: string,
  opts: { force?: boolean } = {},
) {
  const note = await prisma.bookmark.findUnique({
    where: { id: bookmarkId },
    include: { categories: { include: { category: true } } },
  })
  if (!note) throw new Error('Nodo no encontrado')

  const existing = await prisma.learningCurriculum.findUnique({
    where: { bookmarkId },
  })
  if (existing && !opts.force && existing.status === 'ready') {
    return getCurriculumForBookmark(bookmarkId)
  }

  // Mark generating
  const curriculum = await prisma.learningCurriculum.upsert({
    where: { bookmarkId },
    create: {
      bookmarkId,
      title: note.title ?? note.sourceId,
      summary: 'Generando plan de estudios…',
      status: 'generating',
      level: 'intermedio',
    },
    update: { status: 'generating', summary: 'Regenerando plan de estudios…' },
  })

  const sourceBody = (note.content ?? note.text).slice(0, 12_000)
  const cats = note.categories.map((c) => c.category.name).join(', ')

  const client = await resolveAIClient()
  const model = await getActiveModel()

  const prompt = `Eres un diseñador instruccional y profesor experto. A partir de la NOTA de un second brain, construye un PLAN DE ESTUDIOS robusto en español.

NO devuelvas un resumen de 3 líneas. El contenido de cada lección debe ENSEÑAR: explicar el concepto, dar contexto, ejemplos, analogías, errores comunes y cómo aplicarlo. Si la nota es corta, expande con conocimiento canónico del dominio (marcando qué es inferencia pedagógica vs literal de la fuente).

NOTA
Título: ${note.title ?? note.sourceId}
Tipo: ${note.sourceType}
Área: ${note.area ?? 'n/a'}
Categorías: ${cats || 'n/a'}
Contenido:
---
${sourceBody}
---

Devuelve SOLO un JSON (sin markdown) con esta forma exacta:
{
  "title": "título del módulo",
  "summary": "objetivos de aprendizaje en 2-4 oraciones + qué sabrás hacer al terminar",
  "level": "intro" | "intermedio" | "avanzado",
  "lessons": [
    {
      "title": "…",
      "bodyMd": "markdown largo (mínimo ~250 palabras por lección): explicación, ejemplo, analogía, checklist",
      "durationMin": 12
    }
  ],
  "exercises": [
    {
      "title": "…",
      "prompt": "enunciado accionable",
      "solution": "solución o rúbrica de evaluación",
      "difficulty": "easy" | "medium" | "hard"
    }
  ],
  "quizzes": [
    {
      "question": "…",
      "answer": "respuesta correcta completa",
      "explanation": "por qué es correcta / matices",
      "kind": "open" | "mcq",
      "choices": ["solo si mcq", "…"]
    }
  ]
}

Reglas de calidad:
- 3 a 6 lecciones ordenadas de fundamentos → aplicación
- 2 a 5 ejercicios prácticos
- 4 a 8 ítems de evaluación
- bodyMd de lecciones: denso, enseñable, con subtítulos ##
- No inventes citas falsas; si amplías, dilo en el texto
- Español claro, tono de clase buena (no marketing)`

  try {
    const res = await client.createMessage({
      model,
      max_tokens: 8000,
      messages: [{ role: 'user', content: prompt }],
    })

    let payload: CurriculumPayload
    try {
      payload = JSON.parse(stripFences(res.text)) as CurriculumPayload
    } catch {
      throw new Error('La IA no devolvió JSON válido de curriculum')
    }

    // Replace children
    await prisma.$transaction([
      prisma.learningLesson.deleteMany({ where: { curriculumId: curriculum.id } }),
      prisma.learningExercise.deleteMany({ where: { curriculumId: curriculum.id } }),
      prisma.learningQuizItem.deleteMany({ where: { curriculumId: curriculum.id } }),
    ])

    const lessons = (payload.lessons ?? []).slice(0, 8)
    const exercises = (payload.exercises ?? []).slice(0, 8)
    const quizzes = (payload.quizzes ?? []).slice(0, 12)

    await prisma.learningCurriculum.update({
      where: { id: curriculum.id },
      data: {
        title: payload.title || note.title || note.sourceId,
        summary: payload.summary || note.text.slice(0, 400),
        level: payload.level || 'intermedio',
        status: 'ready',
        rawJson: JSON.stringify(payload),
        lessons: {
          create: lessons.map((l, i) => ({
            order: i + 1,
            title: l.title,
            bodyMd: l.bodyMd,
            durationMin: l.durationMin ?? 10,
          })),
        },
        exercises: {
          create: exercises.map((e, i) => ({
            order: i + 1,
            title: e.title,
            prompt: e.prompt,
            solution: e.solution ?? null,
            difficulty: e.difficulty ?? 'medium',
          })),
        },
        quizzes: {
          create: quizzes.map((q, i) => ({
            order: i + 1,
            question: q.question,
            answer: q.answer,
            explanation: q.explanation ?? null,
            kind: q.kind ?? 'open',
            choicesJson: q.choices ? JSON.stringify(q.choices) : null,
          })),
        },
      },
    })

    return getCurriculumForBookmark(bookmarkId)
  } catch (e) {
    await prisma.learningCurriculum.update({
      where: { id: curriculum.id },
      data: {
        status: 'error',
        summary: e instanceof Error ? e.message : String(e),
      },
    })
    throw e
  }
}

/** Tutor Q&A scoped to a curriculum (not global Ask). */
export async function askCurriculum(
  curriculumId: string,
  question: string,
): Promise<{ answer: string }> {
  const cur = await prisma.learningCurriculum.findUnique({
    where: { id: curriculumId },
    include: {
      lessons: { orderBy: { order: 'asc' } },
      exercises: { orderBy: { order: 'asc' } },
      quizzes: { orderBy: { order: 'asc' } },
      messages: { orderBy: { createdAt: 'desc' }, take: 8 },
    },
  })
  if (!cur) throw new Error('Curriculum no encontrado')

  await prisma.curriculumMessage.create({
    data: { curriculumId, role: 'user', content: question },
  })

  const lessonDigest = cur.lessons
    .map((l) => `### ${l.title}\n${l.bodyMd.slice(0, 2000)}`)
    .join('\n\n')
    .slice(0, 14_000)

  const history = [...cur.messages].reverse()
    .map((m) => `${m.role}: ${m.content}`)
    .join('\n')

  const client = await resolveAIClient()
  const model = await getActiveModel()

  const res = await client.createMessage({
    model,
    max_tokens: 2500,
    messages: [
      {
        role: 'user',
        content: `Eres el tutor de ESTE módulo de estudio (no del resto de la plataforma).
Responde solo con base en el plan de estudios y el material de las lecciones. Si falta info, dilo y enseña lo más cercano.

MÓDULO: ${cur.title}
RESUMEN: ${cur.summary}
NIVEL: ${cur.level}

LECCIONES:
${lessonDigest}

HISTORIAL RECIENTE:
${history || '(vacío)'}

PREGUNTA DEL ESTUDIANTE:
${question}

Responde en español, con estructura clara (pasos / bullets si ayuda), sin inventar que algo está en el material si no lo está.`,
      },
    ],
  })

  const answer = res.text.trim()
  await prisma.curriculumMessage.create({
    data: { curriculumId, role: 'assistant', content: answer },
  })
  return { answer }
}
