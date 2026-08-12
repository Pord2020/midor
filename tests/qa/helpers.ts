/**
 * Helpers compartidos de la suite QA Midor.
 * @axe-core/playwright es dependencia obligatoria: import estático (fallo de suite si falta).
 */
import { expect, type ConsoleMessage, type Page, type Request, type Response } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'

/** Viewports exigidos en el plan QA v0.1.8 */
export const QA_VIEWPORTS = {
  desktopWide: { width: 1440, height: 900 },
  desktop: { width: 1280, height: 720 },
  tablet: { width: 768, height: 1024 },
  mobile: { width: 390, height: 844 },
  mobileNarrow: { width: 360, height: 800 },
} as const

export type QaViewportName = keyof typeof QA_VIEWPORTS

/** Páginas smoke para a11y / viewports / teclado */
export const QA_SMOKE_PAGES = [
  { path: '/', name: 'home' },
  { path: '/learn', name: 'learn' },
  { path: '/feed', name: 'feed' },
  { path: '/ask', name: 'ask' },
  { path: '/digest', name: 'digest' },
  { path: '/novedades', name: 'novedades' },
  { path: '/settings', name: 'settings' },
] as const

/**
 * Allowlist de mensajes de consola / requests que no deben fallar la suite.
 * Justificación: ruido de Next dev / HMR / fuentes opcionales; no indican regresión de producto.
 */
const CONSOLE_ALLOW = [
  /Download the React DevTools/i,
  /\[HMR\]/i,
  /\[Fast Refresh\]/i,
  /Failed to load resource: the server responded with a status of 404.*favicon/i,
  /Third-party cookie will be blocked/i,
  /was preloaded using link preload but not used/i,
]

const REQUEST_FAIL_ALLOW = [
  /favicon\.ico/i,
  /hot-update/i,
  /__nextjs/i,
]

export function isAllowedConsoleMessage(msg: ConsoleMessage): boolean {
  if (msg.type() !== 'error') return true
  const text = msg.text()
  return CONSOLE_ALLOW.some((re) => re.test(text))
}

/**
 * Next may cancel speculative React Server Component prefetches when links are
 * superseded. This is expected only for GET requests carrying the `_rsc`
 * query parameter and Chromium's exact cancellation error.
 */
export function isExpectedRscAbort(method: string, url: string, errorText: string): boolean {
  if (method !== 'GET' || errorText !== 'net::ERR_ABORTED') return false
  try {
    return new URL(url, 'http://127.0.0.1').searchParams.has('_rsc')
  } catch {
    return false
  }
}

export function isAllowedFailedRequest(req: Request): boolean {
  const url = req.url()
  if (REQUEST_FAIL_ALLOW.some((re) => re.test(url))) return true
  return isExpectedRscAbort(req.method(), url, req.failure()?.errorText ?? '')
}

/**
 * Adjunta listeners: consola error y request failed → acumulan y se asertan al final.
 */
export function attachConsoleAndNetworkGuards(page: Page): {
  assertClean: () => void
  consoleErrors: string[]
  failedRequests: string[]
} {
  const consoleErrors: string[] = []
  const failedRequests: string[] = []

  page.on('console', (msg) => {
    if (!isAllowedConsoleMessage(msg)) {
      consoleErrors.push(`[${msg.type()}] ${msg.text()}`)
    }
  })

  page.on('pageerror', (err) => {
    consoleErrors.push(`[pageerror] ${err.message}`)
  })

  page.on('requestfailed', (req) => {
    if (!isAllowedFailedRequest(req)) {
      const failure = req.failure()?.errorText ?? 'failed'
      failedRequests.push(`${req.method()} ${req.url()} → ${failure}`)
    }
  })

  return {
    consoleErrors,
    failedRequests,
    assertClean: () => {
      expect(consoleErrors, `Errores de consola:\n${consoleErrors.join('\n')}`).toEqual([])
      expect(failedRequests, `Requests fallidos:\n${failedRequests.join('\n')}`).toEqual([])
    },
  }
}

/** Axe: cero critical/serious. Falta del paquete = fallo de import (no skip). */
export async function expectNoCriticalAxeViolations(
  page: Page,
  opts?: { include?: string[]; exclude?: string[] },
): Promise<void> {
  let builder = new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
  if (opts?.include?.length) {
    for (const sel of opts.include) builder = builder.include(sel)
  }
  if (opts?.exclude?.length) {
    for (const sel of opts.exclude) builder = builder.exclude(sel)
  }

  const results = await builder.analyze()
  const bad = results.violations.filter(
    (v) => v.impact === 'critical' || v.impact === 'serious',
  )

  if (bad.length > 0) {
    const summary = bad.map((v) => ({
      id: v.id,
      impact: v.impact,
      help: v.help,
      nodes: v.nodes.slice(0, 5).map((n) => n.target),
    }))
    expect(bad, `Axe critical/serious:\n${JSON.stringify(summary, null, 2)}`).toEqual([])
  }
}

export async function gotoStable(page: Page, url: string): Promise<Response | null> {
  let lastError: unknown

  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 25_000 })
      await page.waitForLoadState('domcontentloaded')
      await page.locator('body').waitFor({ state: 'visible', timeout: 5_000 })
      return res
    } catch (error) {
      lastError = error
      const message = error instanceof Error ? error.message : String(error)
      const transient = /net::ERR_ABORTED|navigation.+interrupted|Timeout.+exceeded/i.test(message)
      if (attempt > 0 || !transient || page.isClosed()) throw error
      await page.waitForTimeout(200)
    }
  }

  throw lastError
}

export async function expectNoAppCrash(page: Page): Promise<void> {
  const body = (await page.textContent('body')) ?? ''
  expect(body).not.toMatch(/Application error|Unhandled Runtime Error|Internal Server Error/i)
}

/** Emula prefers-reduced-motion: reduce */
export async function enableReducedMotion(page: Page): Promise<void> {
  await page.emulateMedia({ reducedMotion: 'reduce' })
}

/**
 * Zoom CSS aproximado (200% / 400%). Chromium soporta style.zoom;
 * en WebKit se usa transform scale como fallback de layout stress.
 */
export async function setCssZoom(page: Page, factor: number): Promise<void> {
  await page.evaluate((z) => {
    const root = document.documentElement as HTMLElement & { style: CSSStyleDeclaration & { zoom?: string } }
    try {
      root.style.zoom = String(z)
    } catch {
      /* ignore */
    }
    if (!('zoom' in root.style) || getComputedStyle(root).zoom === 'normal') {
      root.style.transformOrigin = '0 0'
      root.style.transform = `scale(${z})`
      root.style.width = `${100 / z}%`
    }
  }, factor)
}
