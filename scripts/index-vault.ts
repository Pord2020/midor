import { indexVault } from '../lib/vault-indexer'
import prisma from '../lib/db'

async function main() {
  await prisma.setting.upsert({
    where: { key: 'aiProvider' },
    create: { key: 'aiProvider', value: 'xai' },
    update: { value: 'xai' },
  })
  await prisma.setting.upsert({
    where: { key: 'xaiModel' },
    create: { key: 'xaiModel', value: 'grok-4.5' },
    update: { value: 'grok-4.5' },
  })

  const s = await indexVault()
  console.log(
    JSON.stringify(
      {
        scanned: s.scanned,
        upserted: s.upserted,
        purged: s.purged,
        pendingProcess: s.pendingProcess,
        links: s.links,
        categories: s.categories,
        errors: s.errors.slice(0, 8),
      },
      null,
      2,
    ),
  )
  process.exit(0)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
