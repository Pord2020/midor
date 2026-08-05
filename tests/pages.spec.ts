import { test, expect } from '@playwright/test'

const PAGES = [
  { url: '/', contains: /Second Brain|nodos|cerebro/i },
  { url: '/collections', contains: /Colecciones|colecciones/i },
  { url: '/trending', contains: /Tendencias|Radar|dominios/i },
  { url: '/ask', contains: /Preguntar|Second Brain/i },
  { url: '/feed', contains: /Feed|estudiar/i },
  { url: '/paths', contains: /Rutas|aprendizaje/i },
  { url: '/graph', contains: /Grafo|wikilink/i },
  { url: '/import', contains: /Capturar|vault/i },
  { url: '/digest', contains: /Semanario|edición/i },
]

for (const page of PAGES) {
  test(`${page.url} loads without error`, async ({ page: p }) => {
    const response = await p.goto(page.url)
    await p.waitForLoadState('networkidle')
    // No error page shown
    const body = await p.textContent('body')
    expect(response?.status()).toBeLessThan(500)
    expect(body).not.toContain('Application error')
    expect(body).not.toMatch(/Unhandled Runtime Error|Internal Server Error/i)
    if (page.contains) {
      expect(body ?? '').toMatch(page.contains)
    }
  })
}
