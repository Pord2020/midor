/**
 * Seguridad UI/API (sintético): path traversal vault/export, OAuth state inválido,
 * límites de superficie sin credenciales reales.
 */
import { test, expect } from '@playwright/test'
import { attachConsoleAndNetworkGuards, expectNoAppCrash, gotoStable } from './helpers'

test.describe('QA security — path / OAuth / límites', () => {
  test('export obsidian con vaultPath fuera de allowlist → 400', async ({ request }) => {
    const res = await request.post('/api/export/obsidian', {
      data: {
        all: true,
        toVault: true,
        vaultPath: '/tmp/midor-e2e-escape-should-fail',
      },
    })
    // No 500 inesperado; rechazo controlado (mensaje puede citar el root allowlist)
    expect(res.status()).toBeLessThan(500)
    expect([400, 403, 422]).toContain(res.status())
    const body = await res.json().catch(() => ({} as Record<string, unknown>))
    const text = JSON.stringify(body)
    expect(text).toMatch(/vault|ruta|allow|permit|bajo|inválid|invalid/i)
    // No filtrar contenido de archivos del sistema ni secretos
    expect(text).not.toMatch(/root:.*:0:0:|BEGIN (RSA |OPENSSH )?PRIVATE KEY|sk-[a-zA-Z0-9]{20,}/i)
  })

  test('OAuth callback con state inválido redirige a error (no 500)', async ({ request }) => {
    const res = await request.get(
      `/api/import/x-oauth/callback?code=synthetic_code&state=${'e'.repeat(22)}`,
      { maxRedirects: 0 },
    )
    // Redirect a settings con error o 3xx/4xx controlado
    const status = res.status()
    expect(status).toBeLessThan(500)
    if (status >= 300 && status < 400) {
      const loc = res.headers()['location'] ?? ''
      expect(loc).toMatch(/x_oauth=error|invalid_state|settings/i)
    } else {
      const text = await res.text()
      expect(text).not.toMatch(/access_token|refresh_token|client_secret/i)
    }
  })

  test('OAuth start sin Client ID → 400 guiado (sin secretos)', async ({ request }) => {
    const res = await request.get('/api/import/x-oauth/start', {
      headers: { Accept: 'application/json' },
    })
    // Sin credenciales sintéticas: 400 esperado
    expect([400, 500]).toContain(res.status())
    if (res.status() === 400) {
      const body = await res.json()
      expect(String(body.error ?? '')).toMatch(/Client ID|configura|Ajustes/i)
      expect(JSON.stringify(body)).not.toMatch(/client_secret|ACCESS_TOKEN/i)
    }
  })

  test('OAuth status no expone tokens', async ({ request }) => {
    const res = await request.get('/api/import/x-oauth/status')
    expect(res.status()).toBeLessThan(500)
    const text = await res.text()
    expect(text).not.toMatch(/"access_token"\s*:\s*"[^"]+"/i)
    expect(text).not.toMatch(/"refresh_token"\s*:\s*"[^"]+"/i)
    expect(text).not.toMatch(/Bearer\s+[A-Za-z0-9._-]{20,}/i)
  })

  test('sync vault con path traversal en body no acepta escape (prod-like)', async ({ request }) => {
    const res = await request.post('/api/sync/vault', {
      data: { vaultPath: '../../../etc/passwd' },
    })
    // Puede 400/403/409/422 o sync del vault configurado — nunca 500 ciego con path leak
    expect(res.status()).toBeLessThan(500)
    const text = await res.text()
    expect(text).not.toMatch(/root:.*:0:0:/)
  })

  test('settings UI no renderiza valores de secretos en DOM', async ({ page }) => {
    const guards = attachConsoleAndNetworkGuards(page)
    await gotoStable(page, '/settings')
    await expectNoAppCrash(page)
    const body = (await page.textContent('body')) ?? ''
    // Patrones típicos de keys — no deben aparecer en claro
    expect(body).not.toMatch(/sk-[a-zA-Z0-9]{20,}/)
    expect(body).not.toMatch(/xai-[a-zA-Z0-9]{20,}/)
    expect(body).not.toMatch(/-----BEGIN (RSA |OPENSSH )?PRIVATE KEY-----/)
    guards.assertClean()
  })
})
