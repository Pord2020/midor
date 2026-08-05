import { NextRequest, NextResponse } from 'next/server'
import prisma from '@/lib/db'

const KEY = 'feedStudyState'

interface FeedState {
  passed: string[]
  deepen: string[]
  updatedAt: string
}

async function readState(): Promise<FeedState> {
  const row = await prisma.setting.findUnique({ where: { key: KEY } })
  if (!row?.value) {
    return { passed: [], deepen: [], updatedAt: new Date().toISOString() }
  }
  try {
    const parsed = JSON.parse(row.value) as FeedState
    return {
      passed: Array.isArray(parsed.passed) ? parsed.passed : [],
      deepen: Array.isArray(parsed.deepen) ? parsed.deepen : [],
      updatedAt: parsed.updatedAt ?? new Date().toISOString(),
    }
  } catch {
    return { passed: [], deepen: [], updatedAt: new Date().toISOString() }
  }
}

async function writeState(state: FeedState) {
  const value = JSON.stringify({ ...state, updatedAt: new Date().toISOString() })
  await prisma.setting.upsert({
    where: { key: KEY },
    create: { key: KEY, value },
    update: { value },
  })
}

export async function GET() {
  const state = await readState()
  return NextResponse.json(state)
}

/**
 * POST { action: 'pass' | 'deepen' | 'reset', nodeId?: string }
 */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as {
    action?: 'pass' | 'deepen' | 'reset' | 'unpass'
    nodeId?: string
  }

  const state = await readState()

  if (body.action === 'reset') {
    await writeState({ passed: [], deepen: [], updatedAt: new Date().toISOString() })
    return NextResponse.json({ passed: [], deepen: [] })
  }

  if (!body.nodeId) {
    return NextResponse.json({ error: 'nodeId required' }, { status: 400 })
  }

  const id = body.nodeId

  if (body.action === 'pass') {
    if (!state.passed.includes(id)) state.passed.push(id)
    state.deepen = state.deepen.filter((x) => x !== id)
    try {
      const { incrMetric } = await import('@/lib/metrics')
      void incrMetric('feed_pass_count')
    } catch { /* */ }
  } else if (body.action === 'deepen') {
    if (!state.deepen.includes(id)) state.deepen.push(id)
    // keep in passed? no — deepen is positive interest
    state.passed = state.passed.filter((x) => x !== id)
    try {
      const { incrMetric } = await import('@/lib/metrics')
      void incrMetric('feed_deepen_count')
    } catch { /* */ }
  } else if (body.action === 'unpass') {
    state.passed = state.passed.filter((x) => x !== id)
  } else {
    return NextResponse.json({ error: 'Invalid action' }, { status: 400 })
  }

  // Cap lists to avoid unbounded growth
  state.passed = state.passed.slice(-500)
  state.deepen = state.deepen.slice(-200)

  await writeState(state)
  return NextResponse.json(state)
}
