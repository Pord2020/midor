/**
 * Matriz de viewports: desktop 1440×900 / 1280×720, tablet 768×1024, móvil 390×844 / 360×800.
 */
import { test, expect } from '@playwright/test'
import {
  QA_VIEWPORTS,
  attachConsoleAndNetworkGuards,
  expectNoAppCrash,
  gotoStable,
} from './helpers'

const PAGES = ['/', '/learn', '/feed'] as const

test.describe('QA viewports', () => {
  for (const [name, size] of Object.entries(QA_VIEWPORTS)) {
    for (const path of PAGES) {
      test(`${name} ${size.width}×${size.height} → ${path}`, async ({ page }) => {
        const guards = attachConsoleAndNetworkGuards(page)
        await page.setViewportSize(size)
        const res = await gotoStable(page, path)
        expect(res?.status() ?? 0).toBeLessThan(500)
        await expectNoAppCrash(page)
        await expect(page.locator('body')).toBeVisible()
        // Contenido no colapsa a cero
        const box = await page.locator('main, .midor-main, body').first().boundingBox()
        expect(box?.width ?? 0).toBeGreaterThan(200)
        expect(box?.height ?? 0).toBeGreaterThan(100)
        guards.assertClean()
      })
    }
  }
})
