import { NextRequest, NextResponse } from 'next/server'
import {
  askCurriculum,
  generateCurriculum,
  getCurriculumForBookmark,
} from '@/lib/learning/curriculum'
import { internalApiError } from '@/lib/api-error'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 120

/** GET ?bookmarkId=… → curriculum if exists */
export async function GET(req: NextRequest) {
  const bookmarkId = req.nextUrl.searchParams.get('bookmarkId')
  if (!bookmarkId) {
    return NextResponse.json({ error: 'bookmarkId required' }, { status: 400 })
  }
  const cur = await getCurriculumForBookmark(bookmarkId)
  return NextResponse.json({ curriculum: cur })
}

/**
 * POST { bookmarkId, force? } → generate curriculum
 * POST { curriculumId, question } → scoped Q&A
 */
export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      bookmarkId?: string
      force?: boolean
      curriculumId?: string
      question?: string
    }

    if (body.curriculumId && body.question?.trim()) {
      const { answer } = await askCurriculum(body.curriculumId, body.question.trim())
      return NextResponse.json({ answer })
    }

    if (!body.bookmarkId) {
      return NextResponse.json({ error: 'bookmarkId or (curriculumId+question) required' }, { status: 400 })
    }

    const curriculum = await generateCurriculum(body.bookmarkId, { force: !!body.force })
    return NextResponse.json({ curriculum })
  } catch (e) {
    return internalApiError('learn.curriculum.post', e, 'No se pudo completar la operación de aprendizaje.')
  }
}
