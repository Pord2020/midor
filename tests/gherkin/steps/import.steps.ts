import { Given, When, Then } from '@cucumber/cucumber'
import assert from 'node:assert/strict'
import fs from 'fs'
import path from 'path'
import type { MidorWorld } from '../support/world'
import { gherkinPaths } from '../support/env-bootstrap'

Given('un job de import X manual pendiente', async function (this: MidorWorld) {
  const { createSyncJob } = await import('../../../lib/x/import')
  const job = await createSyncJob('manual_file', 0)
  this.syncJobId = job.id
  this.importStatus = job.status
})

When('importo el fixture de bookmarks X página 1', async function (this: MidorWorld) {
  const { importFromManualFile } = await import('../../../lib/x/import')
  const file = path.join(gherkinPaths.xFixtures, 'bookmarks-page1.json')
  assert.ok(fs.existsSync(file), file)
  const job = await importFromManualFile(file, this.syncJobId)
  this.importStatus = job.status
  this.importCreated = job.created
  this.importDuplicated = job.duplicated
  this.syncJobId = job.id
  this.lastResult = job
})

When('reimporto el mismo fixture de bookmarks X página 1', async function (this: MidorWorld) {
  const { importFromManualFile, createSyncJob } = await import('../../../lib/x/import')
  const file = path.join(gherkinPaths.xFixtures, 'bookmarks-page1.json')
  const job2 = await createSyncJob('manual_file', 0)
  const job = await importFromManualFile(file, job2.id)
  this.importStatus = job.status
  this.importCreated = job.created
  this.importDuplicated = job.duplicated
  this.lastResult = job
})

Then('el job de import termina en estado {string}', function (this: MidorWorld, status: string) {
  assert.equal(this.importStatus, status)
})

Then('se crean al menos {int} bookmarks en el primer import', function (this: MidorWorld, n: number) {
  assert.ok((this.importCreated ?? 0) >= n, `created=${this.importCreated}`)
})

Then('el reimport es idempotente con duplicados y sin nuevas creaciones netas', function (this: MidorWorld) {
  assert.ok((this.importDuplicated ?? 0) >= 1, `duplicated=${this.importDuplicated}`)
  assert.equal(this.importCreated ?? 0, 0, 'reimport no debe crear de nuevo')
})

When('importo vía API oficial con fetch sintético multipágina', async function (this: MidorWorld) {
  const { createSyncJob, runOfficialImport, getJob } = await import('../../../lib/x/import')
  const page1 = JSON.parse(
    fs.readFileSync(path.join(gherkinPaths.xFixtures, 'bookmarks-page1.json'), 'utf8'),
  )
  const page2 = JSON.parse(
    fs.readFileSync(path.join(gherkinPaths.xFixtures, 'bookmarks-page2.json'), 'utf8'),
  )
  // The feature is about a rolling seven-day window. Keep static fixture
  // content, but place its posts inside that window so the scenario does not
  // expire as wall-clock time advances.
  for (const [page, daysAgo] of [[page1, 1], [page2, 2]] as const) {
    for (const tweet of page.data ?? []) {
      tweet.created_at = new Date(Date.now() - daysAgo * 86_400_000).toISOString()
    }
  }
  let calls = 0
  const fetchImpl = async (url: string | URL) => {
    calls++
    const u = String(url)
    const isPage2 = u.includes('pagination_token=page2')
    const body = isPage2 ? page2 : page1
    return new Response(JSON.stringify(body), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    })
  }
  const job = await createSyncJob('window_7d', 7)
  this.syncJobId = job.id
  const done = await runOfficialImport(job.id, {
    fetchImpl: fetchImpl as typeof fetch,
    accessToken: 'synth_token',
    userId: 'u-synth-1',
    baseUrl: 'https://api.x.synth.test',
  })
  this.importStatus = done?.status
  this.lastResult = { done, calls }
  const again = await getJob(job.id)
  this.importCreated = again?.created
})

Then('el import oficial multipágina termina done con hallazgos', function (this: MidorWorld) {
  const r = this.lastResult as { done: { status: string; found: number }; calls: number }
  assert.equal(r.done.status, 'done')
  assert.ok(r.done.found >= 2)
  assert.ok(r.calls >= 2, 'debe paginar al menos 2 páginas')
})

When('inicio import oficial y solicito cancelación al primer page', async function (this: MidorWorld) {
  const { createSyncJob, runOfficialImport, requestCancel, getJob } = await import(
    '../../../lib/x/import'
  )
  const page1 = JSON.parse(
    fs.readFileSync(path.join(gherkinPaths.xFixtures, 'bookmarks-page1.json'), 'utf8'),
  )
  let pages = 0
  const job = await createSyncJob('backfill_60d', 60)
  this.syncJobId = job.id
  const fetchImpl = async () => {
    pages++
    if (pages === 1) {
      await requestCancel(job.id)
    }
    return new Response(JSON.stringify(page1), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    })
  }
  const result = await runOfficialImport(job.id, {
    fetchImpl: fetchImpl as typeof fetch,
    accessToken: 'synth_token',
    userId: 'u-synth-1',
    baseUrl: 'https://api.x.synth.test',
  })
  const final = await getJob(job.id)
  this.importStatus = final?.status ?? result?.status
  this.lastResult = { result, final, pages }
})

Then('el job queda cancelado o done según política de cancelación', function (this: MidorWorld) {
  assert.ok(
    this.importStatus === 'cancelled' || this.importStatus === 'done',
    `status=${this.importStatus}`,
  )
})

When('reanudo un job con cursor sintético ya avanzado', async function (this: MidorWorld) {
  const { createSyncJob, runOfficialImport, getJob } = await import('../../../lib/x/import')
  const { PrismaClient } = await import('../../../app/generated/prisma/client')
  const { PrismaBetterSqlite3 } = await import('@prisma/adapter-better-sqlite3')
  const adapter = new PrismaBetterSqlite3({ url: `file:${gherkinPaths.dbPath}` })
  const prisma = new PrismaClient({ adapter })

  const page2 = JSON.parse(
    fs.readFileSync(path.join(gherkinPaths.xFixtures, 'bookmarks-page2.json'), 'utf8'),
  )
  const job = await createSyncJob('window_7d', 7)
  await prisma.xSyncJob.update({
    where: { id: job.id },
    data: { cursor: 'page2', status: 'pending', found: 2, created: 2 },
  })
  await prisma.$disconnect()

  const fetchImpl = async (url: string | URL) => {
    const u = String(url)
    assert.ok(u.includes('pagination_token=page2') || !u.includes('pagination_token'), u)
    return new Response(JSON.stringify(page2), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    })
  }
  await runOfficialImport(job.id, {
    fetchImpl: fetchImpl as typeof fetch,
    accessToken: 'synth_token',
    userId: 'u-synth-1',
    baseUrl: 'https://api.x.synth.test',
  })
  const final = await getJob(job.id)
  this.importStatus = final?.status
  this.syncJobId = job.id
  this.lastResult = final
})

Then('el job reanudado termina en done', function (this: MidorWorld) {
  assert.equal(this.importStatus, 'done')
})
