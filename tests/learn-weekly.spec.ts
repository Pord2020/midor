import { test, expect } from '@playwright/test'

/**
 * Smoke UI: Learning center and Digest archive render without critical failure.
 * Full synthetic data path is covered by scripts/synth/learning-flow.test.ts
 */
test.describe('Learn + Weekly UI smoke', () => {
  test(' /learn hub loads and is keyboard reachable', async ({ page }) => {
    await page.goto('/learn')
    await expect(page.getByRole('heading', { name: /Centro de Aprendizaje/i })).toBeVisible({
      timeout: 30_000,
    })
    await expect(page.getByRole('heading', { name: /Para hoy/i })).toBeVisible()
    // Primary CTA
    await page.getByRole('button', { name: /Nueva ruta/i }).focus()
    await expect(page.getByRole('button', { name: /Nueva ruta/i })).toBeFocused()
  })

  test('/digest shows Semanario shell', async ({ page }) => {
    await page.goto('/digest')
    await expect(page.getByRole('heading', { name: /El Semanario/i })).toBeVisible({
      timeout: 30_000,
    })
    await expect(page.getByRole('button', { name: /Archivo/i })).toBeVisible()
  })

  test('mobile viewport learn', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/learn')
    await expect(page.getByRole('heading', { name: /Centro de Aprendizaje/i })).toBeVisible({
      timeout: 30_000,
    })
  })
})
