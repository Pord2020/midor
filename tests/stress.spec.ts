import { test, expect } from '@playwright/test'

test.describe('Midor read stress smoke', () => {
  test('20 concurrent read requests remain healthy', async ({ request }) => {
    const routes = [
      '/api/stats',
      '/api/pending',
      '/api/bookmarks?limit=3&source=vault',
      '/api/categories',
      '/api/trending?days=7',
    ]
    const started = Date.now()
    const results = await Promise.all(
      Array.from({ length: 20 }, (_, i) => request.get(routes[i % routes.length]!)),
    )
    const durations = Date.now() - started
    expect(results.every((response) => response.status() < 500)).toBe(true)
    expect(results.filter((response) => response.status() >= 400).length).toBe(0)
    // This is a smoke threshold, not a production SLA; it catches deadlocks
    // and accidental sequential I/O without making CI machine-dependent.
    expect(durations).toBeLessThan(30_000)
  })
})
