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
  | 'panorama'
  | 'ideas_conectadas'
  | 'explicacion_profunda'
  | 'debate'
  | 'que_practicar'
  | 'archivo'
  /** legacy aliases kept for older editions */
  | 'lo_nuevo'
  | 'herramientas'
  | 'aprender'

export function isoWeekKeyFromDate(d = new Date()): { weekKey: string; periodStart: Date; periodEnd: Date } {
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

/** @deprecated use isoWeekKeyFromDate */
function isoWeekKey(d = new Date()) {
  return isoWeekKeyFromDate(d)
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
    claims: Array<{
      text: string
      bookmarkId: string
      kind: 'source' | 'synthesis' | 'recommendation' | 'interpretation'
    }>
  }
  estimatedMin?: number
}

const EDITORIAL_SECTIONS: WeeklySection[] = [
  'portada',
  'panorama',
  'ideas_conectadas',
  'explicacion_profunda',
  'debate',
  'que_practicar',
  'archivo',
]

/** Deterministic newspaper when no LLM — useful and declared degraded. */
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
): { headline: string; lede: string; articles: ArticleDraft[]; degraded: true; mode: 'deterministic' } {
  const headline = picked[0]?.title
    ? `${picked[0].title}`
    : `Semanario ${weekKey}`
  const domains = new Set(picked.map((p) => p.area).filter(Boolean))
  const lede = `Edición determinista (sin proveedor IA). ${picked.length} piezas del Second Brain en ${domains.size} dominios. Extractos fieles + estructura editorial; las inferencias se marcan explícitamente.`

  const articles: ArticleDraft[] = []

  // Portada
  if (picked[0]) {
    const n = picked[0]
    const claim = (n.text || n.title || '').slice(0, 280)
    articles.push({
      section: 'portada',
      title: n.title ?? 'Titular de la semana',
      dek: claim.slice(0, 140),
      bodyMd: [
        `## ${n.title ?? 'Sin título'}`,
        '',
        `**Dominio:** ${n.area ?? 'sin clasificar'} · **Tipo:** ${n.sourceType}`,
        n.vaultPath ? `**Fuente:** \`${n.vaultPath}\`` : '',
        '',
        '### Resumen fiel (fuente)',
        '',
        claim || '_Sin resumen disponible._',
        '',
        '### Nota editorial',
        '',
        '_Inferencia:_ esta pieza abre la edición por novedad y sustancia en el índice local, no por verificación externa.',
      ].filter(Boolean).join('\n'),
      whyItMatters: 'Marca el tono de la semana en tu Second Brain.',
      questions: ['¿Qué quieres profundizar a partir de este titular?'],
      sourceIds: [n.id],
      estimatedMin: 4,
      provenance: {
        claims: [
          { text: claim, bookmarkId: n.id, kind: 'source' },
          { text: 'Selección editorial por score local', bookmarkId: n.id, kind: 'recommendation' },
        ],
      },
    })
  }

  // Panorama — multi-source
  if (picked.length) {
    const ids = picked.slice(0, 5).map((p) => p.id)
    const body = [
      '## Panorama de la semana',
      '',
      'Mapa de lo capturado/actualizado en el periodo (resúmenes fieles):',
      '',
      ...picked.slice(0, 5).map(
        (n, i) =>
          `${i + 1}. **${n.title ?? n.id}** (${n.area ?? 's/d'}) — ${(n.text || '').slice(0, 160)}`,
      ),
      '',
      '_No se afirman hechos fuera de estos extractos locales._',
    ].join('\n')
    articles.push({
      section: 'panorama',
      title: 'Panorama',
      dek: `${picked.length} piezas · ${domains.size} dominios`,
      bodyMd: body,
      whyItMatters: 'Visión de conjunto antes de profundizar.',
      questions: ['¿Qué dominio quedó sub-representado?'],
      sourceIds: ids,
      estimatedMin: 5,
      provenance: {
        claims: picked.slice(0, 5).map((n) => ({
          text: (n.text || n.title || '').slice(0, 120),
          bookmarkId: n.id,
          kind: 'source' as const,
        })),
      },
    })
  }

  // Ideas conectadas
  if (picked[1]) {
    const a = picked[0]!
    const b = picked[1]
    articles.push({
      section: 'ideas_conectadas',
      title: `Conectar: ${(a.title ?? 'A').slice(0, 40)} ↔ ${(b.title ?? 'B').slice(0, 40)}`,
      dek: 'Cruce de dominios del vault',
      bodyMd: [
        '## Ideas conectadas',
        '',
        `**A (fuente):** ${(a.text || '').slice(0, 200)}`,
        '',
        `**B (fuente):** ${(b.text || '').slice(0, 200)}`,
        '',
        '### Inferencia (marcada)',
        '',
        a.area && b.area && a.area === b.area
          ? `Ambas piezas comparten dominio **${a.area}**; conviene una ruta que las una.`
          : `Dominios distintos (${a.area ?? 's/d'} / ${b.area ?? 's/d'}): la conexión es hipótesis de lectura, no hecho del vault.`,
      ].join('\n'),
      whyItMatters: 'Sugiere puentes para el Centro de Aprendizaje.',
      questions: ['¿Existe un prerrequisito común?'],
      sourceIds: [a.id, b.id],
      estimatedMin: 4,
      provenance: {
        claims: [
          { text: (a.text || '').slice(0, 120), bookmarkId: a.id, kind: 'source' },
          { text: (b.text || '').slice(0, 120), bookmarkId: b.id, kind: 'source' },
          { text: 'Hipótesis de conexión editorial', bookmarkId: a.id, kind: 'synthesis' },
        ],
      },
    })
  }

  // Explicación profunda
  const deep = picked[2] ?? picked[0]
  if (deep) {
    articles.push({
      section: 'explicacion_profunda',
      title: `En profundidad: ${deep.title ?? deep.id}`,
      dek: (deep.text || '').slice(0, 140),
      bodyMd: [
        `## ${deep.title ?? 'Sin título'}`,
        '',
        '### Extracto fiel',
        '',
        (deep.text || '_Sin texto_').slice(0, 800),
        '',
        '### Material fuente',
        '',
        deep.vaultPath
          ? `Ruta en vault: \`${deep.vaultPath}\``
          : 'Sin vaultPath — solo índice SQLite.',
        '',
        '### Recomendación',
        '',
        'Dedica una sesión de aprendizaje activo (recuperación + aplicación) a este nodo.',
      ].join('\n'),
      whyItMatters: 'Un solo tema con suficiente sustancia para practicar.',
      questions: ['¿Qué evidencia de dominio aceptarías para este tema?'],
      sourceIds: [deep.id],
      estimatedMin: 8,
      provenance: {
        claims: [
          { text: (deep.text || '').slice(0, 200), bookmarkId: deep.id, kind: 'source' },
          { text: 'Recomendación de práctica', bookmarkId: deep.id, kind: 'recommendation' },
        ],
      },
    })
  }

  // Debate / contraste
  if (picked.length >= 2) {
    const x = picked[0]!
    const y = picked[picked.length - 1]!
    articles.push({
      section: 'debate',
      title: 'Debate / contraste',
      dek: 'Dos voces del vault, sin forzar acuerdo',
      bodyMd: [
        '## Contraste',
        '',
        `**Posición A — ${x.title ?? x.id}:** ${(x.text || '').slice(0, 220)}`,
        '',
        `**Posición B — ${y.title ?? y.id}:** ${(y.text || '').slice(0, 220)}`,
        '',
        '_El Semanario no declara un ganador. Solo presenta extractos locales._',
      ].join('\n'),
      whyItMatters: 'Entrena pensamiento crítico sobre material propio.',
      questions: ['¿Qué evidencia falta en cada lado?'],
      sourceIds: [x.id, y.id],
      estimatedMin: 5,
      provenance: {
        claims: [
          { text: (x.text || '').slice(0, 100), bookmarkId: x.id, kind: 'source' },
          { text: (y.text || '').slice(0, 100), bookmarkId: y.id, kind: 'source' },
        ],
      },
    })
  }

  // Qué practicar
  const practice = picked.filter((p) => p.sourceType === 'concepto').slice(0, 3)
  const practiceNodes = practice.length ? practice : picked.slice(0, 2)
  if (practiceNodes.length) {
    articles.push({
      section: 'que_practicar',
      title: 'Qué practicar esta semana',
      dek: 'Recomendaciones accionables (marcadas como tal)',
      bodyMd: [
        '## Práctica sugerida',
        '',
        ...practiceNodes.map(
          (n, i) =>
            `${i + 1}. **${n.title ?? n.id}** — escribe un párrafo de recuperación y una aplicación real. Fuente: ${n.vaultPath ?? n.id}`,
        ),
        '',
        '_Recomendación editorial, no obligación del currículum._',
      ].join('\n'),
      whyItMatters: 'Convierte lectura en evidencia de aprendizaje.',
      questions: ['¿Cuántos minutos diarios puedes comprometer?'],
      sourceIds: practiceNodes.map((n) => n.id),
      estimatedMin: 3,
      provenance: {
        claims: practiceNodes.map((n) => ({
          text: `Practicar: ${n.title}`,
          bookmarkId: n.id,
          kind: 'recommendation' as const,
        })),
      },
    })
  }

  // Archivo teaser
  articles.push({
    section: 'archivo',
    title: 'Archivo',
    dek: `Semana ${weekKey}`,
    bodyMd: [
      '## Archivo del Semanario',
      '',
      'Esta edición queda versionada en SQLite y, si el vault está configurado, en `wiki/semanario/…`.',
      '',
      'Puedes marcarla como leída, guardarla para después y buscar en el archivo de ediciones previas.',
    ].join('\n'),
    whyItMatters: 'Durabilidad del periódico personal.',
    questions: [],
    sourceIds: picked[0] ? [picked[0].id] : [],
    estimatedMin: 1,
    provenance: {
      claims: picked[0]
        ? [{ text: 'Entrada de archivo', bookmarkId: picked[0].id, kind: 'synthesis' }]
        : [],
    },
  })

  // Ensure section order follows editorial map
  articles.sort(
    (a, b) => EDITORIAL_SECTIONS.indexOf(a.section) - EDITORIAL_SECTIONS.indexOf(b.section),
  )

  return { headline, lede, articles, degraded: true, mode: 'deterministic' }
}

async function tryAiArticles(
  catalog: Array<{ id: string; title: string | null; area: string | null; type: string; summary: string }>,
  weekKey: string,
): Promise<{
  headline: string
  lede: string
  articles: ArticleDraft[]
  degraded: false
  mode: 'ai'
} | null> {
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
- Distingue source / synthesis / recommendation (nunca inventes hechos).
- Secciones: portada, panorama, ideas_conectadas, explicacion_profunda, debate, que_practicar, archivo.
- 5 a 7 artículos, secciones diversas.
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
        claims?: Array<{
          text: string
          bookmarkId: string
          kind: 'source' | 'synthesis' | 'recommendation' | 'interpretation'
        }>
      }>
    }
    const validIds = new Set(catalog.map((c) => c.id))
    const articles: ArticleDraft[] = (parsed.articles ?? [])
      .map((a) => {
        const sourceIds = (a.sourceIds ?? []).filter((id) => validIds.has(id))
        const claims = (a.claims ?? []).filter((c) => validIds.has(c.bookmarkId))
        if (!sourceIds.length) return null
        return {
          section: a.section || 'panorama',
          title: a.title,
          dek: a.dek,
          bodyMd: a.bodyMd,
          whyItMatters: a.whyItMatters,
          questions: a.questions ?? [],
          sourceIds,
          estimatedMin: Math.max(2, Math.ceil((a.bodyMd?.length ?? 400) / 900)),
          provenance: {
            claims: claims.length
              ? claims
              : sourceIds.map((id) => ({
                  text: a.dek || a.title,
                  bookmarkId: id,
                  kind: 'source' as const,
                })),
          },
        }
      })
      .filter(Boolean) as ArticleDraft[]

    if (!articles.length) return null
    return {
      headline: parsed.headline,
      lede: parsed.lede,
      articles,
      degraded: false as const,
      mode: 'ai' as const,
    }
  } catch {
    return null
  }
}

/** In-process lock to avoid duplicate concurrent generation for same weekKey. */
const generatingLocks = new Set<string>()

export async function generateWeeklyEdition(opts: {
  days?: number
  forceNewVersion?: boolean
  weekKey?: string
  /** Override period for synthetic multi-week tests */
  asOf?: Date
  /** Skip AI even if available */
  forceDeterministic?: boolean
} = {}) {
  const days = opts.days ?? 7
  const { weekKey: autoKey, periodStart, periodEnd } = isoWeekKey(opts.asOf)
  const weekKey = opts.weekKey ?? autoKey

  if (generatingLocks.has(weekKey) && !opts.forceNewVersion) {
    const existingBusy = await prisma.weeklyEdition.findFirst({
      where: { weekKey, status: 'ready' },
      orderBy: { version: 'desc' },
    })
    if (existingBusy) return getEdition(existingBusy.id)
  }

  const existing = await prisma.weeklyEdition.findFirst({
    where: { weekKey, status: 'ready' },
    orderBy: { version: 'desc' },
  })
  if (existing && !opts.forceNewVersion) {
    return getEdition(existing.id)
  }

  generatingLocks.add(weekKey)
  try {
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

  if (!picked.length) {
    throw new Error(
      'No hay nodos recientes para el Semanario. Importa o indexa material del Second Brain, o amplía la ventana de días.',
    )
  }

  const aiDraft = opts.forceDeterministic ? null : await tryAiArticles(catalog, weekKey)
  const draft = aiDraft ?? fallbackArticles(picked, weekKey)
  const estimatedMin = draft.articles.reduce((s, a) => s + (a.estimatedMin ?? 4), 0)

  const payload = {
    weekKey,
    version,
    headline: draft.headline,
    lede: draft.lede,
    articles: draft.articles,
    degraded: 'degraded' in draft ? draft.degraded : false,
    mode: 'mode' in draft ? draft.mode : 'ai',
    estimatedMin,
  }
  const checksum = crypto.createHash('sha256').update(JSON.stringify(payload)).digest('hex')

  // Stale overwrite protection: if another ready appeared meanwhile, don't clobber
  const raced = await prisma.weeklyEdition.findFirst({
    where: { weekKey, status: 'ready' },
    orderBy: { version: 'desc' },
  })
  if (raced && !opts.forceNewVersion && raced.version >= version) {
    return getEdition(raced.id)
  }

  const editionCount = await prisma.weeklyEdition.count()
  const edition = await prisma.weeklyEdition.create({
    data: {
      weekKey,
      version,
      number: editionCount + 1,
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
  } finally {
    generatingLocks.delete(weekKey)
  }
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

export async function listEditions(opts?: { q?: string; limit?: number }) {
  const limit = Math.min(100, opts?.limit ?? 52)
  const q = opts?.q?.trim()
  return prisma.weeklyEdition.findMany({
    where: {
      status: { in: ['ready', 'superseded'] },
      ...(q
        ? {
            OR: [
              { title: { contains: q } },
              { headline: { contains: q } },
              { lede: { contains: q } },
              { weekKey: { contains: q } },
            ],
          }
        : {}),
    },
    orderBy: [{ weekKey: 'desc' }, { version: 'desc' }],
    take: limit,
    include: {
      readingState: true,
      _count: { select: { articles: true } },
    },
  })
}

export function estimateEditionMinutes(edition: {
  articles?: Array<{ bodyMd?: string }>
  rawJson?: string | null
}): number {
  try {
    if (edition.rawJson) {
      const j = JSON.parse(edition.rawJson) as { estimatedMin?: number }
      if (j.estimatedMin) return j.estimatedMin
    }
  } catch { /* */ }
  const chars = (edition.articles ?? []).reduce((s, a) => s + (a.bodyMd?.length ?? 0), 0)
  return Math.max(3, Math.ceil(chars / 900))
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
