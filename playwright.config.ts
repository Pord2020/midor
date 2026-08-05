import { defineConfig, devices } from '@playwright/test'

// E2E uses direct Next (no TLS proxy) so CI/local tests stay simple.
// Day-to-day UI: npm run dev → https://midor.localhost
export default defineConfig({
  testDir: './tests',
  fullyParallel: false,
  retries: 1,
  use: {
    baseURL: 'http://localhost:3000',
    trace: 'on-first-retry',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: 'npm run dev:direct',
    url: 'http://localhost:3000',
    reuseExistingServer: true,
    timeout: 30000,
  },
})
