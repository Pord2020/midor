/**
 * E2E critical path Midor Studio
 * Requires: dev server + vault indexed (or empty gracefully)
 */
import { test, expect } from '@playwright/test'

test.describe('Midor core pages', () => {
  const pages = [
    { url: '/', expect: /Second Brain|nodos|cerebro|Sincroniza/i },
    { url: '/ask', expect: /Preguntar|Second Brain|quieres saber/i },
    { url: '/feed', expect: /estudiar|Feed/i },
    { url: '/paths', expect: /Rutas|aprendizaje|estudio/i },
    { url: '/paths/universe', expect: /Universo|3D|Mapa/i },
    { url: '/import', expect: /Capturar|Sincronizar|vault/i },
    { url: '/graph', expect: /Grafo|wikilink|Second Brain/i },
    { url: '/trending', expect: /Tendencias|dominios|Radar/i },
    { url: '/digest', expect: /Semanario|edición|periódico/i },
  ]

  for (const p of pages) {
    test(`${p.url} loads without app error`, async ({ page }) => {
      const res = await page.goto(p.url, { waitUntil: 'domcontentloaded' })
      expect(res?.status()).toBeLessThan(500)
      await page.waitForTimeout(500)
      const body = await page.textContent('body')
      expect(body).not.toMatch(/Application error|Unhandled Runtime Error/i)
      expect(body ?? '').toMatch(p.expect)
    })
  }

  test('legacy /mindmap redirects to graph content', async ({ page }) => {
    await page.goto('/mindmap', { waitUntil: 'networkidle' })
    await expect(page).toHaveURL(/\/graph/)
  })

  test('legacy /queue redirects toward feed', async ({ page }) => {
    await page.goto('/queue', { waitUntil: 'networkidle' })
    await expect(page).toHaveURL(/\/feed/)
  })
})

test.describe('Midor API critical path', () => {
  test('GET /api/pending returns shape', async ({ request }) => {
    const res = await request.get('/api/pending')
    expect(res.ok()).toBeTruthy()
    const body = await res.json()
    expect(typeof body.pendingCount).toBe('number')
    expect(Array.isArray(body.pending)).toBe(true)
    expect(typeof body.needsSync).toBe('boolean')
  })

  test('GET /api/stats returns totalNodes', async ({ request }) => {
    const res = await request.get('/api/stats')
    expect(res.ok()).toBeTruthy()
    const body = await res.json()
    expect(typeof body.totalNodes === 'number' || typeof body.totalBookmarks === 'number').toBe(
      true,
    )
  })

  test('GET /api/trending returns domains not old tags-only shape', async ({ request }) => {
    const res = await request.get('/api/trending?days=30')
    expect(res.ok()).toBeTruthy()
    const body = await res.json()
    expect(body.period).toBeDefined()
    expect(Array.isArray(body.topDomains)).toBe(true)
    expect(Array.isArray(body.hotConcepts)).toBe(true)
  })

  test('GET /api/bookmarks vault + node detail', async ({ request }) => {
    const list = await request.get('/api/bookmarks?limit=3&source=vault')
    expect(list.ok()).toBeTruthy()
    const data = await list.json()
    expect(Array.isArray(data.bookmarks)).toBe(true)
    if (data.bookmarks.length === 0) {
      test.skip()
      return
    }
    const id = data.bookmarks[0].id
    const node = await request.get(`/api/nodes/${id}`)
    expect(node.ok()).toBeTruthy()
    const detail = await node.json()
    expect(detail.node.id).toBe(id)
    expect(detail.node.vaultPath || detail.node.title).toBeTruthy()
  })

  test('POST /api/feed/state pass and deepen', async ({ request }) => {
    const list = await request.get('/api/bookmarks?limit=1&source=vault')
    const data = await list.json()
    if (!data.bookmarks?.length) {
      test.skip()
      return
    }
    const id = data.bookmarks[0].id as string

    const deepen = await request.post('/api/feed/state', {
      data: { action: 'deepen', nodeId: id },
    })
    expect(deepen.ok()).toBeTruthy()
    const dBody = await deepen.json()
    expect(dBody.deepen).toContain(id)

    const pass = await request.post('/api/feed/state', {
      data: { action: 'pass', nodeId: id },
    })
    expect(pass.ok()).toBeTruthy()
    const pBody = await pass.json()
    expect(pBody.passed).toContain(id)
  })

  test('GET /api/learn/paths graph shape', async ({ request }) => {
    const res = await request.get('/api/learn/paths?graph=1')
    expect(res.ok()).toBeTruthy()
    const body = await res.json()
    expect(Array.isArray(body.topics)).toBe(true)
    expect(Array.isArray(body.dependencies)).toBe(true)
  })

  test('GET /api/metrics returns counters', async ({ request }) => {
    const res = await request.get('/api/metrics')
    expect(res.ok()).toBeTruthy()
    const body = await res.json()
    expect(body.metrics).toBeDefined()
  })

  test('POST /api/ask returns SSE or error gracefully', async ({ request }) => {
    test.setTimeout(120_000)
    const res = await request.post('/api/ask', {
      data: { question: 'qué tengo de agentes?' },
      headers: { Accept: 'text/event-stream' },
      timeout: 120_000,
    })
    // 200 SSE or 429 rate limit — not 500
    expect([200, 429]).toContain(res.status())
    if (res.status() === 200) {
      const text = await res.text()
      expect(text).toMatch(/data:|sources|delta|done|No encontré|IA configurada|nodos/i)
    }
  })
})

test.describe('Midor UI flow with data', () => {
  test('feed and node page when index has nodes', async ({ page, request }) => {
    const list = await request.get('/api/bookmarks?limit=1&source=vault')
    const data = await list.json()
    if (!data.bookmarks?.length) {
      test.skip()
      return
    }
    const id = data.bookmarks[0].id as string

    await page.goto('/feed')
    await page.waitForLoadState('domcontentloaded')
    const body = await page.textContent('body')
    expect(body).toMatch(/estudiar|Feed|Sincroniza/i)

    await page.goto(`/nodes/${id}`)
    await page.waitForLoadState('domcontentloaded')
    const nodeBody = await page.textContent('body')
    expect(nodeBody).toMatch(/Preguntar|Ruta|Estudiar|Ficha|recurso|nodo/i)
    expect(nodeBody).not.toMatch(/Application error/i)
  })
})
