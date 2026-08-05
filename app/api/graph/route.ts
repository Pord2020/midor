import { NextResponse } from 'next/server'
import prisma from '@/lib/db'

/** Full vault graph: nodes + resolved wikilink edges (Obsidian-like). */
export async function GET() {
  const [nodes, links] = await Promise.all([
    prisma.bookmark.findMany({
      where: { source: 'vault' },
      select: {
        id: true,
        title: true,
        sourceType: true,
        area: true,
        vaultPath: true,
        text: true,
      },
      take: 2000,
    }),
    prisma.wikiLink.findMany({
      where: { toId: { not: null } },
      select: { fromId: true, toId: true, toSlug: true },
    }),
  ])

  return NextResponse.json({
    nodes,
    links,
    nodeCount: nodes.length,
    linkCount: links.length,
  })
}
