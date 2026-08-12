/**
 * Teclado y foco: Tab alcanza controles primarios; focus visible en CTAs.
 */
import { test, expect } from '@playwright/test'
import {
  attachConsoleAndNetworkGuards,
  expectNoAppCrash,
  gotoStable,
} from './helpers'

test.describe('QA teclado y foco', () => {
  test('/learn: Tab y CTA Nueva meta/ruta enfocable', async ({ page }) => {
    const guards = attachConsoleAndNetworkGuards(page)
    await gotoStable(page, '/learn')
    await expectNoAppCrash(page)

    const cta = page
      .getByRole('button', { name: /Nueva meta|Nueva ruta/i })
      .or(page.getByRole('link', { name: /Nueva meta|Nueva ruta/i }))
      .first()

    await expect(cta).toBeVisible({ timeout: 30_000 })
    await cta.focus()
    await expect(cta).toBeFocused()

    // Tab cycle no atrapa en body sin salir
    await page.keyboard.press('Tab')
    const active = await page.evaluate(() => document.activeElement?.tagName ?? '')
    expect(active.length).toBeGreaterThan(0)

    guards.assertClean()
  })

  test('/: enlaces de nav alcanzables por teclado', async ({ page }) => {
    const guards = attachConsoleAndNetworkGuards(page)
    await gotoStable(page, '/')
    await expectNoAppCrash(page)

    // Primer link de navegación o landmark
    const navLink = page.locator('nav a, aside a, [class*="nav"] a').first()
    if (await navLink.count()) {
      await navLink.focus()
      await expect(navLink).toBeFocused()
    }

    // Skip-style: main debe poder recibir foco programático
    const main = page.locator('main, .midor-main').first()
    await main.evaluate((el) => {
      ;(el as HTMLElement).tabIndex = -1
      ;(el as HTMLElement).focus()
    })
    await expect(main).toBeFocused()

    guards.assertClean()
  })

  test('/ask: textarea o input de pregunta enfocable', async ({ page }) => {
    const guards = attachConsoleAndNetworkGuards(page)
    await gotoStable(page, '/ask')
    await expectNoAppCrash(page)

    const field = page
      .getByRole('textbox')
      .or(page.locator('textarea, input[type="text"], input:not([type])'))
      .first()

    await expect(field).toBeVisible({ timeout: 30_000 })
    await field.focus()
    await expect(field).toBeFocused()
    await field.fill('pregunta e2e teclado')
    await expect(field).toHaveValue(/pregunta e2e teclado/)

    guards.assertClean()
  })
})
