import { test, expect } from '@playwright/test'

const READ_ROUTES = [
  '/api/stats',
  '/api/pending',
  '/api/categories',
  '/api/bookmarks?limit=1&source=vault',
  '/api/graph',
  '/api/trending?days=7',
  '/api/learn/paths?graph=1',
  '/api/metrics',
  '/api/collections',
  '/api/settings',
  '/api/sync/vault',
]

test.describe('Midor read API contract', () => {
  for (const route of READ_ROUTES) {
    test(`${route} responds without a server error`, async ({ request }) => {
      const response = await request.get(route)
      expect(response.status(), route).toBeLessThan(500)
      expect(response.headers()['content-type'] ?? '', route).toContain('application/json')
      const body = await response.json()
      expect(body, route).toBeDefined()
    })
  }
})
