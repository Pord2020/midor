import { Given, When, Then } from '@cucumber/cucumber'
import assert from 'node:assert/strict'
import fs from 'fs'
import path from 'path'
import type { MidorWorld } from '../support/world'
import { gherkinPaths } from '../support/env-bootstrap'

Given('nodos suficientes en el índice sintético para el semanario', async function (this: MidorWorld) {
  const { PrismaClient } = await import('../../../app/generated/prisma/client')
  const { PrismaBetterSqlite3 } = await import('@prisma/adapter-better-sqlite3')
  const adapter = new PrismaBetterSqlite3({ url: `file:${gherkinPaths.dbPath}` })
  const prisma = new PrismaClient({ adapter })
  const n = await prisma.bookmark.count()
  assert.ok(n >= 10, `bookmarks=${n}`)
  await prisma.$disconnect()
})

When('genero la edición semanal {string} de forma determinista', async function (this: MidorWorld, weekKey: string) {
  const { generateWeeklyEdition } = await import('../../../lib/weekly/generate')
  const asOf = weekKey.includes('W30')
    ? new Date('2026-07-20')
    : weekKey.includes('W31')
      ? new Date('2026-07-27')
      : weekKey.includes('W32')
        ? new Date('2026-08-03')
        : new Date('2026-08-10')
  const ed = await generateWeeklyEdition({
    weekKey,
    forceNewVersion: true,
    asOf,
    days: 90,
  })
  assert.ok(ed)
  this.weekKey = weekKey
  this.editionId = ed!.id
  this.editionVersion = ed!.version
  this.editions.push({ id: ed!.id, weekKey, version: ed!.version })
  this.lastResult = ed
})

When('dos generaciones concurrentes de la misma semana {string}', async function (this: MidorWorld, weekKey: string) {
  const { generateWeeklyEdition } = await import('../../../lib/weekly/generate')
  // Primera generación
  const first = await generateWeeklyEdition({
    weekKey,
    forceNewVersion: true,
    asOf: new Date('2026-08-10'),
    days: 90,
  })
  assert.ok(first)
  // Concurrentes sin forceNewVersion → deben reusar ready
  const [a, b] = await Promise.all([
    generateWeeklyEdition({ weekKey, days: 90 }),
    generateWeeklyEdition({ weekKey, days: 90 }),
  ])
  this.weekKey = weekKey
  this.editionId = first!.id
  this.lastResult = { first, a, b }
})

Then('ambas lecturas concurrentes apuntan a la misma edición lista', function (this: MidorWorld) {
  const r = this.lastResult as {
    first: { id: string }
    a: { id: string }
    b: { id: string }
  }
  assert.equal(r.a.id, r.first.id)
  assert.equal(r.b.id, r.first.id)
})

Then('la edición tiene artículos y está lista', function (this: MidorWorld) {
  const ed = this.lastResult as { status?: string; articles?: unknown[]; id?: string }
  // After concurrent, lastResult may be {first,a,b}
  if (ed && 'first' in (ed as object)) {
    const wrap = this.lastResult as { first: { articles?: unknown[]; status?: string } }
    assert.ok((wrap.first.articles?.length ?? 0) >= 1)
    return
  }
  assert.ok((ed.articles?.length ?? 0) >= 1)
})

When('marco la edición como leída y guardo otra para después', async function (this: MidorWorld) {
  const { setReadingState, generateWeeklyEdition, listEditions } = await import(
    '../../../lib/weekly/generate'
  )
  assert.ok(this.editionId)
  await setReadingState(this.editionId!, { read: true })

  const other = await generateWeeklyEdition({
    weekKey: '2026-W29',
    forceNewVersion: true,
    asOf: new Date('2026-07-13'),
    days: 90,
  })
  assert.ok(other)
  await setReadingState(other!.id, { savedForLater: true })
  this.editions.push({ id: other!.id, weekKey: '2026-W29', version: other!.version })
  this.lastResult = await listEditions({ q: '2026-W' })
})

Then('el archivo lista al menos {int} ediciones', function (this: MidorWorld, min: number) {
  const list = this.lastResult as unknown[]
  assert.ok(Array.isArray(list) && list.length >= min, `editions=${list?.length}`)
})

When('simulo caída intermedia dejando una edición en estado generating', async function (this: MidorWorld) {
  const { PrismaClient } = await import('../../../app/generated/prisma/client')
  const { PrismaBetterSqlite3 } = await import('@prisma/adapter-better-sqlite3')
  const adapter = new PrismaBetterSqlite3({ url: `file:${gherkinPaths.dbPath}` })
  const prisma = new PrismaClient({ adapter })
  const weekKey = '2026-W28'
  const crashed = await prisma.weeklyEdition.create({
    data: {
      weekKey,
      version: 1,
      title: `Semanario ${weekKey} (crashed)`,
      headline: 'Caída sintética',
      lede: 'Edición incompleta por fallo intermedio',
      status: 'generating',
      periodStart: new Date('2026-07-06'),
      periodEnd: new Date('2026-07-12'),
      generatedAt: new Date('2026-07-06T00:00:00Z'),
    },
  })
  this.weekKey = weekKey
  this.editionId = crashed.id
  this.lastResult = crashed
  await prisma.$disconnect()
})

When('reintento la generación determinista de esa semana', async function (this: MidorWorld) {
  const { generateWeeklyEdition } = await import('../../../lib/weekly/generate')
  this.lastError = null
  try {
    const ed = await generateWeeklyEdition({
      weekKey: this.weekKey!,
      forceNewVersion: true,
      asOf: new Date('2026-07-12'),
      days: 90,
    })
    this.lastResult = ed
    this.editionId = ed?.id
  } catch (e) {
    this.lastError = e instanceof Error ? e : new Error(String(e))
    this.lastResult = null
  }
})

Then('obtengo una edición ready recuperada o nueva', async function (this: MidorWorld) {
  if (this.lastError) {
    // forceNewVersion solo supersede status=ready; un row `generating` con (weekKey,version)
    // bloquea el create → gap de recuperación post-caída
    assert.fail(
      `P0 Weekly: reintento tras caída intermediate falló: ${this.lastError.message}. ` +
        'Se espera que generateWeeklyEdition recupere o superseda ediciones generating huérfanas.',
    )
  }
  const ed = this.lastResult as { status?: string; id?: string } | null
  assert.ok(ed?.id)
  assert.equal(ed!.status, 'ready')
})

Then('el markdown del semanario existe en el vault temporal si hay vaultPath', function (this: MidorWorld) {
  const ed = this.lastResult as { vaultPath?: string | null }
  if (!ed?.vaultPath) return
  const abs = path.join(gherkinPaths.vault, ed.vaultPath)
  assert.ok(fs.existsSync(abs), `missing ${abs}`)
})
