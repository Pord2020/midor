import prisma from '@/lib/db'
import { resolveAIClient } from '@/lib/ai-client'
import { getActiveModel } from '@/lib/settings'

export async function generateCardsForBookmark(bookmarkId: string, count = 3) {
  const note = await prisma.bookmark.findUnique({ where: { id: bookmarkId } })
  if (!note) throw new Error('Note not found')

  const body = (note.content ?? note.text).slice(0, 6000)
  const client = await resolveAIClient()
  const model = await getActiveModel()

  const prompt = `Eres un tutor. Genera ${count} tarjetas de aprendizaje (JSON array) a partir de esta nota del second brain.

Título: ${note.title ?? note.sourceId}
Tipo: ${note.sourceType}
Área: ${note.area ?? 'n/a'}
Contenido:
---
${body}
---

Devuelve SOLO un JSON array, sin markdown, con objetos:
{ "front": "pregunta o prompt", "back": "respuesta clara y completa", "cardType": "qa" | "cloze" | "explain" }

Reglas:
- front/back en español
- enfócate en lo accionable y conceptos nucleares
- no inventes hechos que no estén en la nota
- una idea por tarjeta`

  const res = await client.createMessage({
    model,
    max_tokens: 2000,
    messages: [{ role: 'user', content: prompt }],
  })

  let cards: Array<{ front: string; back: string; cardType?: string }> = []
  try {
    const text = res.text.trim().replace(/^```json\s*/i, '').replace(/```$/i, '').trim()
    cards = JSON.parse(text)
  } catch {
    cards = [
      {
        front: `¿Qué es ${note.title ?? 'este concepto'}?`,
        back: note.text,
        cardType: 'qa',
      },
    ]
  }

  const created = []
  for (const c of cards.slice(0, count)) {
    const row = await prisma.learningCard.create({
      data: {
        bookmarkId,
        front: c.front,
        back: c.back,
        cardType: c.cardType ?? 'qa',
        source: 'ai',
        dueAt: new Date(),
      },
    })
    created.push(row)
  }
  return created
}
