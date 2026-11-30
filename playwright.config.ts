import { defineConfig, devices } from '@playwright/test'
import { prepareE2eEnv } from './tests/qa/prepare-e2e-env'

/**
 * E2E Midor — aislamiento estricto:
 * - Servidor efímero (reuseExistingServer: false) para que writes no toquen el dev del usuario
 * - DATABASE_URL / MIDOR_VAULT_PATH / MIDOR_DB_PATH / MIDOR_APP_DATA bajo .tmp/playwright-e2e
 * - Puerto propio (MIDOR_E2E_PORT, default 3457)
 * - Chromium + WebKit
 *
 * Opt-in debug local (NO usar con tests que escriben): MIDOR_E2E_REUSE=1
 * Conservar artefactos: MIDOR_E2E_KEEP=1
 */
const e2e = prepareE2eEnv()
const baseURL = `http://127.0.0.1:${e2e.port}`
const e2eUsername = 'midor-e2e'
const e2ePassword = 'synthetic-e2e-password'

// Write isolation: never reuse by default.
// Opt-in only for local debug of read-only runs: MIDOR_E2E_REUSE=1
// (CI must not set this — ephemeral server + isolated DB is required.)
const reuseExistingServer = process.env.MIDOR_E2E_REUSE === '1'

export default defineConfig({
  testDir: './tests',
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  timeout: 60_000,
  expect: { timeout: 20_000 },
  forbidOnly: !!process.env.CI,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  globalTeardown: './tests/qa/global-teardown.ts',
  use: {
    baseURL,
    // Production-like QA keeps the real request boundary enabled. The browser
    // authenticates with synthetic Basic credentials instead of weakening it.
    httpCredentials: { username: e2eUsername, password: e2ePassword },
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    video: 'off',
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1440, height: 900 },
      },
    },
    {
      name: 'webkit',
      use: {
        ...devices['Desktop Safari'],
        viewport: { width: 1440, height: 900 },
      },
    },
  ],
  webServer: {
    // QA / e2e deterministas: next start (prod) evita HMR/chunk abort del dev.
    // Opt-in dev: MIDOR_E2E_DEV=1 (solo debug local).
    command:
      process.env.MIDOR_E2E_DEV === '1'
        ? `npx next dev -p ${e2e.port} -H 127.0.0.1`
        : `bash -c 'set -euo pipefail; MIDOR_SKIP_MIGRATE=1 npx next build --webpack && MIDOR_SKIP_MIGRATE=1 npx next start -p ${e2e.port} -H 127.0.0.1'`,
    url: baseURL,
    // CRITICAL: false para tests que escriben (collections, feed, settings).
    // reuse solo con MIDOR_E2E_REUSE=1 en máquina local de debug.
    reuseExistingServer,
    timeout: 300_000,
    env: {
      ...process.env,
      PORT: String(e2e.port),
      DATABASE_URL: e2e.databaseUrl,
      MIDOR_VAULT_PATH: e2e.vaultPath,
      MIDOR_DB_PATH: e2e.dbPath,
      MIDOR_APP_DATA: e2e.appData,
      MIDOR_SKIP_MIGRATE: '1',
      NODE_ENV: process.env.MIDOR_E2E_DEV === '1' ? process.env.NODE_ENV : 'production',
      MIDOR_USERNAME: e2eUsername,
      MIDOR_PASSWORD: e2ePassword,
      MIDOR_ALLOWED_ORIGINS: baseURL,
      // No reasignamos HOME del usuario; solo paths de app Midor
    },
  },
})
