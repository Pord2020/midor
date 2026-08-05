import { NextRequest, NextResponse } from 'next/server'
import { streamAskAnswer } from '@/lib/ask'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 120

export async function POST(request: NextRequest): Promise<Response> {
  const body = (await request.json().catch(() => ({}))) as {
    question?: string
    history?: Array<{ role: string; content: string }>
  }
  const { question, history = [] } = body

  if (!question?.trim()) {
    return NextResponse.json({ error: 'question required' }, { status: 400 })
  }

  return streamAskAnswer({ question: question.trim(), history })
}
