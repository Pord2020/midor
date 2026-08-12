/**
 * Estados loading / empty / error / partial / offline donde es viable sin mocks pesados.
 */
import { test, expect } from '@playwright/test'
import {
  attachConsoleAndNetworkGuards,
  expectNoAppCrash,
  gotoStable,
} from './helpers'

test.describe('QA estados de UI', () => {
  test('colecciones: lista o empty state visible', async ({ page }) => {
    const guards = attachConsoleAndNetworkGuards(page)
    await gotoStable(page, '/collections')
    await expect(page.getByRole('heading', { level: 1, name: 'Colecciones de proyectos' })).toBeVisible()
    await expectNoAppCrash(page)
    const body = ((await page.textContent('body')) ?? '').toLowerCase()
    // Empty o con datos — no error de app
    expect(body).toMatch(/colecci|vac|crear|nueva|empty|sin /i)
    guards.assertClean()
  })

  test('API 404 de nodo inexistente no tumba la página de detalle', async ({ page }) => {
    const guards = attachConsoleAndNetworkGuards(page)
    const res = await gotoStable(page, '/nodes/e2e-does-not-exist-xyz')
    // Next puede 200 con UI de error o 404 — ambos OK si no es 500
    expect(res?.status() ?? 0).toBeLessThan(500)
    await expectNoAppCrash(page)
    guards.assertClean()
  })

  test('offline: documenta estado degradado en navegación previa', async ({ page, context }) => {
    // Carga online primero (assets), luego offline al re-navegar
    await gotoStable(page, '/learn')
    await expectNoAppCrash(page)

    await context.setOffline(true)
    try {
      // Intento de fetch API desde la página
      const apiResult = await page.evaluate(async () => {
        try {
          const r = await fetch('/api/stats')
          return { ok: r.ok, status: r.status, offline: false }
        } catch (e) {
          return { ok: false, status: 0, offline: true, err: String(e) }
        }
      })
      expect(apiResult.ok).toBe(false)
      // UI shell sigue presente (SW o HTML cacheado o error de red contenido)
      await expect(page.locator('body')).toBeVisible()
    } finally {
      await context.setOffline(false)
    }
  })

  test('legacy endpoints retired (partial/error contract)', async ({ request }) => {
    const queue = await request.get('/api/queue')
    expect(queue.status()).toBe(410)
    const body = await queue.json()
    expect(body.error).toBe('gone')
    expect(body.replacement).toBeTruthy()
  })

  test('GET /api/stats shape (loading path backend)', async ({ request }) => {
    const res = await request.get('/api/stats')
    expect(res.ok()).toBeTruthy()
    const body = await res.json()
    expect(
      typeof body.totalNodes === 'number' || typeof body.totalBookmarks === 'number',
    ).toBe(true)
  })
})
