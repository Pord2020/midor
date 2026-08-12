/**
 * X import I/O — jobs + manual file + official import con fetch mock.
 */
import { describe, it, before, after, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'midor-import-io-'))
const dbPath = path.join(tmpRoot, 'test.db')
const appData = path.join(tmpRoot, 'appdata')
fs.mkdirSync(appData, { recursive: true })

process.env.DATABASE_URL = `file:${dbPath}`
process.env.MIDOR_APP_DATA = appData
process.env.MIDOR_VAULT_PATH = path.join(tmpRoot, 'vault')
fs.mkdirSync(process.env.MIDOR_VAULT_PATH, { recursive: true })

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
let imp: typeof import('./import')
let oauth: typeof import('./oauth')

describe('import.ts integration', () => {
  before(async () => {
    const dbMod = await import('@/lib/db')
    prisma = dbMod.default as PrismaLike
    imp = await import('./import')
    oauth = await import('./oauth')
  })

  after(() => {
    try {
      fs.rmSync(tmpRoot, { recursive: true, force: true })
    } catch {
      /* */
    }
  })

  beforeEach(async () => {
    await prisma.xSyncJob.deleteMany()
    await prisma.bookmark.deleteMany()
    await prisma.setting.deleteMany()
    oauth.clearTokens()
  })

  it('createSyncJob dedupes active jobs', async () => {
    const a = await imp.createSyncJob('window_7d', 7)
    const b = await imp.createSyncJob('window_7d', 7)
    assert.equal(a.id, b.id)
    assert.equal(a.status, 'pending')
  })

  it('createSyncJob remains idempotent under concurrent requests', async () => {
    const jobs = await Promise.all(
      Array.from({ length: 20 }, () => imp.createSyncJob('window_7d', 7)),
    )
    assert.equal(new Set(jobs.map((job) => job.id)).size, 1)
  })

  it('listJobs getJob requestCancel', async () => {
    const job = await imp.createSyncJob('backfill_60d', 60)
    const listed = await imp.listJobs(5)
    assert.ok(listed.some((j) => j.id === job.id))
    const got = await imp.getJob(job.id)
    assert.equal(got?.id, job.id)
    const cancelled = await imp.requestCancel(job.id)
    assert.equal(cancelled.cancelRequested, true)
  })

  it('marks a running job from a previous app process as resumable', async () => {
    const job = await imp.createSyncJob('window_7d', 7)
    await prisma.xSyncJob.update({
      where: { id: job.id },
      data: { status: 'running', startedAt: new Date() },
    })
    const recovered = await imp.getJob(job.id)
    assert.equal(recovered?.status, 'paused')
    assert.match(recovered?.errorMessage ?? '', /reinici|reanuda/i)
    const resumed = await imp.createSyncJob('window_7d', 7)
    assert.equal(resumed.id, job.id)
    assert.equal(resumed.status, 'pending')
  })

  it('listJobs pauses every orphaned running job while preserving completed jobs', async () => {
    const orphan = await imp.createSyncJob('window_7d', 7)
    await prisma.xSyncJob.update({
      where: { id: orphan.id },
      data: { status: 'running', startedAt: new Date() },
    })
    const completed = await prisma.xSyncJob.create({
      data: { kind: 'manual_file', status: 'done', windowDays: 0, finishedAt: new Date() },
    })
    const jobs = await imp.listJobs(10)
    assert.equal(jobs.find((job) => job.id === orphan.id)?.status, 'paused')
    assert.equal(jobs.find((job) => job.id === completed.id)?.status, 'done')
    assert.equal((await prisma.xSyncJob.findUnique({ where: { id: orphan.id } }))?.status, 'paused')
  })

  it('previewImportCost scales with window', () => {
    const small = imp.previewImportCost(3)
    const mid = imp.previewImportCost(7)
    const big = imp.previewImportCost(60)
    assert.equal(small.windowDays, 3)
    assert.equal(mid.windowDays, 7)
    assert.equal(big.windowDays, 60)
    assert.ok(typeof (small as { requests?: number }).requests === 'number' || 'rateLimitNote' in small)
    assert.ok(String(small.rateLimitNote).includes('180'))
  })

  it('parseManualImportPayload rejects deep nesting', () => {
    const nested: unknown = { data: [{ id: '1', text: 't' }] }
    // Build deep object
    let cur: Record<string, unknown> = nested as Record<string, unknown>
    for (let i = 0; i < 12; i++) {
      cur.child = {}
      cur = cur.child as Record<string, unknown>
    }
    assert.throws(() => imp.parseManualImportPayload(JSON.stringify(nested)), /anidado/i)
  })

  it('importFromManualFile creates bookmarks and completes job', async () => {
    const file = path.join(tmpRoot, 'export.json')
    fs.writeFileSync(
      file,
      JSON.stringify({
        data: [
          {
            id: 'tw1',
            text: 'Hola desde X',
            author_id: 'u1',
            created_at: '2026-01-01T00:00:00.000Z',
          },
          {
            id: 'tw2',
            text: 'Segundo tweet',
            author_id: 'u1',
            created_at: '2026-01-02T00:00:00.000Z',
          },
        ],
        includes: {
          users: [{ id: 'u1', username: 'alice', name: 'Alice' }],
          media: [],
        },
      }),
    )
    const result = await imp.importFromManualFile(file)
    assert.equal(result.status, 'done')
    assert.equal(result.found, 2)
    assert.ok((result.created ?? 0) >= 1)
    const bm = await prisma.bookmark.findUnique({ where: { sourceId: 'tw1' } })
    assert.ok(bm)
    assert.equal(bm!.sourceType, 'twitter')
    assert.equal(bm!.status, 'needsSync')

    // re-import → duplicated path
    const again = await imp.importFromManualFile(file)
    assert.ok((again.duplicated ?? 0) + (again.updated ?? 0) + (again.created ?? 0) >= 1)
  })

  it('importFromManualFile rejects missing file', async () => {
    await assert.rejects(() => imp.importFromManualFile(path.join(tmpRoot, 'nope.json')), /no encontrado/i)
  })

  it('runOfficialImport errors without oauth', async () => {
    const job = await imp.createSyncJob('window_7d', 7)
    await assert.rejects(() => imp.runOfficialImport(job.id), /no conectada/i)
    const after = await imp.getJob(job.id)
    assert.equal(after?.status, 'error')
  })

  it('runOfficialImport with mock fetch pages', async () => {
    oauth.storeTokens({
      access_token: 'tok',
      refresh_token: 'rt',
      expires_in: 7200,
      userId: 'user1',
      username: 'alice',
    })
    const job = await imp.createSyncJob('window_7d', 7)
    let page = 0
    const fetchImpl = (async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes('/bookmarks')) {
        page++
        if (page === 1) {
          return new Response(
            JSON.stringify({
              data: [
                {
                  id: 'api1',
                  text: 'API bookmark one',
                  author_id: 'u1',
                  created_at: new Date().toISOString(),
                },
              ],
              includes: {
                users: [{ id: 'u1', username: 'alice', name: 'Alice' }],
                media: [],
              },
              meta: { next_token: 'page2', result_count: 1 },
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          )
        }
        return new Response(
          JSON.stringify({
            data: [
              {
                id: 'api2',
                text: 'API bookmark two',
                author_id: 'u1',
                created_at: new Date().toISOString(),
              },
            ],
            includes: {
              users: [{ id: 'u1', username: 'alice', name: 'Alice' }],
              media: [],
            },
            meta: { result_count: 1 },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        )
      }
      return new Response('not found', { status: 404 })
    }) as typeof fetch

    const done = await imp.runOfficialImport(job.id, {
      fetchImpl,
      accessToken: 'tok',
      userId: 'user1',
      baseUrl: 'https://api.x.com',
    })
    assert.equal(done?.status, 'done')
    assert.ok((done?.found ?? 0) >= 1)
    const bm = await prisma.bookmark.findUnique({ where: { sourceId: 'api1' } })
    assert.ok(bm)
  })

  it('runOfficialImport respects cancel mid-flight', async () => {
    oauth.storeTokens({
      access_token: 'tok',
      refresh_token: 'rt',
      expires_in: 7200,
      userId: 'user1',
    })
    const job = await imp.createSyncJob('window_7d', 7)
    await imp.requestCancel(job.id)
    // already cancelled at start after running status? start as pending with cancel flag
    const fetchImpl = (async () =>
      new Response(
        JSON.stringify({
          data: [
            {
              id: 'cx1',
              text: 'cancel me',
              author_id: 'u1',
              created_at: new Date().toISOString(),
            },
          ],
          includes: { users: [{ id: 'u1', username: 'a' }], media: [] },
          meta: { result_count: 1 },
        }),
        { status: 200 },
      )) as typeof fetch
    // cancel before run — job still pending; runOfficialImport checks cancelled at start
    await prisma.xSyncJob.update({
      where: { id: job.id },
      data: { status: 'cancelled' },
    })
    const r = await imp.runOfficialImport(job.id, {
      fetchImpl,
      accessToken: 'tok',
      userId: 'user1',
    })
    assert.equal(r?.status, 'cancelled')
  })

  it('aborts an active request when cancellation is requested', async () => {
    const job = await imp.createSyncJob('window_7d', 7)
    let started!: () => void
    const didStart = new Promise<void>((resolve) => {
      started = resolve
    })
    const fetchImpl: typeof fetch = async (_input, init) => {
      started()
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener(
          'abort',
          () => reject(new DOMException('Aborted', 'AbortError')),
          { once: true },
        )
      })
    }
    const pending = imp.runOfficialImport(job.id, {
      fetchImpl,
      accessToken: 'tok',
      userId: 'user1',
    })
    await didStart
    await imp.requestCancel(job.id)
    const cancelled = await pending
    assert.equal(cancelled?.status, 'cancelled')
  })

  it('marks exhausted rate limit as paused and resumable, never done', async () => {
    const job = await imp.createSyncJob('window_7d', 7)
    let calls = 0
    const fetchImpl: typeof fetch = async () => {
      calls++
      return new Response('rate', { status: 429, headers: { 'retry-after': '0' } })
    }
    const paused = await imp.runOfficialImport(job.id, {
      fetchImpl,
      accessToken: 'tok',
      userId: 'user1',
    })
    assert.equal(calls, 6)
    assert.equal(paused?.status, 'paused')
    assert.equal(paused?.errors, 1)
    assert.match(paused?.errorMessage ?? '', /reanuda/i)
    const resumed = await imp.createSyncJob('window_7d', 7)
    assert.equal(resumed.id, job.id)
    assert.equal(resumed.status, 'pending')
  })

  it('importFromManualFile rejects an actual oversized file and an unknown explicit job', async () => {
    const file = path.join(tmpRoot, 'huge.json')
    fs.writeFileSync(file, '')
    fs.truncateSync(file, imp.MANUAL_IMPORT_MAX_BYTES + 1)
    await assert.rejects(() => imp.importFromManualFile(file), /demasiado grande/i)

    fs.writeFileSync(file, JSON.stringify({ data: [{ id: '1', text: 't' }] }))
    await assert.rejects(() => imp.importFromManualFile(file, 'no-such-job'), /No job|no encontrado/i)
  })

  it('manual import records invalid rows and keeps legacy fields when the payload omits them', async () => {
    await prisma.bookmark.create({
      data: {
        sourceId: 'legacy-empty',
        sourceType: '',
        title: 'Legacy',
        text: 'keep this text',
        content: 'keep this content',
        authorHandle: 'old-handle',
        authorName: 'Old Name',
        tweetCreatedAt: new Date('2025-01-01T00:00:00.000Z'),
        source: 'bookmark',
        vaultPath: 'legacy/kept.md',
        status: 'procesado',
      },
    })
    const result = await imp.importFromManualPayload(
      JSON.stringify({
        data: [
          { id: 'legacy-empty', text: '' },
          { id: '', text: 'missing id' },
          { id: 'invalid-date', text: 'bad date', created_at: 'not-a-date' },
          { id: 'empty-title', text: '' },
        ],
        includes: {
          users: [{ id: '', username: 'ignored' }],
          media: [{ media_key: '', url: 'https://ignored.example' }],
        },
      }),
    )
    assert.equal(result.status, 'done')
    assert.ok(result.errors >= 2)
    assert.ok(result.updated >= 1)
    const legacy = await prisma.bookmark.findUnique({ where: { sourceId: 'legacy-empty' } })
    assert.equal(legacy?.text, 'keep this text')
    assert.equal(legacy?.authorHandle, 'old-handle')
    assert.equal(legacy?.sourceType, 'twitter')
    assert.equal(legacy?.status, 'procesado')
    assert.equal(
      (await prisma.bookmark.findUnique({ where: { sourceId: 'empty-title' } }))?.title,
      'X empty-title',
    )
  })

  it('parses a top-level array and indexes valid user/media includes', () => {
    const arrayPayload = imp.parseManualImportPayload(JSON.stringify([{ id: 'a', text: 'A' }]))
    assert.equal(arrayPayload.tweets.length, 1)
    assert.equal(arrayPayload.users.size, 0)

    const objectPayload = imp.parseManualImportPayload(
      JSON.stringify({
        data: [{ id: 'b', text: 'B' }],
        includes: {
          users: [{ id: 'u', username: 'alice' }],
          media: [{ media_key: 'm', url: 'https://cdn.example/m.jpg' }],
        },
      }),
    )
    assert.equal(objectPayload.users.get('u')?.username, 'alice')
    assert.equal(objectPayload.media.get('m')?.url, 'https://cdn.example/m.jpg')
  })

  it('deduplicates concurrent attempts to run the same official job', async () => {
    const job = await imp.createSyncJob('window_7d', 7)
    let release!: (response: Response) => void
    const response = new Promise<Response>((resolve) => {
      release = resolve
    })
    const fetchImpl: typeof fetch = async () => response
    const first = imp.runOfficialImport(job.id, {
      fetchImpl,
      accessToken: 'token',
      userId: 'user',
    })
    const second = imp.runOfficialImport(job.id, {
      fetchImpl,
      accessToken: 'token',
      userId: 'user',
    })
    assert.equal(first, second)
    release(Response.json({ data: [], meta: { result_count: 0 } }))
    assert.equal((await first)?.status, 'done')
  })

  it('rejects a missing job and persists official API authorization failures', async () => {
    await assert.rejects(
      () => imp.runOfficialImport('missing', { accessToken: 'token', userId: 'user' }),
      /Job no encontrado/i,
    )

    const job = await imp.createSyncJob('window_7d', 7)
    await assert.rejects(
      () =>
        imp.runOfficialImport(job.id, {
          accessToken: 'token',
          userId: 'user',
          fetchImpl: async () => new Response('forbidden', { status: 403 }),
        }),
      /auth error/i,
    )
    const failed = await imp.getJob(job.id)
    assert.equal(failed?.status, 'error')
    assert.match(failed?.errorMessage ?? '', /403/)
  })

  it('uses a runtime cutoff for null-cutoff jobs and pauses at the page ceiling', async () => {
    const manualJob = await imp.createSyncJob('manual_file', 7)
    const completed = await imp.runOfficialImport(manualJob.id, {
      accessToken: 'token',
      userId: 'user',
      fetchImpl: async () => Response.json({ data: [], meta: { result_count: 0 } }),
    })
    assert.equal(completed?.status, 'done')

    const limited = await imp.createSyncJob('window_7d', 7)
    let calls = 0
    const paused = await imp.runOfficialImport(limited.id, {
      accessToken: 'token',
      userId: 'user',
      fetchImpl: async () => {
        calls++
        return Response.json({
          data: [{ id: 'repeat', text: 'same', created_at: new Date().toISOString() }],
          meta: { next_token: `page-${calls}`, result_count: 1 },
        })
      },
    })
    assert.equal(calls, 50)
    assert.equal(paused?.status, 'paused')
    assert.match(paused?.errorMessage ?? '', /límite de páginas/i)
    assert.equal(paused?.cursor, 'page-50')
  })

  it('does not clobber vault-backed bookmark on reimport', async () => {
    await prisma.bookmark.create({
      data: {
        sourceId: 'tw-vault',
        sourceType: 'twitter',
        title: 'Vault note',
        text: 'edited by user',
        content: 'edited by user',
        source: 'vault',
        vaultPath: 'raw/x/tw-vault.md',
        status: 'procesado',
      },
    })
    const file = path.join(tmpRoot, 'dup.json')
    fs.writeFileSync(
      file,
      JSON.stringify({
        data: [{ id: 'tw-vault', text: 'from api', author_id: 'u1' }],
        includes: { users: [{ id: 'u1', username: 'x' }], media: [] },
      }),
    )
    const r = await imp.importFromManualFile(file)
    assert.ok((r.duplicated ?? 0) >= 1)
    const bm = await prisma.bookmark.findUnique({ where: { sourceId: 'tw-vault' } })
    assert.equal(bm!.text, 'edited by user')
  })

  it('hard-disables cookie routes and cleanup preserves imported bookmarks', async () => {
    const twitterRoute = await import('../../app/api/import/twitter/route')
    const liveRoute = await import('../../app/api/import/live/route')
    assert.equal((await twitterRoute.POST()).status, 410)
    assert.equal((await liveRoute.GET()).status, 410)
    assert.equal((await liveRoute.POST()).status, 410)

    await prisma.bookmark.create({
      data: {
        sourceId: 'legacy-preserved',
        sourceType: 'twitter',
        title: 'Preservado',
        text: 'bookmark existente',
        content: 'bookmark existente',
        source: 'bookmark',
      },
    })
    await prisma.setting.create({ data: { key: 'x_auth_token', value: 'legacy-secret' } })
    await prisma.setting.create({ data: { key: 'x_ct0', value: 'legacy-csrf' } })
    const cleaned = await liveRoute.DELETE()
    assert.equal(cleaned.status, 200)
    assert.equal(await prisma.setting.findUnique({ where: { key: 'x_auth_token' } }), null)
    assert.ok(await prisma.bookmark.findUnique({ where: { sourceId: 'legacy-preserved' } }))
  })

  it('rejects a caller-supplied OAuth redirect outside the exact callback', async () => {
    const { NextRequest } = await import('next/server')
    const route = await import('../../app/api/import/x-oauth/start/route')
    process.env.X_OAUTH_CLIENT_ID = 'client-id'
    try {
      const request = new NextRequest(
        'http://localhost:3456/api/import/x-oauth/start?redirect_uri=https%3A%2F%2Fevil.example%2Fcallback',
      )
      const response = await route.GET(request)
      assert.equal(response.status, 400)
      assert.match(await response.text(), /no permitido/i)
    } finally {
      delete process.env.X_OAUTH_CLIENT_ID
    }
  })
})
