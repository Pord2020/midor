/**
 * Stryker mutation testing — Midor v0.1.8
 *
 * Runner: command + tsx/node:test (sin jest/vitest).
 * Targets por defecto: módulos puros / seguridad acotada.
 *
 * Override de mutate:
 *   STRYKER_MUTATE='lib/mcp/server.ts' npm run test:mutation
 *
 * Score gates (thresholds.break): 80% mínimo en targets.
 * Políticas de seguridad/path: objetivo 85%+ y cero sobrevivientes
 * en path traversal / idempotencia cuando el target lo permite.
 *
 * Exclusiones de mutación justificadas (no bajar umbral en silencio):
 * - No mutamos app/, components/, scripts de build, generated prisma.
 * - ignoreStatic: evita ruido de constantes exportadas no usadas en tests.
 * - typescript-checker OFF por defecto: path aliases @/* + prisma en imports
 *   rompen el checker; se documenta en docs/audits/v0.1.8-agent-mutation.md.
 */

/** @type {import('@stryker-mutator/api/core').PartialStrykerOptions} */
const config = {
  packageManager: 'npm',
  // Pure / security-first targets (expand via STRYKER_MUTATE)
  mutate: process.env.STRYKER_MUTATE
    ? process.env.STRYKER_MUTATE.split(',').map((s) => s.trim()).filter(Boolean)
    : [
        'lib/learning/validators.ts',
        // oauth pure helpers (generatePkce, generateState, buildAuthorizeUrl, getScopes)
        // — archivo mixto I/O; se muta entero y se mide score; no se ignora por dificultad
        // 'lib/x/oauth.ts', // activar en segunda pasada (más lento, prisma)
        // 'lib/weekly/generate.ts', // archivo grande; preferir extract week-key (orquestador)
      ],
  testRunner: 'command',
  commandRunner: {
    command:
      process.env.STRYKER_TEST_CMD ??
      'npx tsx --test lib/learning/validators.test.ts tests/mutation/validators.mutation.test.ts',
  },
  // command runner: coverageAnalysis off (no instrument hooks)
  coverageAnalysis: 'off',
  reporters: ['clear-text', 'progress', 'html', 'json'],
  htmlReporter: {
    fileName: 'reports/mutation/mutation.html',
  },
  jsonReporter: {
    fileName: 'reports/mutation/mutation-report.json',
  },
  thresholds: {
    high: 85,
    low: 80,
    break: 80,
  },
  timeoutMS: 60_000,
  timeoutFactor: 2,
  concurrency: 4,
  // ignoreStatic no es compatible con coverageAnalysis "off" (command runner)
  ignoreStatic: false,
  // typescript-checker OFF: path aliases @/* + imports pesados rompen el checker con command runner
  checkers: [],
  // Excluir basura de reports del tree de mutación
  ignorePatterns: [
    'coverage',
    'reports',
    '.next',
    'node_modules',
    'app/generated',
    'src-tauri',
    'dist',
    'gift',
  ],
}

export default config
