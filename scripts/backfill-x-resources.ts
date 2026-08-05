/**
 * Backfill: force "## 🔗 Recursos enlazados" on every raw/x note,
 * resolve t.co shortlinks, always include primary post URL.
 *
 * Usage: npx tsx scripts/backfill-x-resources.ts
 */
import fs from 'fs/promises'
import path from 'path'
import { ensureLinkedResourcesInMarkdownAsync } from '../lib/vault/ensure-linked-resources'
import { DEFAULT_VAULT_PATH } from '../lib/vault-paths'

async function main() {
  const vault =
    process.env.MIDOR_VAULT_PATH ||
    process.env.VAULT_PATH ||
    DEFAULT_VAULT_PATH
  const xDir = path.join(vault, 'raw', 'x')

  let entries: string[]
  try {
    entries = await fs.readdir(xDir)
  } catch (e) {
    console.error('No raw/x directory at', xDir, e)
    process.exit(1)
  }

  let scanned = 0
  let updated = 0
  let withLinks = 0
  let withPrimary = 0
  const samples: Array<{ file: string; n: number; primary?: string }> = []

  for (const name of entries) {
    if (!name.endsWith('.md') || name.startsWith('_')) continue
    const abs = path.join(xDir, name)
    const st = await fs.stat(abs)
    if (!st.isFile()) continue

    scanned++
    const raw = await fs.readFile(abs, 'utf8')
    const rel = `raw/x/${name}`
    const fileTitle = name.replace(/\.md$/, '')
    const { md, changed, resources } = await ensureLinkedResourcesInMarkdownAsync(
      raw,
      rel,
      fileTitle,
    )

    if (resources.some((r) => r.isPrimary)) withPrimary++
    const extras = resources.filter((r) => !r.isPrimary)
    if (extras.length > 0) {
      withLinks++
      if (samples.length < 8) {
        samples.push({
          file: name,
          n: resources.length,
          primary: resources.find((r) => r.isPrimary)?.url,
        })
      }
    }

    if (changed) {
      await fs.writeFile(abs, md, 'utf8')
      updated++
    }
  }

  console.log(
    JSON.stringify(
      {
        vault,
        scanned,
        updated,
        withPrimary,
        withExternalLinks: withLinks,
        samples,
        next: 'npm run sync:vault',
      },
      null,
      2,
    ),
  )
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
