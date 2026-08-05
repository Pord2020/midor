import fs from 'fs/promises'
import path from 'path'
import prisma from '@/lib/db'
import { DEFAULT_VAULT_PATH } from '@/lib/vault-paths'

export async function exportLearningGraphToVault(vaultPath = DEFAULT_VAULT_PATH) {
  const topics = await prisma.bookmark.findMany({
    where: { sourceType: { in: ['concepto', 'entidad'] } },
    select: {
      id: true,
      title: true,
      text: true,
      area: true,
      sourceType: true,
      vaultPath: true,
      sourceId: true,
    },
  })
  const deps = await prisma.prerequisiteEdge.findMany()

  const payload = {
    version: '1',
    generatedAt: new Date().toISOString(),
    topicCount: topics.length,
    topics: topics.map((t) => ({
      id: t.id,
      type: t.sourceType === 'entidad' ? 'ENTITY' : 'CONCEPTUAL',
      subject: t.area ?? 'Otros',
      domain: t.area,
      name: t.title,
      description: t.text,
      vaultPath: t.vaultPath ?? t.sourceId,
      evidence: [`Puede explicar: ${t.title}`],
      standards: [],
    })),
    dependencyCount: deps.length,
    dependencies: deps.map((d) => ({
      topicId: d.topicId,
      prerequisiteId: d.prerequisiteId,
      strength: d.strength,
      reason: d.reason,
      source: d.source,
    })),
  }

  const outDir = path.join(vaultPath, 'wiki', 'learning')
  await fs.mkdir(outDir, { recursive: true })
  await fs.writeFile(
    path.join(outDir, 'taxonomy.json'),
    JSON.stringify(payload, null, 2),
    'utf8',
  )
  return path.join(outDir, 'taxonomy.json')
}
