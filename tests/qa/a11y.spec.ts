/**
 * Accesibilidad automatizada — Axe obligatorio (cero critical/serious).
 * La ausencia de @axe-core/playwright hace fallar el import (no skip).
 */
import { test, expect } from '@playwright/test'
import {
  QA_SMOKE_PAGES,
  attachConsoleAndNetworkGuards,
  expectNoAppCrash,
  expectNoCriticalAxeViolations,
  gotoStable,
} from './helpers'

test.describe('QA a11y — axe critical/serious', () => {
  for (const p of QA_SMOKE_PAGES) {
    test(`${p.name} (${p.path}) sin violaciones critical/serious`, async ({ page }) => {
      const guards = attachConsoleAndNetworkGuards(page)
      const res = await gotoStable(page, p.path)
      expect(res?.status() ?? 0).toBeLessThan(500)
      await expectNoAppCrash(page)

      // Landmarks básicos
      await expect(page.locator('main, [role="main"], .midor-main').first()).toBeVisible({
        timeout: 30_000,
      })

      await expectNoCriticalAxeViolations(page, {
        // Framer / canvas a veces generan contrast noise en decorativos
        exclude: ['canvas', '[aria-hidden="true"]'],
      })

      guards.assertClean()
    })
  }

  test('html lang es y hay un main', async ({ page }) => {
    await gotoStable(page, '/')
    const lang = await page.locator('html').getAttribute('lang')
    expect(lang?.toLowerCase()).toMatch(/^es/)
    await expect(page.locator('main, .midor-main').first()).toBeVisible()
  })
})
