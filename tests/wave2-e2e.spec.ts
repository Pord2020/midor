/**
 * High-value Playwright smoke for Learning Center + Semanario.
 * Requires ephemeral server (see playwright.config isolation). Does not use real X OAuth.
 * Axe: dependencia obligatoria — ver también tests/qa/a11y.spec.ts
 */
import { test, expect } from '@playwright/test'
import { expectNoCriticalAxeViolations } from './qa/helpers'

test.describe('Wave2 learn + digest smoke', () => {
  test.use({ viewport: { width: 1280, height: 720 } })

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

test.describe('Wave2 a11y axe (required)', () => {
  test('axe critical/serious on /learn', async ({ page }) => {
    await page.goto('/learn')
    await expect(page.getByRole('heading', { name: /Centro de Aprendizaje/i })).toBeVisible({
      timeout: 30_000,
    })
    await expectNoCriticalAxeViolations(page, {
      exclude: ['canvas', '[aria-hidden="true"]'],
    })
  })
})
