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

export {
  isoWeekKeyFromDate,
  isIsoWeekPeriodValid,
  atMostOneReadyPerWeek,
} from './week-key'
import { isoWeekKeyFromDate } from './week-key'

/** @deprecated use isoWeekKeyFromDate */
function isoWeekKey(d = new Date()) {
  return isoWeekKeyFromDate(d)
}

/** Stable editorial ranking policy shared by generation and validation. */
export function scoreNode(n: {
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
export function fallbackArticles(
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

/**
 * Pure parse of AI weekly JSON with the same validation policy used by generation.
 * Invalid JSON / empty articles → null (caller falls back to deterministic).
 */
export function parseAiWeeklyArticles(
  rawText: string,
  catalog: Array<{ id: string }>,
): {
  headline: string
  lede: string
  articles: ArticleDraft[]
  degraded: false
  mode: 'ai'
} | null {
  try {
    const text = rawText.trim().replace(/^```json\s*/i, '').replace(/```$/i, '').trim()
    const parsed = JSON.parse(text) as unknown
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null
    const root = parsed as Record<string, unknown>
    if (
      typeof root.headline !== 'string' || !root.headline.trim() ||
      typeof root.lede !== 'string' || !root.lede.trim() ||
      !Array.isArray(root.articles)
    ) return null

    const validIds = new Set(catalog.map((c) => c.id))
    const validSections = new Set<WeeklySection>(EDITORIAL_SECTIONS)
    const validClaimKinds = new Set(['source', 'synthesis', 'recommendation', 'interpretation'])
    const articles: ArticleDraft[] = root.articles
      .map((raw) => {
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
        const a = raw as Record<string, unknown>
        if (
          typeof a.title !== 'string' || !a.title.trim() ||
          typeof a.bodyMd !== 'string' || !a.bodyMd.trim()
        ) return null
        const sourceIds = Array.isArray(a.sourceIds)
          ? a.sourceIds.filter((id): id is string => typeof id === 'string' && validIds.has(id))
          : []
        const claims = Array.isArray(a.claims)
          ? a.claims.flatMap((rawClaim) => {
              if (!rawClaim || typeof rawClaim !== 'object' || Array.isArray(rawClaim)) return []
              const claim = rawClaim as Record<string, unknown>
              if (
                typeof claim.text !== 'string' || !claim.text.trim() ||
                typeof claim.bookmarkId !== 'string' || !validIds.has(claim.bookmarkId) ||
                typeof claim.kind !== 'string' || !validClaimKinds.has(claim.kind)
              ) return []
              return [{
                text: claim.text,
                bookmarkId: claim.bookmarkId,
                kind: claim.kind as 'source' | 'synthesis' | 'recommendation' | 'interpretation',
              }]
            })
          : []
        if (!sourceIds.length) return null
        const section = typeof a.section === 'string' && validSections.has(a.section as WeeklySection)
          ? a.section as WeeklySection
          : 'panorama'
        const questions = Array.isArray(a.questions)
          ? a.questions.filter((q): q is string => typeof q === 'string' && Boolean(q.trim()))
          : []
        return {
          section,
          title: a.title,
          dek: typeof a.dek === 'string' ? a.dek : undefined,
          bodyMd: a.bodyMd,
          whyItMatters: typeof a.whyItMatters === 'string' ? a.whyItMatters : undefined,
          questions,
          sourceIds,
          estimatedMin: Math.max(2, Math.ceil(a.bodyMd.length / 900)),
          provenance: {
            claims: claims.length
              ? claims
              : sourceIds.map((id) => ({
                  text: typeof a.dek === 'string' && a.dek.trim() ? a.dek : a.title,
                  bookmarkId: id,
                  kind: 'source' as const,
                })),
          },
        }
      })
      .filter(Boolean) as ArticleDraft[]

    if (!articles.length) return null
    return {
      headline: root.headline,
      lede: root.lede,
      articles,
      degraded: false as const,
      mode: 'ai' as const,
    }
  } catch {
    return null
  }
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
    return parseAiWeeklyArticles(res.text, catalog)
  } catch {
    return null
  }
}

const WEEKLY_GENERATION_LEASE_MS = 5 * 60_000

/** In-process lock to avoid duplicate concurrent generation for same weekKey. */
const generatingLocks = new Set<string>()

async function waitForReadyEdition(weekKey: string, timeoutMs = 120_000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const ready = await prisma.weeklyEdition.findFirst({
      where: { weekKey, status: 'ready' },
      orderBy: { version: 'desc' },
    })
    if (ready) return getEdition(ready.id)
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  throw new Error('La edición de esta semana sigue generándose. Reintenta en unos minutos.')
}

export async function generateWeeklyEdition(opts: {
  days?: number
  forceNewVersion?: boolean
  weekKey?: string
  /** Fecha editorial de referencia; permite regenerar una semana histórica. */
  asOf?: Date
} = {}) {
  const days = Math.max(1, Math.min(365, Math.floor(opts.days ?? 7)))
  const { weekKey: autoKey, periodStart, periodEnd } = isoWeekKey(opts.asOf)
  const weekKey = opts.weekKey ?? autoKey
  if (!/^\d{4}-W(?:0[1-9]|[1-4]\d|5[0-3])$/.test(weekKey)) {
    throw new Error('weekKey inválido: usa formato ISO YYYY-W01..W53')
  }
  if (opts.weekKey && opts.asOf && opts.weekKey !== autoKey) {
    throw new Error(`weekKey ${opts.weekKey} no coincide con la fecha ${autoKey}`)
  }

  if (generatingLocks.has(weekKey)) {
    return waitForReadyEdition(weekKey)
  }

  generatingLocks.add(weekKey)
  try {

  const existing = await prisma.weeklyEdition.findFirst({
    where: { weekKey, status: 'ready' },
    orderBy: { version: 'desc' },
  })
  if (existing && !opts.forceNewVersion) {
    return getEdition(existing.id)
  }

  // Only an expired lease is an orphan. Fresh rows may belong to another process.
  const leaseCutoff = new Date(Date.now() - WEEKLY_GENERATION_LEASE_MS)
  const orphans = await prisma.weeklyEdition.findMany({
    where: { weekKey, status: 'generating', generatedAt: { lt: leaseCutoff } },
  })
  for (const o of orphans) {
    await prisma.weeklyEdition.update({
      where: { id: o.id },
      data: { status: 'error' },
    })
  }

  const activeGeneration = await prisma.weeklyEdition.findFirst({
    where: { weekKey, status: 'generating' },
    orderBy: { version: 'desc' },
  })
  if (activeGeneration) return waitForReadyEdition(weekKey)

  const maxVersionRow = await prisma.weeklyEdition.findFirst({
    where: { weekKey },
    orderBy: { version: 'desc' },
    select: { version: true },
  })
  const version = (maxVersionRow?.version ?? existing?.version ?? 0) + 1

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

  const referenceTime = opts.asOf?.getTime() ?? Date.now()
  const since = new Date(referenceTime - days * 86400000)
  const nodes = await prisma.bookmark.findMany({
    where: {
      OR: [
        { importedAt: { gte: since, lte: periodEnd } },
        { updatedAt: { gte: since, lte: periodEnd } },
      ],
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

  const aiDraft = await tryAiArticles(catalog, weekKey)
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
  // Intermediate status: never expose `ready` until articles, sources, checksum and vault are coherent
  const edition = await prisma.weeklyEdition.create({
    data: {
      weekKey,
      version,
      number: editionCount + 1,
      title: `Semanario ${weekKey}`,
      headline: draft.headline,
      lede: draft.lede,
      status: 'generating',
      periodStart,
      periodEnd,
      checksum,
      rawJson: JSON.stringify(payload),
    },
  })

  try {
    await prisma.$transaction(async (tx) => {
      for (let i = 0; i < draft.articles.length; i++) {
        const a = draft.articles[i]!
        if (a.estimatedMin != null && a.estimatedMin <= 0) {
          throw new Error('estimatedMin debe ser positivo')
        }
        const article = await tx.weeklyArticle.create({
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
          await tx.weeklyArticleSource.createMany({
            data: sourceIds.map((bookmarkId) => ({
              articleId: article.id,
              bookmarkId,
              role: 'source',
            })),
          })
        }
      }
    })

    const vaultPath = await writeEditionToVault(edition.id)
    await prisma.$transaction(async (tx) => {
      await tx.weeklyEdition.updateMany({
        where: {
          weekKey,
          id: { not: edition.id },
          status: 'ready',
        },
        data: { status: 'superseded' },
      })
      await tx.weeklyEdition.update({
        where: { id: edition.id },
        data: {
          status: 'ready',
          vaultPath: vaultPath ?? undefined,
        },
      })
    })

    return getEdition(edition.id)
  } catch (err) {
    // Leave resumable non-ready state; do not publish partial edition as ready
    await prisma.weeklyEdition.update({
      where: { id: edition.id },
      data: { status: 'error' },
    }).catch(() => {})
    throw err
  }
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
    const existing = fs.readFileSync(abs, 'utf8')
    if (existing.includes(`checksum: ${ed.checksum ?? ''}`)) return rel
    throw new Error(`Ya existe una edición distinta para ${ed.weekKey}; genera una nueva versión.`)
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
  const scrollPct = patch.scrollPct == null
    ? undefined
    : Math.max(0, Math.min(100, Number.isFinite(patch.scrollPct) ? patch.scrollPct : 0))
  return prisma.weeklyReadingState.upsert({
    where: { editionId },
    create: {
      editionId,
      read: patch.read ?? false,
      savedForLater: patch.savedForLater ?? false,
      scrollPct: scrollPct ?? 0,
    },
    update: {
      ...(patch.read !== undefined ? { read: patch.read } : {}),
      ...(patch.savedForLater !== undefined ? { savedForLater: patch.savedForLater } : {}),
      ...(scrollPct !== undefined ? { scrollPct } : {}),
    },
  })
}
