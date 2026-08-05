/**
 * Export bookmarks / collections to Obsidian-compatible Markdown files.
 * Supports both ZIP export and direct vault folder export.
 */
import JSZip from 'jszip'
import fs from 'fs/promises'
import path from 'path'
import { fileURLToPath } from 'url'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const DEFAULT_VAULT_PATH = path.join(__dirname, '..', 'vault')

export interface ExportableBookmark {
  id: string
  sourceId: string
  sourceType: string
  title?: string | null
  content?: string | null
  text: string
  authorHandle?: string | null
  authorName?: string | null
  tweetCreatedAt: string | null
  importedAt: string
  semanticTags: string | null
  entities: string | null
  repoMeta: string | null
  highlights: string | null
  categories: Array<{ name: string; slug: string }>
}

function slugify(text: string | null | undefined): string {
  if (!text) return 'untitled'
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
}

function parseTags(semanticTags: string | null): string[] {
  if (!semanticTags) return []
  try { return JSON.parse(semanticTags) as string[] } catch { return [] }
}

function buildMarkdown(b: ExportableBookmark): string {
  const tags = parseTags(b.semanticTags)
  const cats = b.categories.map((c) => c.slug)
  const allTags = [...new Set([...tags.slice(0, 10), ...cats])]
    .map((t) => t.replace(/\s+/g, '-').toLowerCase())

  let repoBlock = ''
  if (b.repoMeta) {
    try {
      const r = JSON.parse(b.repoMeta) as { fullName: string; stars: number; description: string | null; language: string | null }
      repoBlock = `\n## GitHub Repo\n- **${r.fullName}** — ⭐ ${r.stars}${r.language ? ` · ${r.language}` : ''}\n${r.description ? `- ${r.description}\n` : ''}- [Open on GitHub](https://github.com/${r.fullName})\n`
    } catch { /* skip */ }
  }

  let highlightsBlock = ''
  if (b.highlights) {
    try {
      const hl = JSON.parse(b.highlights) as Array<{ text: string; note: string }>
      if (hl.length > 0) {
        highlightsBlock = `\n## Highlights\n${hl.map((h) => `> ${h.text}\n${h.note ? `\n*Note: ${h.note}*` : ''}`).join('\n\n')}\n`
      }
    } catch { /* skip */ }
  }

  let url = ''
  let sourceName = b.sourceType
  const title = b.title || b.text.slice(0, 100)

  if (b.sourceType === 'twitter') {
    url = `https://twitter.com/${b.authorHandle}/status/${b.sourceId}`
    sourceName = 'X/Twitter'
  } else if (b.sourceType === 'youtube') {
    url = `https://www.youtube.com/watch?v=${b.sourceId}`
    sourceName = 'YouTube'
  } else if (b.sourceType === 'webpage') {
    url = b.content || b.sourceId || ''
    sourceName = 'Web Page'
  }

  const date = b.tweetCreatedAt ? new Date(b.tweetCreatedAt).toISOString().slice(0, 10) : new Date(b.importedAt).toISOString().slice(0, 10)

  const frontmatter = [
    '---',
    `source: ${b.sourceType}`,
    `source_id: "${b.sourceId}"`,
    b.authorHandle ? `author: "@${b.authorHandle}"` : '',
    b.authorName ? `author_name: "${b.authorName.replace(/"/g, '\\"')}"` : '',
    url ? `url: "${url}"` : '',
    `date: ${date}`,
    `imported: ${new Date(b.importedAt).toISOString().slice(0, 10)}`,
    allTags.length > 0 ? `tags: [${allTags.map((t) => `"${t}"`).join(', ')}]` : '',
    b.categories.length > 0 ? `categories: [${b.categories.map((c) => `"${c.name}"`).join(', ')}]` : '',
    '---',
  ].filter(Boolean).join('\n')

  return `${frontmatter}\n\n# ${title}\n\n${b.text}\n\n${url ? `— [View on ${sourceName}](${url})\n` : ''}${repoBlock}${highlightsBlock}`
}

export async function exportToObsidianZip(
  bookmarks: ExportableBookmark[],
  folderName = 'Siftly Export',
): Promise<Buffer> {
  const zip = new JSZip()
  const folder = zip.folder(folderName)!

  const usedNames = new Set<string>()

  for (const b of bookmarks) {
    const prefix = b.tweetCreatedAt
      ? new Date(b.tweetCreatedAt).toISOString().slice(0, 10)
      : new Date(b.importedAt).toISOString().slice(0, 10)
    const base = `${prefix}-${slugify(b.authorHandle)}-${slugify(b.text.slice(0, 40))}`
    let name = `${base}.md`
    let counter = 1
    while (usedNames.has(name)) { name = `${base}-${counter++}.md` }
    usedNames.add(name)

    folder.file(name, buildMarkdown(b))
  }

  // Add a README
  folder.file('_README.md', `# Siftly Export\n\nGenerated: ${new Date().toISOString().slice(0, 10)}\nBookmarks: ${bookmarks.length}\n\nEach file is a tweet bookmark with YAML frontmatter for Obsidian.\n\n## Suggested Setup\n1. Copy this folder into your Obsidian vault\n2. Use the Dataview plugin to query by tags/author/date\n3. Tags are derived from AI-generated semantic tags\n`)

  return Buffer.from(await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }))
}

export async function exportToVault(
  bookmarks: ExportableBookmark[],
  vaultPath: string = DEFAULT_VAULT_PATH,
): Promise<void> {
  await fs.mkdir(path.join(vaultPath, 'wiki', 'sources'), { recursive: true })
  await fs.mkdir(path.join(vaultPath, 'raw', 'tweets'), { recursive: true })
  await fs.mkdir(path.join(vaultPath, 'raw', 'youtube'), { recursive: true })
  await fs.mkdir(path.join(vaultPath, 'raw', 'articles'), { recursive: true })

  for (const b of bookmarks) {
    const markdown = buildMarkdown(b)

    let rawFolder: string
    if (b.sourceType === 'twitter') {
      rawFolder = path.join(vaultPath, 'raw', 'tweets')
    } else if (b.sourceType === 'youtube') {
      rawFolder = path.join(vaultPath, 'raw', 'youtube')
    } else {
      rawFolder = path.join(vaultPath, 'raw', 'articles')
    }

    const prefix = b.tweetCreatedAt
      ? new Date(b.tweetCreatedAt).toISOString().slice(0, 10)
      : new Date(b.importedAt).toISOString().slice(0, 10)
    // sourceId may be a vault-relative path or an external identifier. Slugify
    // it before joining paths so an export cannot create nested files.
    const filename = `${prefix}-${slugify(b.title || b.text)}-${slugify(b.sourceId)}.md`
    const sourcePath = path.join(vaultPath, 'wiki', 'sources', filename)
    const rawPath = path.join(rawFolder, filename)

    await fs.writeFile(sourcePath, markdown)
    await fs.writeFile(rawPath, markdown)
  }
}
