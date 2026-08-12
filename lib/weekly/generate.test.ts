/**
 * Semanario generate — unit + DB sintética.
 */
import { describe, it, before, after, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'midor-weekly-'))
const dbPath = path.join(tmpRoot, 'test.db')
const vaultPath = path.join(tmpRoot, 'vault')
fs.mkdirSync(path.join(vaultPath, 'wiki'), { recursive: true })

process.env.DATABASE_URL = `file:${dbPath}`
process.env.MIDOR_VAULT_PATH = vaultPath
process.env.MIDOR_APP_DATA = path.join(tmpRoot, 'appdata')
delete process.env.MIDOR_STRICT_VAULT
for (const key of [
  'ANTHROPIC_API_KEY',
  'OPENAI_API_KEY',
  'XAI_API_KEY',
  'GROK_API_KEY',
  'GEMINI_API_KEY',
  'MIDOR_LLM_API_KEY',
]) {
  delete process.env[key]
}

const repoRoot = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..')
{
  const Database = require('better-sqlite3') as typeof import('better-sqlite3')
  const sql = fs.readFileSync(path.join(repoRoot, 'prisma/schema.full.sql'), 'utf8')
  const raw = new Database(dbPath)
  raw.exec(sql)
  raw.close()
}

type PrismaLike = import('@/app/generated/prisma/client').PrismaClient
let prisma: PrismaLike
let generateWeeklyEdition: typeof import('./generate').generateWeeklyEdition
let getEdition: typeof import('./generate').getEdition
let listEditions: typeof import('./generate').listEditions
let setReadingState: typeof import('./generate').setReadingState
let estimateEditionMinutes: typeof import('./generate').estimateEditionMinutes
let scoreNode: typeof import('./generate').scoreNode
let fallbackArticles: typeof import('./generate').fallbackArticles
let writeEditionToVault: typeof import('./generate').writeEditionToVault

async function seedNode(suffix: string, opts?: { area?: string; sourceType?: string; daysAgo?: number }) {
  const daysAgo = opts?.daysAgo ?? 1
  const ts = new Date(Date.now() - daysAgo * 86400000)
  return prisma.bookmark.create({
    data: {
      sourceId: `wiki/weekly-${suffix}.md`,
      sourceType: opts?.sourceType ?? 'concepto',
      title: `Nodo semanal ${suffix}`,
      text: `Texto de sustancia para el semanario ${suffix}. `.repeat(20),
      content: `Contenido ${suffix}`,
      area: opts?.area ?? 'ia',
      source: 'vault',
      vaultPath: `wiki/weekly-${suffix}.md`,
      status: 'procesado',
      updatedAt: ts,
      importedAt: ts,
    },
  })
}

describe('weekly generate pure helpers', () => {
  before(async () => {
    const mod = await import('./generate')
    scoreNode = mod.scoreNode
    fallbackArticles = mod.fallbackArticles
    estimateEditionMinutes = mod.estimateEditionMinutes
  })

  it('scoreNode boosts concepto and recent nodes', () => {
    const now = Date.now()
    const used = new Map<string, number>([['ia', 2]])
    const recent = scoreNode(
      {
        updatedAt: new Date(now - 3600_000),
        importedAt: new Date(now - 3600_000),
        area: 'ia',
        sourceType: 'concepto',
        text: 'x'.repeat(500),
        title: 'A',
      },
      now,
      used,
    )
    const fuente = scoreNode(
      {
        updatedAt: new Date(now - 3600_000),
        importedAt: new Date(now - 3600_000),
        area: 'ia',
        sourceType: 'fuente',
        text: 'x'.repeat(100),
        title: 'F',
      },
      now,
      used,
    )
    const insight = scoreNode(
      {
        updatedAt: new Date(now - 3600_000),
        importedAt: new Date(now - 3600_000),
        area: null,
        sourceType: 'insight',
        text: '',
        title: null,
      },
      now,
      used,
    )
    const old = scoreNode(
      {
        updatedAt: new Date(now - 30 * 86400000),
        importedAt: new Date(now - 30 * 86400000),
        area: null,
        sourceType: 'otro',
        text: 'y',
        title: 'B',
      },
      now,
      used,
    )
    assert.ok(recent > old)
    assert.ok(fuente > 0)
    assert.ok(insight > 0)
  })

  it('fallbackArticles builds full editorial sections from picks', () => {
    const picks = [
      {
        id: '1',
        title: 'Titular A',
        text: 'Cuerpo A '.repeat(40),
        area: 'ia',
        sourceType: 'concepto',
        vaultPath: 'wiki/a.md',
        authorName: 'Alice',
      },
      {
        id: '2',
        title: 'Titular B',
        text: 'Cuerpo B '.repeat(40),
        area: 'sistemas',
        sourceType: 'fuente',
        vaultPath: 'wiki/b.md',
        authorName: null,
      },
      {
        id: '3',
        title: 'Titular C',
        text: 'Cuerpo C '.repeat(40),
        area: 'ia',
        sourceType: 'concepto',
        vaultPath: null,
        authorName: null,
      },
    ]
    const draft = fallbackArticles(picks, '2026-W10')
    assert.equal(draft.degraded, true)
    assert.equal(draft.mode, 'deterministic')
    assert.ok(draft.headline.includes('Titular'))
    assert.ok(draft.articles.length >= 5)
    const sections = new Set(draft.articles.map((a) => a.section))
    assert.ok(sections.has('portada'))
    assert.ok(sections.has('panorama'))
    assert.ok(sections.has('archivo'))
    for (const a of draft.articles) {
      assert.ok(a.sourceIds.length >= 0)
      assert.ok((a.estimatedMin ?? 0) > 0)
    }
  })

  it('fallbackArticles with empty pick still returns archivo-only structure', () => {
    const draft = fallbackArticles([], '2026-W01')
    assert.equal(draft.headline, 'Semanario 2026-W01')
    assert.ok(draft.articles.some((a) => a.section === 'archivo'))
  })

  it('fallbackArticles handles null titles and single-node catalog', () => {
    const one = fallbackArticles(
      [
        {
          id: 'only',
          title: null,
          text: '',
          area: null,
          sourceType: 'insight',
          vaultPath: null,
          authorName: null,
        },
      ],
      '2026-W02',
    )
    assert.ok(one.headline.includes('Semanario') || one.articles.length >= 1)
    assert.ok(one.articles.some((a) => a.section === 'portada'))
    // same-area connection branch
    const same = fallbackArticles(
      [
        {
          id: '1',
          title: 'A',
          text: 'ta',
          area: 'ia',
          sourceType: 'concepto',
          vaultPath: 'a.md',
          authorName: null,
        },
        {
          id: '2',
          title: 'B',
          text: 'tb',
          area: 'ia',
          sourceType: 'concepto',
          vaultPath: null,
          authorName: null,
        },
      ],
      '2026-W03',
    )
    assert.ok(same.articles.some((a) => a.section === 'ideas_conectadas'))
  })

  it('estimateEditionMinutes prefers rawJson estimatedMin', () => {
    assert.equal(estimateEditionMinutes({ rawJson: JSON.stringify({ estimatedMin: 12 }) }), 12)
    assert.equal(
      estimateEditionMinutes({ articles: [{ bodyMd: 'x'.repeat(1800) }] }),
      Math.max(3, Math.ceil(1800 / 900)),
    )
    assert.equal(estimateEditionMinutes({ rawJson: 'not-json' }), 3)
  })

  it('parseAiWeeklyArticles accepts valid JSON and filters invalid sourceIds', async () => {
    const { parseAiWeeklyArticles } = await import('./generate')
    const catalog = [{ id: 'a' }, { id: 'b' }]
    const ok = parseAiWeeklyArticles(
      JSON.stringify({
        headline: 'H',
        lede: 'L',
        articles: [
          {
            section: 'portada',
            title: 'T1',
            dek: 'd',
            bodyMd: 'body',
            sourceIds: ['a', 'ghost'],
            claims: [{ text: 'c', bookmarkId: 'a', kind: 'source' }],
          },
          {
            title: 'T2',
            bodyMd: 'x'.repeat(500),
            sourceIds: ['b'],
            // no claims → synthesized from dek/title
          },
          {
            title: 'drop',
            bodyMd: 'y',
            sourceIds: ['ghost'],
          },
        ],
      }),
      catalog,
    )
    assert.ok(ok)
    assert.equal(ok!.mode, 'ai')
    assert.equal(ok!.articles.length, 2)
    assert.equal(ok!.articles[0]!.sourceIds.includes('ghost'), false)
    assert.ok(ok!.articles[1]!.provenance.claims.length >= 1)

    assert.equal(parseAiWeeklyArticles('not-json', catalog), null)
    assert.equal(
      parseAiWeeklyArticles(JSON.stringify({ headline: 'h', lede: 'l', articles: [] }), catalog),
      null,
    )
    assert.equal(
      parseAiWeeklyArticles(
        '```json\n' +
          JSON.stringify({
            headline: 'h',
            lede: 'l',
            articles: [{ title: 't', bodyMd: 'b', sourceIds: ['a'] }],
          }) +
          '\n```',
        catalog,
      )?.articles.length,
      1,
    )
    assert.equal(parseAiWeeklyArticles(JSON.stringify({ headline: '', lede: 'l', articles: [] }), catalog), null)
    assert.equal(parseAiWeeklyArticles(JSON.stringify({ headline: 'h', lede: 'l', articles: {} }), catalog), null)
    const normalized = parseAiWeeklyArticles(
      JSON.stringify({
        headline: 'h',
        lede: 'l',
        articles: [{ section: 'inventada', title: 't', bodyMd: 'b', sourceIds: ['a'], questions: [1, 'q'] }],
      }),
      catalog,
    )
    assert.equal(normalized?.articles[0]?.section, 'panorama')
    assert.deepEqual(normalized?.articles[0]?.questions, ['q'])
  })

  it('parseAiWeeklyArticles rejects malformed editorial shapes without publishing partial copy', async () => {
    const { parseAiWeeklyArticles } = await import('./generate')
    const catalog = [{ id: 'known' }]
    const invalidRoots: unknown[] = [null, [], 7, 'text']
    for (const root of invalidRoots) {
      assert.equal(parseAiWeeklyArticles(JSON.stringify(root), catalog), null)
    }

    for (const root of [
      { headline: 3, lede: 'L', articles: [] },
      { headline: 'H', lede: '', articles: [] },
      { headline: 'H', lede: 3, articles: [] },
    ]) {
      assert.equal(parseAiWeeklyArticles(JSON.stringify(root), catalog), null)
    }

    const invalidArticles: unknown[] = [
      null,
      [],
      'article',
      { title: 1, bodyMd: 'body', sourceIds: ['known'] },
      { title: 'Title', bodyMd: 1, sourceIds: ['known'] },
      { title: 'Title', bodyMd: 'body' },
      { title: 'Title', bodyMd: 'body', sourceIds: 'known' },
    ]
    assert.equal(
      parseAiWeeklyArticles(
        JSON.stringify({ headline: 'H', lede: 'L', articles: invalidArticles }),
        catalog,
      ),
      null,
    )
  })

  it('parseAiWeeklyArticles keeps only attributable claims and normalizes optional copy', async () => {
    const { parseAiWeeklyArticles } = await import('./generate')
    const parsed = parseAiWeeklyArticles(
      JSON.stringify({
        headline: 'H',
        lede: 'L',
        articles: [
          {
            section: 'debate',
            title: 'Attributed',
            dek: 7,
            bodyMd: 'body',
            whyItMatters: 8,
            questions: 'not-an-array',
            sourceIds: ['known'],
            claims: [
              null,
              [],
              'claim',
              { text: '', bookmarkId: 'known', kind: 'source' },
              { text: 'claim', bookmarkId: 2, kind: 'source' },
              { text: 'claim', bookmarkId: 'ghost', kind: 'source' },
              { text: 'claim', bookmarkId: 'known', kind: 'invented' },
              { text: 'claim', bookmarkId: 'known', kind: 'interpretation' },
            ],
          },
        ],
      }),
      [{ id: 'known' }],
    )
    assert.equal(parsed?.articles.length, 1)
    assert.equal(parsed?.articles[0]?.section, 'debate')
    assert.equal(parsed?.articles[0]?.dek, undefined)
    assert.equal(parsed?.articles[0]?.whyItMatters, undefined)
    assert.deepEqual(parsed?.articles[0]?.questions, [])
    assert.deepEqual(parsed?.articles[0]?.provenance.claims, [
      { text: 'claim', bookmarkId: 'known', kind: 'interpretation' },
    ])
  })
})

describe('weekly generate integration', () => {
  before(async () => {
    const dbMod = await import('@/lib/db')
    prisma = dbMod.default as PrismaLike
    const mod = await import('./generate')
    generateWeeklyEdition = mod.generateWeeklyEdition
    getEdition = mod.getEdition
    listEditions = mod.listEditions
    setReadingState = mod.setReadingState
    writeEditionToVault = mod.writeEditionToVault
  })

  after(() => {
    try {
      fs.rmSync(tmpRoot, { recursive: true, force: true })
    } catch {
      /* */
    }
  })

  beforeEach(async () => {
    await prisma.weeklyReadingState.deleteMany()
    await prisma.weeklyArticleSource.deleteMany()
    await prisma.weeklyArticle.deleteMany()
    await prisma.weeklyEdition.deleteMany()
    await prisma.bookmark.deleteMany()
    fs.rmSync(path.join(vaultPath, 'wiki', 'semanario'), { recursive: true, force: true })
  })

  it('generateWeeklyEdition produces ready edition with vault file', async () => {
    await seedNode('a', { area: 'ia', sourceType: 'concepto' })
    await seedNode('b', { area: 'sistemas', sourceType: 'fuente' })
    await seedNode('c', { area: 'ia', sourceType: 'concepto' })

    const ed = await generateWeeklyEdition({ days: 14 })
    assert.ok(ed)
    assert.equal(ed!.status, 'ready')
    assert.ok(ed!.articles.length >= 3)
    assert.ok(ed!.checksum)
    assert.ok(ed!.vaultPath)
    const abs = path.join(vaultPath, ed!.vaultPath!)
    assert.ok(fs.existsSync(abs), 'vault markdown written')
    const md = fs.readFileSync(abs, 'utf8')
    assert.match(md, /type: semanario/)
    assert.match(md, /checksum:/)

    const listed = await listEditions({ limit: 10 })
    assert.ok(listed.some((e) => e.id === ed!.id))

    const filtered = await listEditions({ q: ed!.weekKey, limit: 5 })
    assert.ok(filtered.length >= 1)

    await setReadingState(ed!.id, { read: true, scrollPct: 40 })
    const again = await getEdition(ed!.id)
    assert.equal(again?.readingState?.read, true)
    assert.equal(again?.readingState?.scrollPct, 40)
  })

  it('returns existing ready edition when not forceNewVersion', async () => {
    await seedNode('x1')
    await seedNode('x2')
    const first = await generateWeeklyEdition({ days: 14 })
    const second = await generateWeeklyEdition({ days: 14 })
    assert.equal(first!.id, second!.id)
  })

  it('coalesces two concurrent generations before a ready edition exists', async () => {
    await seedNode('concurrent-1')
    await seedNode('concurrent-2')
    const [first, second] = await Promise.all([
      generateWeeklyEdition({ days: 14 }),
      generateWeeklyEdition({ days: 14 }),
    ])
    assert.equal(first?.id, second?.id)
    assert.equal(await prisma.weeklyEdition.count({ where: { status: 'ready' } }), 1)
  })

  it('forceNewVersion supersedes previous and bumps version', async () => {
    await seedNode('y1')
    await seedNode('y2')
    const first = await generateWeeklyEdition({ days: 14 })
    const second = await generateWeeklyEdition({
      days: 14,
      forceNewVersion: true,
    })
    assert.notEqual(first!.id, second!.id)
    assert.ok((second!.version ?? 0) > (first!.version ?? 0))
    const old = await getEdition(first!.id)
    assert.equal(old?.status, 'superseded')
  })

  it('throws when no recent nodes', async () => {
    await assert.rejects(
      () => generateWeeklyEdition({ days: 1 }),
      /No hay nodos/i,
    )
  })

  it('rejects an invalid or date-inconsistent ISO week before creating an edition', async () => {
    await assert.rejects(
      () => generateWeeklyEdition({ weekKey: '2026-W00' }),
      /weekKey inválido/i,
    )
    await assert.rejects(
      () =>
        generateWeeklyEdition({
          weekKey: '2026-W11',
          asOf: new Date('2026-01-08T12:00:00.000Z'),
        }),
      /no coincide/i,
    )
    assert.equal(await prisma.weeklyEdition.count(), 0)
  })

  it('expires an abandoned generation lease and produces the next durable version', async () => {
    await seedNode('lease')
    const asOf = new Date()
    const { isoWeekKeyFromDate } = await import('./week-key')
    const period = isoWeekKeyFromDate(asOf)
    const stale = await prisma.weeklyEdition.create({
      data: {
        weekKey: period.weekKey,
        version: 3,
        number: 1,
        title: 'Abandoned',
        headline: 'Abandoned',
        lede: 'Abandoned',
        status: 'generating',
        generatedAt: new Date(Date.now() - 10 * 60_000),
        periodStart: period.periodStart,
        periodEnd: period.periodEnd,
      },
    })

    const ready = await generateWeeklyEdition({
      asOf,
      days: 14,
    })
    assert.equal((await prisma.weeklyEdition.findUnique({ where: { id: stale.id } }))?.status, 'error')
    assert.equal(ready?.status, 'ready')
    assert.equal(ready?.version, 4)
  })

  it('writeEditionToVault returns null for missing edition', async () => {
    const r = await writeEditionToVault('nonexistent-id-xyz')
    assert.equal(r, null)
  })

  it('writeEditionToVault is idempotent for the same checksum and rejects a conflicting v1 file', async () => {
    await seedNode('vault-idempotent')
    const ed = await generateWeeklyEdition({ days: 14 })
    assert.ok(ed?.vaultPath)
    assert.equal(await writeEditionToVault(ed!.id), ed!.vaultPath)

    await prisma.weeklyEdition.update({
      where: { id: ed!.id },
      data: { checksum: 'different-checksum' },
    })
    await assert.rejects(() => writeEditionToVault(ed!.id), /edición distinta/i)
  })

  it('listEditions without query returns ready editions', async () => {
    await seedNode('lq1')
    await seedNode('lq2')
    await generateWeeklyEdition({ days: 14, forceNewVersion: true })
    const all = await listEditions()
    assert.ok(all.length >= 1)
    const emptyQ = await listEditions({ q: '   ', limit: 2 })
    assert.ok(Array.isArray(emptyQ))
  })

  it('setReadingState partial patches', async () => {
    await seedNode('rs1')
    await seedNode('rs2')
    const ed = await generateWeeklyEdition({
      days: 14,
      forceNewVersion: true,
    })
    await setReadingState(ed!.id, { savedForLater: true })
    await setReadingState(ed!.id, { scrollPct: 10 })
    await setReadingState(ed!.id, { read: true, savedForLater: false, scrollPct: 99 })
    const again = await getEdition(ed!.id)
    assert.equal(again?.readingState?.read, true)
    assert.equal(again?.readingState?.scrollPct, 99)
  })

  it('setReadingState clamps scroll percentage', async () => {
    await seedNode('clamp1')
    const ed = await generateWeeklyEdition({ days: 14 })
    assert.ok(ed)
    const high = await setReadingState(ed!.id, { scrollPct: 500 })
    assert.equal(high.scrollPct, 100)
    const invalid = await setReadingState(ed!.id, { scrollPct: Number.NaN })
    assert.equal(invalid.scrollPct, 0)
  })

  it('estimateEditionMinutes handles absent article bodies and a non-positive raw estimate', () => {
    assert.equal(estimateEditionMinutes({ articles: [{}, { bodyMd: undefined }] }), 3)
    assert.equal(estimateEditionMinutes({ rawJson: JSON.stringify({ estimatedMin: 0 }) }), 3)
  })
})
