/**
 * Helpers to surface direct resource URLs from indexed vault notes.
 * Vocabulary: nodo, fuente, dominio — never "bookmark" in user-facing copy.
 */

import {
  classifyResourceUrl,
  extractLinkedResources,
  primarySourceLabel,
  type LinkedResource,
} from '@/lib/vault/parse-note'

export type { LinkedResource }

export interface ResourceMeta {
  sourceUrl: string | null
  origin: string | null
  videoId: string | null
  speaker: string | null
  wikilinks: string[]
  /** Linked resources (GitHub, pages…) extracted from the note body */
  resources: LinkedResource[]
}

export function parseEntities(entities: string | null | undefined): ResourceMeta {
  if (!entities) {
    return {
      sourceUrl: null,
      origin: null,
      videoId: null,
      speaker: null,
      wikilinks: [],
      resources: [],
    }
  }
  try {
    const e = JSON.parse(entities) as {
      sourceUrl?: string | null
      origin?: string | null
      videoId?: string | null
      speaker?: string | null
      wikilinks?: string[]
      resources?: LinkedResource[]
    }
    return {
      sourceUrl: e.sourceUrl ?? null,
      origin: e.origin ?? null,
      videoId: e.videoId ?? null,
      speaker: e.speaker ?? null,
      wikilinks: e.wikilinks ?? [],
      resources: Array.isArray(e.resources) ? e.resources : [],
    }
  } catch {
    return {
      sourceUrl: null,
      origin: null,
      videoId: null,
      speaker: null,
      wikilinks: [],
      resources: [],
    }
  }
}

/**
 * Resources for UI: prefer indexed entities; fallback to live parse of content.
 * Always includes the primary source (post X / video YT / LinkedIn / web) first.
 */
export function resolveResources(options: {
  entities?: string | null
  content?: string | null
  sourceUrl?: string | null
  origin?: string | null
  title?: string | null
}): LinkedResource[] {
  const meta = parseEntities(options.entities)
  const sourceUrl = options.sourceUrl ?? meta.sourceUrl
  const origin = options.origin ?? meta.origin

  let list: LinkedResource[] =
    meta.resources.length > 0
      ? [...meta.resources]
      : options.content
        ? extractLinkedResources(options.content, sourceUrl, {
            includePrimary: false,
            origin,
            title: options.title,
          })
        : []

  // Ensure primary source is first (post X, video, LinkedIn…)
  if (sourceUrl) {
    const hasPrimary = list.some(
      (r) =>
        r.isPrimary ||
        r.url.replace(/\/$/, '').toLowerCase() === sourceUrl.replace(/\/$/, '').toLowerCase(),
    )
    if (!hasPrimary) {
      list = [
        {
          label: primarySourceLabel(origin, options.title),
          url: sourceUrl,
          kind: classifyResourceUrl(sourceUrl),
          isPrimary: true,
        },
        ...list,
      ]
    } else {
      list = list.map((r) =>
        r.url.replace(/\/$/, '').toLowerCase() === sourceUrl.replace(/\/$/, '').toLowerCase()
          ? { ...r, isPrimary: true }
          : r,
      )
      list.sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary))
    }
  }
  return list
}

export function originLabel(origin: string | null | undefined): string {
  switch (origin) {
    case 'youtube': return 'YouTube'
    case 'x': return 'X'
    case 'github': return 'GitHub'
    case 'web': return 'Web'
    case 'paper': return 'Paper'
    case 'wiki': return 'Wiki'
    default: return 'Fuente'
  }
}

export function resourceKindLabel(kind: LinkedResource['kind'] | string): string {
  switch (kind) {
    case 'github': return 'GitHub'
    case 'youtube': return 'YouTube'
    case 'x': return 'X'
    case 'linkedin': return 'LinkedIn'
    case 'web': return 'Web'
    default: return 'Enlace'
  }
}

export function typeLabel(type: string | null | undefined): string {
  switch (type) {
    case 'concepto': return 'Concepto'
    case 'entidad': return 'Entidad'
    case 'fuente': return 'Fuente'
    case 'moc': return 'MOC'
    case 'insight': return 'Insight'
    default: return type || 'Nodo'
  }
}

/** Display author for UI — real people/channels only */
export function displayAuthor(b: {
  authorHandle?: string | null
  authorName?: string | null
  entities?: string | null
}): string | null {
  if (b.authorName && !isDomainSlug(b.authorName)) return b.authorName
  if (b.authorHandle && !isDomainSlug(b.authorHandle)) {
    return b.authorHandle.startsWith('@') ? b.authorHandle : `@${b.authorHandle}`
  }
  const meta = parseEntities(b.entities)
  if (meta.speaker && !isDomainSlug(meta.speaker)) return meta.speaker
  return null
}

function isDomainSlug(s: string): boolean {
  // Old bug: area slugs used as handles (ia-y-agentes, diseno-de-producto)
  if (s.includes('-') && s === s.toLowerCase() && !s.startsWith('@')) return true
  const fake = ['concepto', 'entidad', 'fuente', 'moc', 'insight', 'vault', 'unknown']
  return fake.includes(s.toLowerCase())
}

export function authorProfileUrl(handle: string | null | undefined, origin?: string | null): string | null {
  if (!handle) return null
  const h = handle.replace(/^@/, '')
  if (origin === 'youtube') return `https://www.youtube.com/@${h}`
  return `https://x.com/${h}`
}
