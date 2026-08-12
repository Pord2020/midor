/**
 * prefers-reduced-motion y zoom 200% / 400% (estrés de layout).
 */
import { test, expect } from '@playwright/test'
import {
  attachConsoleAndNetworkGuards,
  enableReducedMotion,
  expectNoAppCrash,
  gotoStable,
  setCssZoom,
} from './helpers'

test.describe('QA motion y zoom', () => {
  test('reduced-motion en /paths y /paths/universe no rompe UI', async ({ page }) => {
    const guards = attachConsoleAndNetworkGuards(page)
    await enableReducedMotion(page)

    await gotoStable(page, '/paths')
    await expectNoAppCrash(page)
    await expect(page.locator('body')).toBeVisible()
    // Finish the first page's own API reads before intentionally navigating away.
    // Otherwise Chromium correctly aborts them as part of document teardown.
    await page.waitForLoadState('networkidle')

    await gotoStable(page, '/paths/universe')
    await expectNoAppCrash(page)
    const body = (await page.textContent('body')) ?? ''
    expect(body.length).toBeGreaterThan(20)

    guards.assertClean()
  })

  test('zoom 200% en /learn sigue usable', async ({ page }) => {
    const guards = attachConsoleAndNetworkGuards(page)
    await page.setViewportSize({ width: 1280, height: 720 })
    await gotoStable(page, '/learn')
    await setCssZoom(page, 2)
    await expectNoAppCrash(page)
    await expect(page.locator('main, .midor-main, body').first()).toBeVisible()
    // Heading o CTA sigue en el DOM
    const heading = page.getByRole('heading').first()
    await expect(heading).toBeVisible({ timeout: 30_000 })
    guards.assertClean()
  })

  test('zoom 400% en home no lanza error de app', async ({ page }) => {
    const guards = attachConsoleAndNetworkGuards(page)
    await page.setViewportSize({ width: 1440, height: 900 })
    await gotoStable(page, '/')
    await setCssZoom(page, 4)
    await expectNoAppCrash(page)
    await expect(page.locator('body')).toBeVisible()
    guards.assertClean()
  })
})
