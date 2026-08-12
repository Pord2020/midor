/**
 * Pure note parsing for the Second Brain vault (no DB / FS side effects).
 * Frontmatter via js-yaml v4 (sin gray-matter / js-yaml 3.x vulnerable).
 */
import yaml from 'js-yaml'

export interface LinkedResource {
  /** Human label: markdown text, repo name, or derived host/path */
  label: string
  url: string
  kind: 'github' | 'youtube' | 'x' | 'linkedin' | 'web' | 'other'
  /** true when this is the note's own source_url (post X / video / página) */
  isPrimary?: boolean
}

export interface ParsedNote {
  title: string
  type: string
  area: string | null
  status: string | null
  tags: string[]
  aliases: string[]
  body: string
  summary: string
  frontmatter: Record<string, unknown>
  wikilinks: string[]
  prerequisites: Array<{ slug: string; strength?: string; reason?: string }>
  authorHandle: string | null
  authorName: string | null
  sourceUrl: string | null
  origin: 'youtube' | 'x' | 'github' | 'web' | 'paper' | 'wiki' | 'other'
  videoId: string | null
  /** External links in the note (GitHub, pages, etc.) — not the primary source_url */
  resources: LinkedResource[]
}

/**
 * Split optional YAML frontmatter (--- … ---) and parse with js-yaml ≥4.
 * No merge keys / omap remote; vault local only. Fail-closed → empty fm.
 */
export function stripYaml(raw: string): { fm: Record<string, unknown>; body: string } {
  if (!raw.startsWith('---')) return { fm: {}, body: raw }
  // Support --- or ---\r\n after open fence
  const openEnd = raw.match(/^---\r?\n/)
  if (!openEnd) {
    // bare "---" without newline — treat as body
    const endBare = raw.indexOf('\n---', 3)
    if (endBare === -1) return { fm: {}, body: raw }
    return { fm: {}, body: raw.slice(endBare + 4).replace(/^\r?\n/, '') }
  }
  const afterOpen = openEnd[0]!.length
  const closeRe = /\r?\n---[ \t]*\r?\n/
  const closeMatch = closeRe.exec(raw.slice(afterOpen))
  if (!closeMatch || closeMatch.index == null) {
    // unclosed fence → body only (no partial secrets)
    return { fm: {}, body: raw }
  }
  const yamlBlock = raw.slice(afterOpen, afterOpen + closeMatch.index)
  const body = raw.slice(afterOpen + closeMatch.index + closeMatch[0].length)
  try {
    const loaded = yaml.load(yamlBlock, {
      // schema SAFE: no custom types; merge keys still exist in 4.x but
      // GHSA high fix is in ≥4.1 / patched; we pin js-yaml@^4.1.0
      schema: yaml.DEFAULT_SCHEMA,
      json: true,
    })
    const fm: Record<string, unknown> =
      loaded && typeof loaded === 'object' && !Array.isArray(loaded)
        ? { ...(loaded as Record<string, unknown>) }
        : {}
    if (fm.tags != null && !Array.isArray(fm.tags)) {
      fm.tags = String(fm.tags)
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    }
    if (fm.aliases != null && !Array.isArray(fm.aliases)) {
      fm.aliases = [String(fm.aliases)]
    }
    return { fm, body: body.replace(/^\r?\n/, '') }
  } catch {
    return { fm: {}, body: body.replace(/^\r?\n/, '') }
  }
}

export function extractWikilinks(md: string): string[] {
  const re = /\[\[([^\]|#]+)(?:[|#][^\]]*)?\]\]/g
  const out = new Set<string>()
  let m: RegExpExecArray | null
  while ((m = re.exec(md))) {
    const slug = m[1].trim().toLowerCase().replace(/\s+/g, '-')
    if (slug) out.add(slug)
  }
  return [...out]
}

export function oneLineDef(body: string): string | null {
  const callout = body.match(/>\s*\[!note\][^\n]*\n>\s*(.+)/i)
  if (callout) return callout[1].replace(/\[\[([^\]|]+)(?:\|[^\]]+)?\]\]/g, '$1').trim()
  const abstract = body.match(/>\s*\[!abstract\][^\n]*\n>\s*(.+)/i)
  if (abstract) return abstract[1].replace(/\[\[([^\]|]+)(?:\|[^\]]+)?\]\]/g, '$1').trim()
  return null
}

export function firstParagraph(body: string): string {
  const cleaned = body
    .replace(/^#{1,6}\s+.*$/gm, '')
    .replace(/^>\s*\[!.+\][^\n]*$/gm, '')
    .replace(/^>\s?/gm, '')
    .replace(/```[\s\S]*?```/g, '')
    .replace(/\[\[([^\]|]+)(?:\|[^\]]+)?\]\]/g, '$1')
    .trim()
  const para = cleaned.split(/\n\n+/).find((p) => p.trim().length > 40)
  return (para ?? cleaned).replace(/\n/g, ' ').slice(0, 500)
}

export function mapType(fmType: unknown, relPath: string): string {
  const t = String(fmType ?? '').toLowerCase()
  if (t === 'concepto' || t === 'concept') return 'concepto'
  if (t === 'entidad' || t === 'entity') return 'entidad'
  if (t === 'moc') return 'moc'
  if (t === 'fuente' || t === 'source') return 'fuente'
  if (t === 'doc' && relPath.includes('insights')) return 'insight'
  if (relPath.startsWith('wiki/conceptos/')) return 'concepto'
  if (relPath.startsWith('wiki/entidades/')) return 'entidad'
  if (relPath.startsWith('wiki/moc/')) return 'moc'
  if (relPath.startsWith('raw/')) return 'fuente'
  if (relPath.includes('insights')) return 'insight'
  return 'fuente'
}

export function parsePrerequisites(
  fm: Record<string, unknown>,
): ParsedNote['prerequisites'] {
  const raw = fm.prerequisites ?? fm.prereqs
  if (!raw) return []
  if (Array.isArray(raw)) {
    return raw
      .map((item) => {
        if (typeof item === 'string') {
          return {
            slug: item
              .replace(/\[\[|\]\]/g, '')
              .trim()
              .toLowerCase()
              .replace(/\s+/g, '-'),
          }
        }
        return { slug: String(item) }
      })
      .filter((p) => p.slug)
  }
  return []
}

export function detectOrigin(
  relPath: string,
  fm: Record<string, unknown>,
): ParsedNote['origin'] {
  const st = String(fm.source_type ?? fm.sourceType ?? '').toLowerCase()
  if (st === 'x' || st === 'twitter') return 'x'
  if (st === 'youtube') return 'youtube'
  if (st === 'github') return 'github'
  if (relPath.startsWith('raw/youtube/')) return 'youtube'
  if (relPath.startsWith('raw/x/')) return 'x'
  if (relPath.startsWith('raw/github/')) return 'github'
  if (relPath.startsWith('raw/papers/')) return 'paper'
  if (relPath.startsWith('raw/web/')) return 'web'
  if (relPath.startsWith('wiki/')) return 'wiki'
  return 'other'
}

export function extractSourceUrl(
  fm: Record<string, unknown>,
  body: string,
  origin: ParsedNote['origin'],
  fileTitle: string,
): string | null {
  const fromFm = fm.source_url ?? fm.sourceUrl ?? fm.url
  if (fromFm) return String(fromFm).replace(/^["']|["']$/g, '')

  const videoId = fm.video_id ? String(fm.video_id) : null
  if (videoId) return `https://www.youtube.com/watch?v=${videoId}`

  const xMatch = fileTitle.match(/^x-([a-zA-Z0-9_]+)-(\d{10,})$/)
  if (xMatch) return `https://x.com/${xMatch[1]}/status/${xMatch[2]}`

  const yt = body.match(/https?:\/\/(?:www\.)?youtube\.com\/watch\?v=[\w-]+/)
  if (yt) return yt[0]
  const x = body.match(/https?:\/\/(?:x\.com|twitter\.com)\/[^\s)\]]+/)
  if (x) return x[0]
  const gh = body.match(/https?:\/\/github\.com\/[^\s)\]]+/)
  if (gh) return gh[0]

  if (origin === 'youtube' && videoId) return `https://www.youtube.com/watch?v=${videoId}`
  return null
}

function normalizeUrl(raw: string): string {
  return raw
    .replace(/[),.;:!?'"\]]+$/g, '')
    .replace(/^<|>$/g, '')
    .trim()
}

function sameUrl(a: string, b: string): boolean {
  const strip = (u: string) =>
    u
      .toLowerCase()
      .replace(/\/$/, '')
      .replace(/^https?:\/\//, '')
      .replace(/^www\./, '')
  return strip(a) === strip(b)
}

export function classifyResourceUrl(url: string): LinkedResource['kind'] {
  const u = url.toLowerCase()
  if (u.includes('github.com/')) return 'github'
  if (u.includes('youtube.com/') || u.includes('youtu.be/')) return 'youtube'
  if (u.includes('x.com/') || u.includes('twitter.com/')) return 'x'
  if (u.includes('linkedin.com/')) return 'linkedin'
  if (u.startsWith('http')) return 'web'
  return 'other'
}

/** Human label for the primary source (post X, video YT, LinkedIn, web). */
export function primarySourceLabel(
  origin: ParsedNote['origin'] | string | null | undefined,
  title?: string | null,
): string {
  switch (origin) {
    case 'youtube':
      return title ? `Video: ${title}` : 'Video en YouTube'
    case 'x':
      return title ? `Post en X: ${title}` : 'Post original en X'
    case 'github':
      return title ? `Repo: ${title}` : 'Repositorio GitHub'
    case 'web':
      return title ? `Página: ${title}` : 'Página web'
    default:
      if (title) return title
      return 'Fuente original'
  }
}

/** Derive a short display name from a URL when no markdown label exists. */
export function labelFromUrl(url: string): string {
  try {
    const u = new URL(url)
    const host = u.hostname.replace(/^www\./, '')
    if (host === 'github.com') {
      const parts = u.pathname.split('/').filter(Boolean)
      if (parts.length >= 2) return `${parts[0]}/${parts[1]!.replace(/\.git$/, '')}`
      if (parts.length === 1) return parts[0]!
    }
    if (host === 'youtu.be' || host.endsWith('youtube.com')) {
      const id = u.searchParams.get('v') || u.pathname.split('/').filter(Boolean)[0]
      return id ? `YouTube ${id}` : 'YouTube'
    }
    const path = u.pathname.replace(/\/$/, '')
    if (path && path !== '/') {
      const last = path.split('/').filter(Boolean).pop() || ''
      const pretty = decodeURIComponent(last).replace(/[-_]/g, ' ').slice(0, 60)
      if (pretty.length > 2) return pretty
    }
    return host
  } catch {
    return url.slice(0, 48)
  }
}

/**
 * Collect external resources from note body:
 * - Markdown links [label](url)
 * - Bare https?:// URLs
 * By default excludes primary source_url; use includePrimary + origin to prepend it.
 * t.co shortlinks are collected when keepShortlinks=true (for later resolve).
 */
export function extractLinkedResources(
  body: string,
  sourceUrl: string | null,
  opts: {
    includePrimary?: boolean
    origin?: ParsedNote['origin'] | string | null
    title?: string | null
    keepShortlinks?: boolean
  } = {},
): LinkedResource[] {
  const byUrl = new Map<string, LinkedResource>()
  const out: LinkedResource[] = []

  if (opts.includePrimary && sourceUrl) {
    out.push({
      label: primarySourceLabel(opts.origin, opts.title),
      url: sourceUrl,
      kind: classifyResourceUrl(sourceUrl),
      isPrimary: true,
    })
  }

  const consider = (rawUrl: string, labelHint?: string) => {
    const url = normalizeUrl(rawUrl)
    if (!/^https?:\/\//i.test(url)) return
    if (!opts.keepShortlinks && /^https?:\/\/t\.co\//i.test(url)) return
    if (sourceUrl && sameUrl(url, sourceUrl)) return
    // Skip pure media CDNs / tracking noise
    if (/twimg\.com|pbs\.twimg|abs\.twimg|googleusercontent\.com\/emoji/i.test(url)) return

    const kind = classifyResourceUrl(url)
    const key = url.toLowerCase().replace(/\/$/, '')
    const existing = byUrl.get(key)
    const label =
      (labelHint && labelHint.trim() && !/^https?:\/\//i.test(labelHint.trim())
        ? labelHint.trim().slice(0, 120)
        : null) ||
      existing?.label ||
      labelFromUrl(url)

    // Prefer a real label over a derived one
    if (!existing || (labelHint && existing.label === labelFromUrl(url))) {
      byUrl.set(key, { label, url, kind })
    }
  }

  // Markdown: [label](url)
  const mdRe = /\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/gi
  let m: RegExpExecArray | null
  while ((m = mdRe.exec(body))) {
    consider(m[2]!, m[1])
  }

  // Bare URLs
  const bareRe = /https?:\/\/[^\s<>"'`)\]}]+/gi
  while ((m = bareRe.exec(body))) {
    consider(m[0])
  }

  out.push(...[...byUrl.values()].slice(0, 40))
  return out
}

export function extractAuthor(
  fm: Record<string, unknown>,
  origin: ParsedNote['origin'],
  fileTitle: string,
  sourceUrl: string | null,
): { handle: string | null; name: string | null } {
  const speaker = fm.speaker ? String(fm.speaker).trim() : null
  const channel = fm.channel ? String(fm.channel).trim() : null
  const author = fm.author ? String(fm.author).trim() : null

  if (speaker) {
    const handle = speaker.startsWith('@') ? speaker.slice(1) : speaker.replace(/\s+/g, '')
    const isHandle = speaker.startsWith('@') || /^[a-zA-Z0-9_]{2,30}$/.test(speaker)
    return {
      handle: isHandle ? handle.replace(/^@/, '') : null,
      name: speaker.startsWith('@') ? speaker : speaker,
    }
  }
  if (channel) {
    return { handle: channel.replace(/^@/, ''), name: channel }
  }
  if (author) {
    return { handle: author.startsWith('@') ? author.slice(1) : null, name: author }
  }

  const xMatch = fileTitle.match(/^x-([a-zA-Z0-9_]+)-\d{10,}$/)
  if (xMatch || origin === 'x') {
    const h =
      xMatch?.[1] ?? sourceUrl?.match(/(?:x\.com|twitter\.com)\/([a-zA-Z0-9_]+)/)?.[1]
    if (h) return { handle: h, name: `@${h}` }
  }

  if (origin === 'youtube') {
    return { handle: null, name: channel ?? 'YouTube' }
  }

  return { handle: null, name: null }
}

export function parseNote(raw: string, relPath: string, fileTitle: string): ParsedNote {
  const { fm, body } = stripYaml(raw)
  const title = String(fm.title ?? fileTitle)
  const area = fm.area ? String(fm.area) : null
  const status = fm.status ? String(fm.status) : null
  const tags = Array.isArray(fm.tags) ? (fm.tags as string[]).map(String) : []
  const aliases = Array.isArray(fm.aliases) ? (fm.aliases as string[]).map(String) : []
  const summary = oneLineDef(body) ?? firstParagraph(body)
  const wikilinks = extractWikilinks(raw)
  const origin = detectOrigin(relPath, fm)
  const sourceUrl = extractSourceUrl(fm, body, origin, fileTitle)
  const { handle, name } = extractAuthor(fm, origin, fileTitle, sourceUrl)
  const videoId =
    fm.video_id != null
      ? String(fm.video_id)
      : (sourceUrl?.match(/[?&]v=([\w-]+)/)?.[1] ?? null)
  const resources = extractLinkedResources(body, sourceUrl, {
    includePrimary: true,
    origin,
    title,
  })

  return {
    title,
    type: mapType(fm.type, relPath),
    area,
    status,
    tags,
    aliases,
    body,
    summary,
    frontmatter: fm,
    wikilinks,
    prerequisites: parsePrerequisites(fm),
    authorHandle: handle,
    authorName: name,
    sourceUrl,
    origin,
    videoId,
    resources,
  }
}
