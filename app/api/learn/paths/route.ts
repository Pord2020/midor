import { NextRequest, NextResponse } from 'next/server'
import prisma from '@/lib/db'
import {
  buildLearningPath,
  getNodeLearningContext,
  inferPrerequisites,
  exportLearningGraphToVault,
} from '@/lib/learning'

export async function GET(request: NextRequest) {
  const seedId = request.nextUrl.searchParams.get('seedId')
  const nodeId = request.nextUrl.searchParams.get('nodeId')
  const graph = request.nextUrl.searchParams.get('graph') === '1'

  if (graph) {
    // Universe = concepts + entities only (not raw posts)
    const [topics, dependencies] = await Promise.all([
      prisma.bookmark.findMany({
        where: { sourceType: { in: ['concepto', 'entidad'] } },
        select: {
          id: true,
          title: true,
          text: true,
          area: true,
          sourceType: true,
          vaultPath: true,
        },
        take: 500,
      }),
      prisma.prerequisiteEdge.findMany({
        include: {
          topic: { select: { title: true } },
          prerequisite: { select: { title: true } },
        },
      }),
    ])
    return NextResponse.json({
      version: '1',
      topicCount: topics.length,
      dependencyCount: dependencies.length,
      topics,
      dependencies: dependencies.map((d) => ({
        topicId: d.topicId,
        prerequisiteId: d.prerequisiteId,
        strength: d.strength,
        reason: d.reason,
        source: d.source,
        topicName: d.topic.title,
        prerequisiteName: d.prerequisite.title,
      })),
    })
  }

  // Full learning context for Universe side panel
  if (nodeId) {
    const ctx = await getNodeLearningContext(nodeId)
    return NextResponse.json(ctx)
  }

  if (seedId) {
    const path = await buildLearningPath(seedId)
    return NextResponse.json({ path })
  }

  // list conceptos as path seeds
  const seeds = await prisma.bookmark.findMany({
    where: { sourceType: 'concepto' },
    select: { id: true, title: true, area: true, text: true },
    orderBy: { title: 'asc' },
    take: 100,
  })
  return NextResponse.json({ seeds })
}

export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as {
    action?: 'infer' | 'compile' | 'export' | 'upsert-edge' | 'delete-edge'
    area?: string
    limit?: number
    topicId?: string
    prerequisiteId?: string
    strength?: string
    reason?: string
    edgeId?: string
  }

  if (body.action === 'infer' || body.action === 'compile') {
    const result = await inferPrerequisites({
      area: body.area,
      limit: body.limit ?? 200,
      full: true,
    })
    return NextResponse.json(result)
  }

  if (body.action === 'export') {
    const out = await exportLearningGraphToVault()
    return NextResponse.json({ path: out })
  }

  if (body.action === 'upsert-edge' && body.topicId && body.prerequisiteId) {
    const edge = await prisma.prerequisiteEdge.upsert({
      where: {
        topicId_prerequisiteId: {
          topicId: body.topicId,
          prerequisiteId: body.prerequisiteId,
        },
      },
      create: {
        topicId: body.topicId,
        prerequisiteId: body.prerequisiteId,
        strength: body.strength === 'hard' ? 'hard' : 'soft',
        reason: body.reason ?? 'Editado manualmente',
        source: 'manual',
      },
      update: {
        strength: body.strength === 'hard' ? 'hard' : 'soft',
        reason: body.reason,
        source: 'manual',
      },
    })
    await exportLearningGraphToVault()
    return NextResponse.json({ edge })
  }

  if (body.action === 'delete-edge' && body.edgeId) {
    await prisma.prerequisiteEdge.delete({ where: { id: body.edgeId } })
    await exportLearningGraphToVault()
    return NextResponse.json({ ok: true })
  }

  return NextResponse.json({ error: 'Invalid action' }, { status: 400 })
}
