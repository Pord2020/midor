/**
 * Force a structured "## Recursos enlazados" section into vault notes
 * (especially raw/x posts) so linked GitHub/pages + primary source always surface.
 */
import {
  extractLinkedResources,
  extractSourceUrl,
  detectOrigin,
  stripYaml,
  primarySourceLabel,
  classifyResourceUrl,
  type LinkedResource,
} from '@/lib/vault/parse-note'
import { isShortUrl, resolveFinalUrls } from '@/lib/resolve-url'

export function formatResourcesSection(resources: LinkedResource[]): string {
  if (resources.length === 0) {
    return `## 🔗 Recursos enlazados

_Ningún enlace detectado._
`
  }
  const lines = resources.map((r) => {
    const kind =
      r.kind === 'github'
        ? 'GitHub'
        : r.kind === 'youtube'
          ? 'YouTube'
          : r.kind === 'x'
            ? 'X'
            : r.kind === 'linkedin'
              ? 'LinkedIn'
              : r.kind === 'web'
                ? 'Web'
                : 'Enlace'
    const mark = r.isPrimary ? ' (fuente)' : ''
    return `- **${kind}**${mark} · [${r.label}](${r.url})`
  })
  return `## 🔗 Recursos enlazados

${lines.join('\n')}
`
}

function collectResources(
  body: string,
  sourceUrl: string | null,
  origin: string,
  title: string | null,
): LinkedResource[] {
  const sectionStripRe =
    /^##\s*🔗?\s*Recursos\s+(?:enlazados|mencionados)\s*\n[\s\S]*?(?=^##\s|\n*$)/im
  const bodyWithoutSection = body.replace(sectionStripRe, '')
  return extractLinkedResources(bodyWithoutSection, sourceUrl, {
    includePrimary: true,
    origin,
    title,
    keepShortlinks: true,
  })
}

/**
 * Inject or replace the linked-resources section (sync, no network).
 */
export function ensureLinkedResourcesInMarkdown(
  raw: string,
  relPath: string,
  fileTitle: string,
): { md: string; changed: boolean; resources: LinkedResource[] } {
  const { fm, body } = stripYaml(raw)
  const origin = detectOrigin(relPath, fm)
  const sourceUrl = extractSourceUrl(fm, body, origin, fileTitle)
  const title = fm.title ? String(fm.title) : fileTitle
  const resources = collectResources(body, sourceUrl, origin, title)
  return applyResourcesToMarkdown(raw, body, resources)
}

/**
 * Same as ensure, but expands t.co / shortlinks via HTTP redirects.
 */
export async function ensureLinkedResourcesInMarkdownAsync(
  raw: string,
  relPath: string,
  fileTitle: string,
): Promise<{ md: string; changed: boolean; resources: LinkedResource[] }> {
  const { fm, body } = stripYaml(raw)
  const origin = detectOrigin(relPath, fm)
  const sourceUrl = extractSourceUrl(fm, body, origin, fileTitle)
  const title = fm.title ? String(fm.title) : fileTitle
  let resources = collectResources(body, sourceUrl, origin, title)

  const shorties = resources.filter((r) => isShortUrl(r.url)).map((r) => r.url)
  if (shorties.length > 0) {
    const resolved = await resolveFinalUrls(shorties)
    resources = resources.map((r) => {
      const next = resolved.get(r.url) ?? r.url
      if (next === r.url) return r
      // Drop if resolved to the primary source
      if (sourceUrl && next.replace(/\/$/, '') === sourceUrl.replace(/\/$/, '')) {
        return { ...r, url: next, kind: classifyResourceUrl(next) }
      }
      return {
        ...r,
        url: next,
        kind: classifyResourceUrl(next),
        label:
          r.label.startsWith('t.co') || r.label.includes('t.co/')
            ? primarySourceLabel(classifyResourceUrl(next), null) === r.label
              ? r.label
              : r.label
            : r.label,
      }
    })
    // Dedup by final URL
    const byUrl = new Map<string, LinkedResource>()
    for (const r of resources) {
      const key = r.url.toLowerCase().replace(/\/$/, '')
      const prev = byUrl.get(key)
      if (!prev || (r.isPrimary && !prev.isPrimary)) byUrl.set(key, r)
    }
    // Ensure primary first
    const list = [...byUrl.values()]
    list.sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary))
    resources = list
  }

  return applyResourcesToMarkdown(raw, body, resources)
}

function applyResourcesToMarkdown(
  raw: string,
  body: string,
  resources: LinkedResource[],
): { md: string; changed: boolean; resources: LinkedResource[] } {
  // Dedup resources by URL
  const seen = new Set<string>()
  const unique = resources.filter((r) => {
    const k = r.url.toLowerCase().replace(/\/$/, '')
    if (seen.has(k)) return false
    seen.add(k)
    return true
  })

  const newSection = formatResourcesSection(unique).trimEnd() + '\n'
  // Remove ALL resource sections (may have been duplicated by prior runs)
  const sectionStripRe =
    /^##\s*🔗?\s*Recursos\s+(?:enlazados|mencionados)\s*\n(?:(?!^##\s)[\s\S])*/gim

  let nextBody = body.replace(sectionStripRe, '')
  // Also drop orphan bullet lines that look like resource leftovers before next H2
  nextBody = nextBody.replace(/\n{3,}/g, '\n\n')

  {
    // Insert fresh section after Fuente original / Ver el video, else after H1
    const afterFuente = nextBody.match(
      /(##\s*[^\n]*(?:Fuente original|Ver el video)[^\n]*\n(?:(?!^##\s)[\s\S])*)/im,
    )
    if (afterFuente && afterFuente.index != null) {
      const insertAt = afterFuente.index + afterFuente[0].length
      nextBody =
        nextBody.slice(0, insertAt).replace(/\s+$/, '\n\n') +
        newSection +
        '\n' +
        nextBody.slice(insertAt).replace(/^\s+/, '')
    } else {
      const h1 = nextBody.match(/^#\s[^\n]+\n+/)
      if (h1) {
        nextBody =
          nextBody.slice(0, h1[0].length) + newSection + '\n' + nextBody.slice(h1[0].length)
      } else {
        nextBody = newSection + '\n' + nextBody
      }
    }
  }

  let md: string
  if (raw.startsWith('---')) {
    const end = raw.indexOf('\n---', 3)
    if (end !== -1) {
      const fmBlock = raw.slice(0, end + 4)
      md = fmBlock + '\n\n' + nextBody.replace(/^\n+/, '')
    } else {
      md = raw
    }
  } else {
    md = nextBody
  }

  md = md.replace(/\n{3,}/g, '\n\n').replace(/\s+$/, '\n')
  const changed = md !== raw.replace(/\s+$/, '\n')
  return { md, changed, resources: unique }
}
