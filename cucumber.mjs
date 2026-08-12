/**
 * Cucumber config — Midor v0.1.8 acceptance (Gherkin ejecutable).
 * Run with: NODE_OPTIONS='--import tsx' cucumber-js --config cucumber.mjs
 * Import order: env bootstrap first (tmp DB/vault), then world/hooks/steps.
 */
const cucumberConfig = {
  paths: ['features/**/*.feature'],
  import: [
    'tests/gherkin/support/env-bootstrap.ts',
    'tests/gherkin/support/world.ts',
    'tests/gherkin/support/hooks.ts',
    'tests/gherkin/steps/**/*.ts',
  ],
  format: ['progress', 'summary'],
  formatOptions: { snippetInterface: 'async-await' },
  publishQuiet: true,
  // @wip = documentado sin runner completo (p.ej. migrador aún no existe)
  tags: 'not @wip',
  parallel: 1,
  retry: 0,
}

export default cucumberConfig
