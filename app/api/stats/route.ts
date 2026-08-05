import { NextResponse } from 'next/server'
import prisma from '@/lib/db'

export async function GET(): Promise<NextResponse> {
  try {
    const [
      totalBookmarks,
      vaultCount,
      bookmarkCount,
      likeCount,
      totalCategories,
      totalMedia,
      uncategorizedCount,
      recentBookmarks,
      topCategoriesRaw,
      pendingCount,
    ] = await Promise.all([
      prisma.bookmark.count(),
      prisma.bookmark.count({ where: { source: 'vault' } }),
      prisma.bookmark.count({ where: { source: 'bookmark' } }),
      prisma.bookmark.count({ where: { source: 'like' } }),
      prisma.category.count(),
      prisma.mediaItem.count(),
      prisma.bookmark.count({ where: { enrichedAt: null } }),
      prisma.bookmark.findMany({
        where: { source: 'vault' },
        take: 5,
        orderBy: { updatedAt: 'desc' },
        include: {
          mediaItems: {
            select: { id: true, type: true, url: true, thumbnailUrl: true },
          },
          categories: {
            include: {
              category: {
                select: { id: true, name: true, slug: true, color: true },
              },
            },
          },
        },
      }),
      prisma.category.findMany({
        include: {
          _count: { select: { bookmarks: true } },
        },
        orderBy: {
          bookmarks: { _count: 'desc' },
        },
        take: 5,
      }),
      prisma.bookmark.count({
        where: {
          source: 'vault',
          OR: [{ status: 'por procesar' }, { status: 'por ver' }],
        },
      }),
    ])

    const formattedRecent = recentBookmarks.map((b) => ({
      id: b.id,
      sourceId: b.sourceId,
      sourceType: b.sourceType,
      title: b.title,
      content: b.content,
      text: b.text,
      authorHandle: b.authorHandle,
      authorName: b.authorName,
      tweetCreatedAt: b.tweetCreatedAt?.toISOString() ?? null,
      importedAt: b.importedAt.toISOString(),
      mediaItems: b.mediaItems,
      categories: b.categories.map((bc) => ({
        id: bc.category.id,
        name: bc.category.name,
        slug: bc.category.slug,
        color: bc.category.color,
        confidence: bc.confidence,
      })),
    }))

    const topCategories = topCategoriesRaw.map((cat) => ({
      name: cat.name,
      slug: cat.slug,
      color: cat.color,
      count: cat._count.bookmarks,
    }))

    return NextResponse.json({
      // Midor
      totalNodes: vaultCount || totalBookmarks,
      vaultCount,
      pendingCount,
      // legacy aliases (nav / old clients)
      totalBookmarks: vaultCount || totalBookmarks,
      bookmarkCount,
      likeCount,
      totalCategories,
      totalMedia,
      uncategorizedCount,
      recentBookmarks: formattedRecent,
      topCategories,
    })
  } catch (err) {
    console.error('Stats fetch error:', err)
    return NextResponse.json(
      { error: `Failed to fetch stats: ${err instanceof Error ? err.message : String(err)}` },
      { status: 500 }
    )
  }
}
