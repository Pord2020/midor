import { test, expect } from '@playwright/test'
import {
  attachConsoleAndNetworkGuards,
  expectNoCriticalAxeViolations,
  gotoStable,
} from './helpers'

test.describe('Novedades 0.1.9', () => {
  test('es visible, honesta y enlaza los flujos nuevos', async ({ page }) => {
    const guards = attachConsoleAndNetworkGuards(page)
    await gotoStable(page, '/novedades')

    await expect(page.getByRole('heading', { level: 1, name: 'Novedades de Midor' })).toBeVisible()
    await expect(page.getByText('Versión 0.1.9')).toBeVisible()
    await expect(page.getByText(/copias verificadas de la base local cada día/i)).toBeVisible()
    await expect(page.getByRole('link', { name: 'Ir a Aprendizaje' })).toHaveAttribute(
      'href',
      '/learn',
    )
    await expect(page.getByRole('link', { name: 'Abrir el Semanario' })).toHaveAttribute(
      'href',
      '/digest',
    )
    await expect(page.getByRole('link', { name: 'Ver opciones de captura' })).toHaveAttribute(
      'href',
      '/import',
    )
    await expect(page.getByText(/requiere una app de desarrollador propia/i)).toBeVisible()
    await expect(page.getByText(/opción avanzada que debes configurar/i)).toBeVisible()
    await expectNoCriticalAxeViolations(page)
    guards.assertClean()
  })

  test('el botón está disponible en navegación de escritorio y móvil', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 720 })
    await gotoStable(page, '/')
    const desktopLink = page.locator('aside').getByRole('link', { name: 'Novedades' })
    await expect(desktopLink).toBeVisible()
    await desktopLink.focus()
    await expect(desktopLink).toBeFocused()

    await page.setViewportSize({ width: 390, height: 844 })
    await page.getByRole('button', { name: 'Abrir menú' }).click()
    const mobileLink = page.locator('aside').getByRole('link', { name: 'Novedades' })
    await expect(mobileLink).toBeVisible()
    await mobileLink.click()
    await expect(page).toHaveURL(/\/novedades$/)
    await expect(page.getByRole('heading', { level: 1, name: 'Novedades de Midor' })).toBeVisible()
  })
})
