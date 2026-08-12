/**
 * Consola y requests fallidos = fallo salvo allowlist justificada en helpers.ts.
 */
import { test, expect } from '@playwright/test'
import {
  QA_SMOKE_PAGES,
  attachConsoleAndNetworkGuards,
  expectNoAppCrash,
  gotoStable,
} from './helpers'

test.describe('QA console / network guard', () => {
  for (const p of QA_SMOKE_PAGES) {
    test(`sin errores de consola en ${p.path}`, async ({ page }) => {
      const guards = attachConsoleAndNetworkGuards(page)
      const res = await gotoStable(page, p.path)
      expect(res?.status() ?? 0).toBeLessThan(500)
      await expectNoAppCrash(page)
      // Pequeña estabilización de hidratación
      await page.waitForTimeout(400)
      guards.assertClean()
    })
  }
})
