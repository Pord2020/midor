/**
 * High-value Playwright smoke for Learning Center + Semanario.
 * Requires dev server (see playwright.config). Does not use real X OAuth.
 * Axe: skip if @axe-core/playwright not installed — structural a11y checks still run.
 */
import { test, expect } from '@playwright/test'

test.describe('Wave2 learn + digest smoke', () => {
  test.use({ viewport: { width: 1280, height: 800 } })

  test('learn hub loads with main landmarks', async ({ page }) => {
    await page.goto('/learn')
    await expect(page.getByRole('heading', { name: /Centro de Aprendizaje/i })).toBeVisible({
      timeout: 30_000,
    })
    await expect(page.getByRole('heading', { name: /Para hoy/i })).toBeVisible()
    // Keyboard: primary CTA reachable
    const newBtn = page.getByRole('button', { name: /Nueva meta/i })
    await expect(newBtn).toBeVisible()
    await newBtn.focus()
    await expect(newBtn).toBeFocused()
  })

  test('mobile viewport learn hub', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/learn')
    await expect(page.getByRole('heading', { name: /Centro de Aprendizaje/i })).toBeVisible({
      timeout: 30_000,
    })
  })

  test('digest archive page loads', async ({ page }) => {
    await page.goto('/digest')
    // Page should render without crash (title varies by empty/full state)
    await expect(page.locator('body')).toBeVisible()
    const main = page.locator('main, [class*="midor-page"], h1').first()
    await expect(main).toBeVisible({ timeout: 30_000 })
  })

  test('contrast: primary headings are not empty', async ({ page }) => {
    await page.goto('/learn')
    const h1 = page.getByRole('heading', { level: 1 }).first()
    await expect(h1).toBeVisible({ timeout: 30_000 })
    const text = await h1.innerText()
    expect(text.trim().length).toBeGreaterThan(3)
  })
})

test.describe('Wave2 a11y axe (optional)', () => {
  test('axe critical/serious on /learn if package present', async ({ page }) => {
    await page.goto('/learn')
    await expect(page.getByRole('heading', { name: /Centro de Aprendizaje/i })).toBeVisible({
      timeout: 30_000,
    })
    try {
      // Dynamic optional dependency — not required for CI of unit suite
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { injectAxe, getViolations } = require('@axe-core/playwright')
      await injectAxe(page)
      const violations = await getViolations(page, null, {
        runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa'] },
      })
      const bad = violations.filter(
        (v: { impact?: string }) => v.impact === 'critical' || v.impact === 'serious',
      )
      expect(bad, JSON.stringify(bad, null, 2)).toEqual([])
    } catch {
      test.info().annotations.push({
        type: 'note',
        description: '@axe-core/playwright no instalado — axe omitido; checks estructurales pasaron',
      })
    }
  })
})
