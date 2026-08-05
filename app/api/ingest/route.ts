import { NextRequest, NextResponse } from 'next/server'
import prisma from '@/lib/db'
import { resolveAIClient } from '@/lib/ai-client'
import { getActiveModel } from '@/lib/settings'
import { parseVideoId, fetchTranscriptText, derivePageId, buildLearningClass, buildLearningNote, LearningClass } from '@/lib/ytvault'

function renderMarkdown(cls: LearningClass, sourceId: string, sourceUrl: string, sourceType: string): string {
  const created = new Date().toISOString()
  const idLine = sourceType === 'youtube' ? `video_id: "${sourceId}"` : `source_id: "${sourceId}"`
  const tags = cls.suggested_tags.map(t => `  - ${t}`).join('\n') || '  - aprendizaje'
  const summary = cls.summary_sections
    .map(s => `### ${s.heading}\n\n${s.content}`)
    .join('\n\n') || '_Sin resumen._'
  const concepts = cls.key_concepts.map(c => `- ${c}`).join('\n') || '- _Sin conceptos._'
  const glossary = cls.glossary
    .map(g => `| ${g.term} | ${g.definition} |`)
    .join('\n') || '| - | - |'
  const questions = cls.review_questions
    .map((q, i) => `${i + 1}. ${q}`)
    .join('\n') || '1. _Sin preguntas._'
  const objectives = cls.learning_objectives
    .map(o => `- ${o}`)
    .join('\n') || '- _Sin objetivos definidos._'
  const quotes = cls.memorable_quotes
    .map(q => `> "${q}"`)
    .join('\n') || '_Sin citas destacadas._'
  const resources = cls.mentioned_resources
    .map(r => `- ${r}`)
    .join('\n') || '_Ninguno mencionado._'
  const speaker = cls.speaker ? `speaker: "${cls.speaker}"` : ''
  const synthesis = cls.synthesis_3_sentences || '_Sin síntesis._'

  return `---
title: "${cls.title}"
${idLine}
source_url: "${sourceUrl}"
source_type: "${sourceType}"
${speaker}
area: "${cls.suggested_area}"
status: "por ver"
tags:
${tags}
created_at: "${created}"
---

# ${cls.title}

## En 3 frases

${synthesis}

## Objetivos de aprendizaje

${objectives}

## Resumen

${summary}

## Conceptos clave

${concepts}

## Citas destacadas

${quotes}

## Recursos mencionados

${resources}

## Glosario

| Término | Definición |
| ------- | ---------- |
${glossary}

## Preguntas de repaso

${questions}

## Impacto personal

> _¿Cómo cambia esto mi forma de pensar o actuar?_

## Tareas / Lo que haré

- [ ]
`
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  try {
    const body = await request.json()
    const { url, title, content } = body

    if (!url) {
      return NextResponse.json({ error: 'URL is required' }, { status: 400 })
    }

    let sourceType: 'youtube' | 'webpage'
    let sourceId: string
    let learningClass: LearningClass
    let text: string

    const client = await resolveAIClient()
    const model = await getActiveModel()
    const generate = async (prompt: string): Promise<string> => {
      const response = await client.createMessage({
        model,
        max_tokens: 4096,
        messages: [{ role: 'user', content: prompt }]
      })
      return response.text
    }

    if (!content) {
      // YouTube video
      sourceType = 'youtube'
      sourceId = parseVideoId(url)
      const transcript = await fetchTranscriptText(sourceId)
      learningClass = await buildLearningClass('', url, transcript, generate)
      text = learningClass.synthesis_3_sentences
    } else {
      // Web page
      sourceType = 'webpage'
      sourceId = derivePageId(url)
      const pageTitle = title || url
      learningClass = await buildLearningNote('', url, pageTitle, content, generate)
      text = learningClass.synthesis_3_sentences
    }

    // Check if already exists
    const existing = await prisma.bookmark.findUnique({
      where: { sourceId }
    })

    if (existing) {
      return NextResponse.json({ status: 'ok', message: 'Already ingested' })
    }

    // Create bookmark
    await prisma.bookmark.create({
      data: {
        sourceId,
        sourceType,
        title: learningClass.title,
        content: renderMarkdown(learningClass, sourceId, url, sourceType),
        text,
        authorName: learningClass.speaker,
        learningNote: JSON.stringify(learningClass)
      }
    })

    return NextResponse.json({ status: 'ok', message: 'Ingested successfully' })
  } catch (err) {
    console.error('Ingest error:', err)
    return NextResponse.json(
      { status: 'error', message: err instanceof Error ? err.message : String(err) },
      { status: 500 }
    )
  }
}
