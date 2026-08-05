import { NextRequest, NextResponse } from 'next/server'
import prisma from '@/lib/db'
import { parseEntities, resolveResources } from '@/lib/resource'

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params

  const node = await prisma.bookmark.findUnique({
    where: { id },
    include: {
      categories: {
        include: { category: { select: { id: true, name: true, slug: true, color: true } } },
      },
      cards: {
        select: { id: true, front: true, dueAt: true, repetitions: true },
        take: 5,
        orderBy: { dueAt: 'asc' },
      },
      prereqFrom: {
        include: {
          prerequisite: { select: { id: true, title: true, sourceType: true, area: true } },
        },
        take: 20,
      },
      prereqTo: {
        include: {
          topic: { select: { id: true, title: true, sourceType: true, area: true } },
        },
        take: 20,
      },
    },
  })

  if (!node) {
    return NextResponse.json({ error: 'Nodo no encontrado' }, { status: 404 })
  }

  const links = await prisma.wikiLink.findMany({
    where: { fromId: id },
    take: 40,
  })

  const linkedIds = links.map((l) => l.toId).filter(Boolean) as string[]
  const linkedNodes =
    linkedIds.length > 0
      ? await prisma.bookmark.findMany({
          where: { id: { in: linkedIds } },
          select: { id: true, title: true, sourceType: true, area: true, vaultPath: true },
        })
      : []

  const meta = parseEntities(node.entities)
  const resources = resolveResources({
    entities: node.entities,
    content: node.content,
    sourceUrl: meta.sourceUrl,
    origin: meta.origin,
    title: node.title,
  })

  return NextResponse.json({
    node: {
      id: node.id,
      title: node.title,
      text: node.text,
      content: node.content,
      sourceType: node.sourceType,
      source: node.source,
      area: node.area,
      vaultPath: node.vaultPath ?? node.sourceId,
      status: node.status,
      authorHandle: node.authorHandle,
      authorName: node.authorName,
      sourceUrl: meta.sourceUrl,
      origin: meta.origin,
      resources,
      entities: node.entities,
      semanticTags: node.semanticTags,
      importedAt: node.importedAt.toISOString(),
      updatedAt: node.updatedAt.toISOString(),
      categories: node.categories.map((c) => ({
        id: c.category.id,
        name: c.category.name,
        slug: c.category.slug,
        color: c.category.color,
      })),
    },
    prerequisites: node.prereqFrom.map((e) => ({
      id: e.prerequisite.id,
      title: e.prerequisite.title,
      sourceType: e.prerequisite.sourceType,
      area: e.prerequisite.area,
      strength: e.strength,
      reason: e.reason,
    })),
    unlocks: node.prereqTo.map((e) => ({
      id: e.topic.id,
      title: e.topic.title,
      sourceType: e.topic.sourceType,
      area: e.topic.area,
      strength: e.strength,
      reason: e.reason,
    })),
    wikilinks: linkedNodes,
    unresolvedLinks: links.filter((l) => !l.toId).map((l) => l.toSlug),
  })
}
