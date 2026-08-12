import { test, expect } from '@playwright/test'
import { expectNoCriticalAxeViolations, gotoStable } from './helpers'

test.describe.serial('onboarding y ayuda contextual', () => {
  test('@legacy una instalación existente no se bloquea y personaliza la navegación', async ({ page, request }) => {
    // Escribe por la frontera productiva para que Prisma observe el cambio; abrir
    // SQLite en paralelo al servidor puede dejar esta prueba mirando otro snapshot WAL.
    const profile = await request.post('/api/onboarding', {
      data: { action: 'profile', name: 'Ana' },
    })
    expect(profile.ok()).toBe(true)

    await gotoStable(page, '/')
    await expect(page).not.toHaveURL(/\/onboarding/)
    await expect(page.locator('aside').getByText('Hola, Ana')).toBeVisible()

    const help = page.getByRole('button', { name: 'Ayuda sobre Inicio' })
    await help.click()
    await expect(page.getByRole('dialog')).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Inicio' })).toBeVisible()
    await expectNoCriticalAxeViolations(page)
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).toBeHidden()
    await expect(help).toBeFocused()
  })

  test('@clean empty.db obliga a configurar y permite reanudar sin exponer navegación', async ({ page }) => {
    await gotoStable(page, '/')
    await expect(page).toHaveURL(/\/onboarding\?next=%2F$/)
    await expect(page.getByRole('heading', { name: 'Hagamos que Midor sea tuyo' })).toBeVisible()
    await expect(page.locator('aside')).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Guardar mi nombre' })).toBeVisible()
    await expectNoCriticalAxeViolations(page)

    await page.getByLabel('Tu nombre').fill('Ana')
    await page.getByRole('button', { name: 'Guardar mi nombre' }).click()
    await expect(page.getByRole('heading', { name: 'Hola, Ana' })).toBeVisible()
    await page.reload()
    await expect(page.getByRole('heading', { name: 'Hola, Ana' })).toBeVisible()
    await expect(page.getByText('Elige quién hará las tareas de IA')).toBeVisible()
  })
})
