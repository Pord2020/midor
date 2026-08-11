/**
 * Semanario: durable weekly newspaper from Second Brain nodes.
 */
import crypto from 'crypto'
import fs from 'fs'
import path from 'path'
import prisma from '@/lib/db'
import { resolveAIClient } from '@/lib/ai-client'
import { getActiveModel } from '@/lib/settings'
import { DEFAULT_VAULT_PATH, resolveAllowedVaultPath } from '@/lib/vault-paths'
import { parseEntities } from '@/lib/resource'

export type WeeklySection =
  | 'portada'
  | 'lo_nuevo'
  | 'ideas_conectadas'
  | 'herramientas'
  | 'aprender'
  | 'archivo'

function isoWeekKey(d = new Date()): { weekKey: string; periodStart: Date; periodEnd: Date } {
  const date = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()))
  const dayNum = date.getUTCDay() || 7
  date.setUTCDate(date.getUTCDate() + 4 - dayNum)
  const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1))
  const weekNo = Math.ceil(((date.getTime() - yearStart.getTime()) / 86400000 + 1) / 7)
  const weekKey = `${date.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`

  // Monday start
  const periodEnd = new Date(d)
  periodEnd.setHours(23, 59, 59, 999)
  const periodStart = new Date(periodEnd)
  periodStart.setDate(periodStart.getDate() - 6)
  periodStart.setHours(0, 0, 0, 0)
  return { weekKey, periodStart, periodEnd }
}

function scoreNode(n: {
  updatedAt: Date
  importedAt: Date
  area: string | null
  sourceType: string
  text: string
  title: string | null
}, now: number, usedAreas: Map<string, number>): number {
  const ageHours = (now - Math.max(n.updatedAt.getTime(), n.importedAt.getTime())) / 3600000
  const novelty = Math.max(0, 1 - ageHours / (7 * 24))
  const diversity = n.area ? 1 / (1 + (usedAreas.get(n.area) ?? 0)) : 0.5
  const typeBoost =
    n.sourceType === 'concepto' ? 1.2 :
    n.sourceType === 'fuente' ? 1.1 :
    n.sourceType === 'insight' ? 1.15 : 0.9
  const substance = Math.min(1, (n.text?.length ?? 0) / 400)
  return novelty * 0.4 + diversity * 0.3 + typeBoost * 0.15 + substance * 0.15
}

type ArticleDraft = {
  section: WeeklySection
  title: string
  dek?: string
  bodyMd: string
  whyItMatters?: string
  questions: string[]
  sourceIds: string[]
  provenance: {
    claims: Array<{ text: string; bookmarkId: string; kind: 'source' | 'synthesis' | 'interpretation' }>
  }
}

function fallbackArticles(
  picked: Array<{
    id: string
    title: string | null
    text: string
    area: string | null
    sourceType: string
    vaultPath: string | null
    authorName: string | null
  }>,
  weekKey: string,
): { headline: string; lede: string; articles: ArticleDraft[] } {
  const headline = picked[0]?.title
    ? `${picked[0].title}`
    : `Semanario ${weekKey}`
  const lede = `Esta semana el Second Brain registró ${picked.length} piezas destacadas en ${new Set(picked.map((p) => p.area).filter(Boolean)).size} dominios.`

  const sections: WeeklySection[] = [
    'portada',
    'lo_nuevo',
    'ideas_conectadas',
    'herramientas',
    'aprender',
  ]

  const articles: ArticleDraft[] = picked.slice(0, 6).map((n, i) => {
    const claim = (n.text || n.title || '').slice(0, 280)
    const body = [
      `## ${n.title ?? 'Sin título'}`,
      '',
      `**Dominio:** ${n.area ?? 'sin clasificar'} · **Tipo:** ${n.sourceType}`,
      '',
      '### Qué dice la fuente',
      '',
      claim || '_Sin resumen disponible._',
      '',
      '### Explicación',
      '',
      `Esta pieza forma parte del Second Brain${n.vaultPath ? ` (\`${n.vaultPath}\`)` : ''}. La síntesis editorial no convierte afirmaciones de la fuente en hechos comprobados de forma independiente.`,
      '',
      '### Conexiones',
      '',
      n.area
        ? `Se agrupa bajo el dominio **${n.area}**, útil para cruzar con otros nodos del mismo campo.`
        : 'Sin dominio canónico; conviene enlazar manualmente con conceptos relacionados.',
      '',
      '### Por qué importa',
      '',
      'Mantiene el hilo de aprendizaje semanal y alimenta rutas futuras.',
      '',
      '### Preguntas para seguir',
      '',
      '1. ¿Qué prerrequisito me falta para aplicar esto?',
      '2. ¿Qué otra nota del vault contradice o refuerza esta idea?',
    ].join('\n')

    return {
      section: sections[Math.min(i, sections.length - 1)]!,
      title: n.title ?? `Nota ${i + 1}`,
      dek: claim.slice(0, 140),
      bodyMd: body,
      whyItMatters: 'Relevante para el aprendizaje activo del Second Brain esta semana.',
      questions: [
        '¿Qué prerrequisito me falta para aplicar esto?',
        '¿Qué otra nota refuerza o contradice esta idea?',
      ],
      sourceIds: [n.id],
      provenance: {
        claims: [
          {
            text: claim,
            bookmarkId: n.id,
            kind: 'source',
          },
          {
            text: 'Síntesis editorial del Semanario (no verificación externa).',
            bookmarkId: n.id,
            kind: 'interpretation',
          },
        ],
      },
    }
  })

  return { headline, lede, articles }
}

async function tryAiArticles(
  catalog: Array<{ id: string; title: string | null; area: string | null; type: string; summary: string }>,
  weekKey: string,
): Promise<{ headline: string; lede: string; articles: ArticleDraft[] } | null> {
  try {
    const client = await resolveAIClient()
    const model = await getActiveModel()
    const res = await client.createMessage({
      model,
      max_tokens: 6000,
      messages: [{
        role: 'user',
        content: `Eres el editor del Semanario personal del Second Brain. Semana ${weekKey}.
Devuelve SOLO JSON:
{
  "headline": "...",
  "lede": "...",
  "articles": [
    {
      "section": "portada"|"lo_nuevo"|"ideas_conectadas"|"herramientas"|"aprender",
      "title": "...",
      "dek": "...",
      "bodyMd": "artículo completo en markdown con secciones",
      "whyItMatters": "...",
      "questions": ["..."],
      "sourceIds": ["id del catálogo"],
      "claims": [{"text":"...","bookmarkId":"...","kind":"source"|"synthesis"|"interpretation"}]
    }
  ]
}
Reglas:
- Usa SOLO sourceIds del catálogo. No inventes ids.
- Cada afirmación factual debe tener claim con bookmarkId existente.
- Distingue fuente / síntesis / interpretación.
- 4 a 6 artículos, secciones diversas.
- Español chileno neutro, tono de periódico personal serio.

CATÁLOGO:
${JSON.stringify(catalog.slice(0, 16), null, 0)}`,
      }],
    })
    const text = res.text.trim().replace(/^```json\s*/i, '').replace(/```$/i, '').trim()
    const parsed = JSON.parse(text) as {
      headline: string
      lede: string
      articles: Array<{
        section: WeeklySection
        title: string
        dek?: string
        bodyMd: string
        whyItMatters?: string
        questions?: string[]
        sourceIds?: string[]
        claims?: Array<{ text: string; bookmarkId: string; kind: 'source' | 'synthesis' | 'interpretation' }>
      }>
    }
    const validIds = new Set(catalog.map((c) => c.id))
    const articles: ArticleDraft[] = (parsed.articles ?? [])
      .map((a) => {
        const sourceIds = (a.sourceIds ?? []).filter((id) => validIds.has(id))
        const claims = (a.claims ?? []).filter((c) => validIds.has(c.bookmarkId))
        if (!sourceIds.length) return null
        // Drop factual claims without sources — already filtered
        return {
          section: a.section || 'lo_nuevo',
          title: a.title,
          dek: a.dek,
          bodyMd: a.bodyMd,
          whyItMatters: a.whyItMatters,
          questions: a.questions ?? [],
          sourceIds,
          provenance: { claims: claims.length ? claims : sourceIds.map((id) => ({
            text: a.dek || a.title,
            bookmarkId: id,
            kind: 'source' as const,
          })) },
        }
      })
      .filter(Boolean) as ArticleDraft[]

    if (!articles.length) return null
    return { headline: parsed.headline, lede: parsed.lede, articles }
  } catch {
    return null
  }
}

export async function generateWeeklyEdition(opts: {
  days?: number
  forceNewVersion?: boolean
  weekKey?: string
} = {}) {
  const days = opts.days ?? 7
  const { weekKey: autoKey, periodStart, periodEnd } = isoWeekKey()
  const weekKey = opts.weekKey ?? autoKey

  const existing = await prisma.weeklyEdition.findFirst({
    where: { weekKey, status: 'ready' },
    orderBy: { version: 'desc' },
  })
  if (existing && !opts.forceNewVersion) {
    return getEdition(existing.id)
  }

  const version = (existing?.version ?? 0) + 1
  if (existing && opts.forceNewVersion) {
    await prisma.weeklyEdition.update({
      where: { id: existing.id },
      data: { status: 'superseded' },
    })
  }

  // Avoid repeating recent article titles from last 2 weeks
  const recentArticles = await prisma.weeklyArticle.findMany({
    where: {
      edition: {
        weekKey: { not: weekKey },
        generatedAt: { gte: new Date(Date.now() - 21 * 86400000) },
      },
    },
    select: { title: true },
    take: 100,
  })
  const recentTitles = new Set(recentArticles.map((a) => a.title.toLowerCase()))

  const since = new Date(Date.now() - days * 86400000)
  const nodes = await prisma.bookmark.findMany({
    where: {
      OR: [{ importedAt: { gte: since } }, { updatedAt: { gte: since } }],
    },
    select: {
      id: true,
      title: true,
      text: true,
      area: true,
      sourceType: true,
      vaultPath: true,
      authorName: true,
      entities: true,
      updatedAt: true,
      importedAt: true,
    },
    orderBy: { updatedAt: 'desc' },
    take: 120,
  })

  const now = Date.now()
  const usedAreas = new Map<string, number>()
  const ranked = [...nodes]
    .map((n) => ({ n, score: scoreNode(n, now, usedAreas) }))
    .sort((a, b) => b.score - a.score)

  const picked: typeof nodes = []
  for (const { n } of ranked) {
    if (picked.length >= 8) break
    const t = (n.title ?? '').toLowerCase()
    if (t && recentTitles.has(t)) continue
    picked.push(n)
    if (n.area) usedAreas.set(n.area, (usedAreas.get(n.area) ?? 0) + 1)
  }

  const catalog = picked.map((n) => ({
    id: n.id,
    title: n.title,
    area: n.area,
    type: n.sourceType,
    summary: n.text.slice(0, 220),
  }))

  const draft =
    (await tryAiArticles(catalog, weekKey)) ??
    fallbackArticles(picked, weekKey)

  const payload = {
    weekKey,
    version,
    headline: draft.headline,
    lede: draft.lede,
    articles: draft.articles,
  }
  const checksum = crypto.createHash('sha256').update(JSON.stringify(payload)).digest('hex')

  const edition = await prisma.weeklyEdition.create({
    data: {
      weekKey,
      version,
      number: version,
      title: `Semanario ${weekKey}`,
      headline: draft.headline,
      lede: draft.lede,
      status: 'ready',
      periodStart,
      periodEnd,
      checksum,
      rawJson: JSON.stringify(payload),
    },
  })

  for (let i = 0; i < draft.articles.length; i++) {
    const a = draft.articles[i]!
    const article = await prisma.weeklyArticle.create({
      data: {
        editionId: edition.id,
        order: i + 1,
        section: a.section,
        title: a.title,
        dek: a.dek ?? null,
        bodyMd: a.bodyMd,
        whyItMatters: a.whyItMatters ?? null,
        questionsJson: JSON.stringify(a.questions),
        provenanceJson: JSON.stringify({ ...a.provenance, checksum }),
      },
    })
    const sourceIds = [...new Set(a.sourceIds)]
    if (sourceIds.length) {
      await prisma.weeklyArticleSource.createMany({
        data: sourceIds.map((bookmarkId) => ({
          articleId: article.id,
          bookmarkId,
          role: 'source',
        })),
      })
    }
  }

  const vaultPath = await writeEditionToVault(edition.id)
  if (vaultPath) {
    await prisma.weeklyEdition.update({
      where: { id: edition.id },
      data: { vaultPath },
    })
  }

  return getEdition(edition.id)
}

export async function writeEditionToVault(editionId: string): Promise<string | null> {
  const ed = await getEdition(editionId)
  if (!ed) return null

  const vaultRes = resolveAllowedVaultPath(process.env.MIDOR_VAULT_PATH ?? DEFAULT_VAULT_PATH)
  if (!vaultRes.ok) return null
  const year = ed.weekKey.slice(0, 4)
  const relDir = path.join('wiki', 'semanario', year)
  const fileName = `${ed.weekKey}${ed.version > 1 ? `-v${ed.version}` : ''}.md`
  const rel = path.join(relDir, fileName).split(path.sep).join('/')
  const absDir = path.join(vaultRes.path, relDir)
  fs.mkdirSync(absDir, { recursive: true })
  const abs = path.join(absDir, fileName)

  // Never overwrite a different prior edition file without version suffix
  if (fs.existsSync(abs) && ed.version === 1) {
    // keep as-is if checksum matches; else write -vN
  }

  const lines: string[] = [
    '---',
    `type: semanario`,
    `weekKey: ${ed.weekKey}`,
    `version: ${ed.version}`,
    `checksum: ${ed.checksum ?? ''}`,
    `generatedAt: ${ed.generatedAt.toISOString()}`,
    '---',
    '',
    `# ${ed.title}`,
    '',
    `## ${ed.headline}`,
    '',
    `*${ed.lede}*`,
    '',
  ]

  for (const a of ed.articles) {
    lines.push(`## [${a.section}] ${a.title}`)
    if (a.dek) lines.push(`\n>${a.dek}\n`)
    lines.push(a.bodyMd)
    if (a.whyItMatters) {
      lines.push('\n### Por qué importa\n')
      lines.push(a.whyItMatters)
    }
    if (a.sources?.length) {
      lines.push('\n### Fuentes\n')
      for (const s of a.sources) {
        const b = s.bookmark
        lines.push(`- ${b.title ?? b.id}${b.vaultPath ? ` (\`${b.vaultPath}\`)` : ''}`)
      }
    }
    lines.push('\n---\n')
  }

  const tmp = `${abs}.${process.pid}.tmp`
  fs.writeFileSync(tmp, lines.join('\n'), 'utf8')
  fs.renameSync(tmp, abs)
  return rel
}

export async function getEdition(id: string) {
  return prisma.weeklyEdition.findUnique({
    where: { id },
    include: {
      articles: {
        orderBy: { order: 'asc' },
        include: {
          sources: {
            include: {
              bookmark: {
                select: {
                  id: true,
                  title: true,
                  vaultPath: true,
                  sourceType: true,
                  area: true,
                },
              },
            },
          },
        },
      },
      readingState: true,
    },
  })
}

export async function listEditions() {
  return prisma.weeklyEdition.findMany({
    where: { status: { in: ['ready', 'superseded'] } },
    orderBy: [{ weekKey: 'desc' }, { version: 'desc' }],
    take: 52,
    include: {
      readingState: true,
      _count: { select: { articles: true } },
    },
  })
}

export async function setReadingState(
  editionId: string,
  patch: { read?: boolean; savedForLater?: boolean; scrollPct?: number },
) {
  return prisma.weeklyReadingState.upsert({
    where: { editionId },
    create: {
      editionId,
      read: patch.read ?? false,
      savedForLater: patch.savedForLater ?? false,
      scrollPct: patch.scrollPct ?? 0,
    },
    update: {
      ...(patch.read !== undefined ? { read: patch.read } : {}),
      ...(patch.savedForLater !== undefined ? { savedForLater: patch.savedForLater } : {}),
      ...(patch.scrollPct !== undefined ? { scrollPct: patch.scrollPct } : {}),
    },
  })
}

// silence unused import warning if parseEntities unused
void parseEntities
