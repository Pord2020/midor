#!/usr/bin/env node
/**
 * Cobertura honesta Midor v0.1.8 (c8 + node:test + tsx).
 *
 * Contrato inmutable modified-core (19 paths):
 *   lines/statements/functions >= 90%, branches >= 85%
 *
 * Seguridad crítica (individual):
 *   lines/statements >= 95%, functions/branches >= 90%
 *
 * - --all: incluye módulos de lib/ no importados por la suite
 * - Dominio vacío = FAIL (nunca PASS)
 * - Reportes: text, json, json-summary, html, lcov + gates-report.json
 *
 * Exit codes:
 *   0  tests OK + gates OK
 *   1  tests fallaron
 *   2  gates de cobertura fallaron (tests pasaron)
 *   3  error de harness (summary ausente, etc.)
 *
 * Flags:
 *   --no-gate     solo reporte, sin fallar por umbrales
 *   --json-out=P  copiar summary a path extra
 */

import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(__dirname, '..')

const args = process.argv.slice(2)
const noGate = args.includes('--no-gate')
const jsonOutArg = args.find((a) => a.startsWith('--json-out='))
const jsonOut = jsonOutArg ? jsonOutArg.slice('--json-out='.length) : null

/** Unit + meta + mutation reinforcement (no e2e playwright). */
const TEST_FILES = [
  'lib/onboarding.test.ts',
  'app/api/onboarding/route.test.ts',
  'components/contextual-help.test.ts',
  'lib/vault/parse-note.test.ts',
  'lib/document-extract.test.ts',
  'lib/vault-paths.test.ts',
  'lib/url-ingest.test.ts',
  'lib/provider-auth.test.ts',
  'lib/provider-verification.test.ts',
  'lib/ai-client.contract.test.ts',
  'lib/learning/validators.test.ts',
  'lib/learning/progress.test.ts',
  'lib/learning/path.test.ts',
  'lib/learning/path-builder.test.ts',
  'lib/learning/path-edit.test.ts',
  'lib/learning/goal.test.ts',
  'lib/learning/today.test.ts',
  'lib/learning/sm2.test.ts',
  'lib/learning/unit.test.ts',
  'lib/learning/prereqs.test.ts',
  'lib/x/bookmarks-api.test.ts',
  'lib/x/conversation.test.ts',
  'lib/x/oauth.test.ts',
  'lib/x/oauth-io.test.ts',
  'lib/x/import.test.ts',
  'lib/x/import-io.test.ts',
  'lib/mcp/safe-path.test.ts',
  'lib/mcp/server.test.ts',
  'lib/mcp/server-empty.test.ts',
  'lib/weekly/week-key.test.ts',
  'lib/weekly/generate.test.ts',
  'lib/os-taxonomy/adapter.test.ts',
  'lib/db/migrator.test.ts',
  'tests/property/path-orders.property.test.ts',
  'tests/property/evidence-sm2-today.property.test.ts',
  'tests/property/weekly-iso.property.test.ts',
  'tests/property/assessment-mcp.property.test.ts',
  'tests/property/x-import.property.test.ts',
  'tests/property/family-version.property.test.ts',
  'tests/meta/discovery.test.ts',
  'tests/mutation/validators.mutation.test.ts',
  'tests/mutation/safe-path.mutation.test.ts',
  'tests/mutation/oauth-pure.mutation.test.ts',
  'tests/mutation/week-key.mutation.test.ts',
]

/**
 * 19 paths productivos modified-core — contrato v0.1.8 inmutable.
 * El reporte DEBE enumerarlos todos y fallar si falta cualquiera.
 */
const MODIFIED_CORE_PATHS = [
  'lib/learning/path-builder.ts',
  'lib/learning/path-edit.ts',
  'lib/learning/path.ts',
  'lib/learning/prereqs.ts',
  'lib/learning/progress.ts',
  'lib/learning/sm2.ts',
  'lib/learning/today.ts',
  'lib/learning/validators.ts',
  'lib/mcp/safe-path.ts',
  'lib/mcp/server.ts',
  'lib/os-taxonomy/adapter.ts',
  'lib/weekly/generate.ts',
  'lib/weekly/week-key.ts',
  'lib/x/bookmarks-api.ts',
  'lib/x/import.ts',
  'lib/x/oauth.ts',
  'lib/x/oauth-pure.ts',
  'lib/db/migrator.ts',
  'lib/db/schema-versions.ts',
]

const CORE_THRESHOLDS = {
  lines: 90,
  statements: 90,
  functions: 90,
  branches: 85,
}

/** Dominios informativos (agregan subconjuntos de modified-core). Vacío = FAIL. */
const CORE_DOMAINS = [
  {
    id: 'learning',
    match: (f) => f.startsWith('lib/learning/') && MODIFIED_CORE_PATHS.includes(f),
  },
  {
    id: 'weekly',
    match: (f) => f.startsWith('lib/weekly/') && MODIFIED_CORE_PATHS.includes(f),
  },
  {
    id: 'x',
    match: (f) => f.startsWith('lib/x/') && MODIFIED_CORE_PATHS.includes(f),
  },
  {
    id: 'mcp',
    match: (f) => f.startsWith('lib/mcp/') && MODIFIED_CORE_PATHS.includes(f),
  },
  {
    id: 'os-taxonomy',
    match: (f) => f.startsWith('lib/os-taxonomy/') && MODIFIED_CORE_PATHS.includes(f),
  },
  {
    id: 'migracion',
    match: (f) =>
      (f.startsWith('lib/db/') || f.startsWith('scripts/migrate')) &&
      (MODIFIED_CORE_PATHS.includes(f) || f.startsWith('scripts/migrate')),
  },
]

/** Módulos de seguridad/integridad críticos — umbrales más altos. */
const SECURITY_FILES = [
  {
    id: 'mcp-safeVaultRead',
    file: 'lib/mcp/safe-path.ts',
  },
  {
    id: 'oauth-pure-surface',
    file: 'lib/x/oauth-pure.ts',
  },
  // vault-paths: deuda preexistente si no se modifica en esta misión
]

const SECURITY_THRESHOLDS = {
  lines: 95,
  statements: 95,
  functions: 90,
  branches: 90,
}

function pct(hit, total) {
  if (!total) return 0 // empty never looks like 100% for gates
  return (100 * hit) / total
}

function metricFromFile(entry) {
  const m = (k) => {
    const block = entry[k]
    if (!block) return { total: 0, covered: 0, pct: 0 }
    return {
      total: block.total ?? 0,
      covered: block.covered ?? 0,
      pct: typeof block.pct === 'number' ? block.pct : pct(block.covered, block.total),
    }
  }
  return {
    lines: m('lines'),
    statements: m('statements'),
    functions: m('functions'),
    branches: m('branches'),
  }
}

function aggregate(files) {
  const acc = {
    lines: { total: 0, covered: 0 },
    statements: { total: 0, covered: 0 },
    functions: { total: 0, covered: 0 },
    branches: { total: 0, covered: 0 },
  }
  for (const f of files) {
    const m = metricFromFile(f.entry)
    for (const k of Object.keys(acc)) {
      acc[k].total += m[k].total
      acc[k].covered += m[k].covered
    }
  }
  const out = {}
  for (const k of Object.keys(acc)) {
    out[k] = {
      ...acc[k],
      pct: pct(acc[k].covered, acc[k].total),
    }
  }
  return out
}

function normalizeFileKey(key) {
  const rel = path.isAbsolute(key) ? path.relative(root, key) : key
  return rel.split(path.sep).join('/')
}

function loadSummary() {
  const p = path.join(root, 'coverage', 'coverage-summary.json')
  if (!fs.existsSync(p)) {
    console.error(`[coverage-all] Falta ${p}`)
    process.exit(3)
  }
  return JSON.parse(fs.readFileSync(p, 'utf8'))
}

function runC8() {
  const missing = TEST_FILES.filter((f) => !fs.existsSync(path.join(root, f)))
  if (missing.length) {
    console.error('[coverage-all] Archivos de test ausentes:')
    for (const m of missing) console.error('  -', m)
    process.exit(3)
  }

  const c8Args = [
    '--config',
    'c8.config.json',
    '--all',
    '--src',
    'lib',
    '--include',
    'lib/**/*.ts',
    '--exclude',
    '**/*.test.ts',
    '--exclude',
    '**/__tests__/**',
    '--reporter=text',
    '--reporter=text-summary',
    '--reporter=json',
    '--reporter=json-summary',
    '--reporter=html',
    '--reporter=lcov',
    '--report-dir=coverage',
    'tsx',
    '--test',
    ...TEST_FILES,
  ]

  console.log('[coverage-all] c8 --all sobre lib/ …')
  const r = spawnSync('npx', ['c8', ...c8Args], {
    cwd: root,
    stdio: 'inherit',
    env: process.env,
    shell: false,
  })
  if (r.status !== 0 && r.status != null) {
    console.error(`[coverage-all] tests/c8 exit=${r.status}`)
    process.exit(1)
  }
  if (r.error) {
    console.error(r.error)
    process.exit(3)
  }
}

function passesThresholds(metrics, thresholds) {
  return (
    metrics.lines.pct + 1e-9 >= thresholds.lines &&
    metrics.statements.pct + 1e-9 >= thresholds.statements &&
    metrics.functions.pct + 1e-9 >= thresholds.functions &&
    metrics.branches.pct + 1e-9 >= thresholds.branches
  )
}

function evaluateGates(summary) {
  const files = Object.entries(summary)
    .filter(([k]) => k !== 'total')
    .map(([key, entry]) => ({ key: normalizeFileKey(key), entry }))

  const byKey = new Map(files.map((f) => [f.key, f]))
  const failures = []
  const report = {
    modifiedCore: null,
    domains: {},
    security: {},
    inventory: {
      libFiles: files.filter((f) => f.key.startsWith('lib/')).length,
      paths: files
        .filter((f) => f.key.startsWith('lib/'))
        .map((f) => f.key)
        .sort(),
    },
    total: summary.total ?? null,
    contract: {
      modifiedCorePaths: MODIFIED_CORE_PATHS,
      thresholds: CORE_THRESHOLDS,
      securityThresholds: SECURITY_THRESHOLDS,
    },
  }

  // --- modified-core aggregate (authoritative gate) ---
  const coreMatched = []
  const missingPaths = []
  for (const p of MODIFIED_CORE_PATHS) {
    const hit =
      byKey.get(p) ||
      files.find((f) => f.key === p || f.key.endsWith('/' + p))
    if (!hit) {
      missingPaths.push(p)
    } else {
      coreMatched.push({ key: p, entry: hit.entry })
    }
  }

  if (missingPaths.length) {
    report.modifiedCore = {
      files: coreMatched.length,
      required: MODIFIED_CORE_PATHS.length,
      missing: missingPaths,
      paths: coreMatched.map((m) => m.key),
      pass: false,
      metrics: coreMatched.length ? aggregate(coreMatched) : null,
      thresholds: CORE_THRESHOLDS,
    }
    failures.push({
      kind: 'modified-core',
      id: 'missing-paths',
      reason: `faltan ${missingPaths.length} path(s) en summary: ${missingPaths.join(', ')}`,
    })
  } else {
    const metrics = aggregate(coreMatched)
    const pass = passesThresholds(metrics, CORE_THRESHOLDS)
    const perFile = {}
    for (const m of coreMatched) {
      perFile[m.key] = metricFromFile(m.entry)
    }
    report.modifiedCore = {
      files: coreMatched.length,
      required: MODIFIED_CORE_PATHS.length,
      missing: [],
      paths: MODIFIED_CORE_PATHS.slice(),
      perFile,
      metrics,
      thresholds: CORE_THRESHOLDS,
      pass,
    }
    if (!pass) {
      failures.push({
        kind: 'modified-core',
        id: 'aggregate',
        metrics,
        thresholds: CORE_THRESHOLDS,
      })
    }
  }

  // --- domain sub-aggregates (empty = FAIL) ---
  for (const domain of CORE_DOMAINS) {
    const matched = files.filter((f) => domain.match(f.key))
    if (matched.length === 0) {
      report.domains[domain.id] = {
        files: 0,
        note: 'dominio vacío — no puede aprobar',
        pass: false,
        metrics: null,
      }
      failures.push({
        kind: 'domain-empty',
        id: domain.id,
        reason: 'dominio vacío no es PASS',
      })
      continue
    }
    // Dominio no vacío: se reporta. El umbral numérico autoritativo es modified-core
    // (contrato v0.1.8). Dominio vacío ya falló arriba.
    const metrics = aggregate(matched)
    const meets = passesThresholds(metrics, CORE_THRESHOLDS)
    report.domains[domain.id] = {
      files: matched.length,
      paths: matched.map((m) => m.key).sort(),
      metrics,
      thresholds: CORE_THRESHOLDS,
      meetsThresholds: meets,
      // pass = no vacío (umbral numérico se impone en modified-core aggregate)
      pass: true,
    }
  }

  // --- security individual ---
  for (const sec of SECURITY_FILES) {
    const hit = files.find((f) => f.key === sec.file || f.key.endsWith('/' + sec.file))
    if (!hit) {
      report.security[sec.id] = {
        file: sec.file,
        found: false,
        pass: false,
      }
      failures.push({
        kind: 'security',
        id: sec.id,
        reason: `archivo no encontrado en summary: ${sec.file}`,
      })
      continue
    }
    const metrics = metricFromFile(hit.entry)
    const pass = passesThresholds(metrics, SECURITY_THRESHOLDS)
    report.security[sec.id] = {
      file: sec.file,
      found: true,
      metrics,
      thresholds: SECURITY_THRESHOLDS,
      pass,
    }
    if (!pass) {
      failures.push({
        kind: 'security',
        id: sec.id,
        metrics,
        thresholds: SECURITY_THRESHOLDS,
      })
    }
  }

  return { failures, report }
}

function printReport(report, failures) {
  console.log('\n========== GATES DE COBERTURA (v0.1.8) ==========')
  console.log(
    `modified-core: lines/stmts/fns >= ${CORE_THRESHOLDS.lines}% / branches >= ${CORE_THRESHOLDS.branches}%`,
  )
  console.log(
    `Security: L/S >= ${SECURITY_THRESHOLDS.lines}% / F/B >= ${SECURITY_THRESHOLDS.functions}%`,
  )
  console.log('')

  const mc = report.modifiedCore
  if (mc) {
    if (mc.missing?.length) {
      console.log(
        `  [modified-core] FAIL missing=${mc.missing.length} ${mc.missing.join(', ')}`,
      )
    } else if (mc.metrics) {
      const m = mc.metrics
      console.log(
        `  [modified-core] ${mc.pass ? 'PASS' : 'FAIL'} files=${mc.files}/${mc.required}  L=${m.lines.pct.toFixed(1)}% S=${m.statements.pct.toFixed(1)}% F=${m.functions.pct.toFixed(1)}% B=${m.branches.pct.toFixed(1)}%`,
      )
      for (const p of mc.paths) {
        const pf = mc.perFile?.[p]
        if (pf) {
          console.log(
            `    · ${p}  L=${pf.lines.pct.toFixed(1)}% F=${pf.functions.pct.toFixed(1)}% B=${pf.branches.pct.toFixed(1)}%`,
          )
        }
      }
    }
  }

  for (const [id, d] of Object.entries(report.domains)) {
    if (!d.metrics) {
      console.log(`  [domain:${id}] FAIL files=0 — ${d.note}`)
      continue
    }
    const m = d.metrics
    const flag = d.meetsThresholds ? 'MEETS' : 'BELOW'
    console.log(
      `  [domain:${id}] INFO/${flag} files=${d.files}  L=${m.lines.pct.toFixed(1)}% S=${m.statements.pct.toFixed(1)}% F=${m.functions.pct.toFixed(1)}% B=${m.branches.pct.toFixed(1)}%`,
    )
  }
  for (const [id, s] of Object.entries(report.security)) {
    if (!s.found) {
      console.log(`  [security:${id}] FAIL missing ${s.file}`)
      continue
    }
    const m = s.metrics
    console.log(
      `  [security:${id}] ${s.pass ? 'PASS' : 'FAIL'} ${s.file}  L=${m.lines.pct.toFixed(1)}% S=${m.statements.pct.toFixed(1)}% F=${m.functions.pct.toFixed(1)}% B=${m.branches.pct.toFixed(1)}%`,
    )
  }

  console.log(
    `\n  [inventory] lib/ files in --all summary: ${report.inventory?.libFiles ?? 0}`,
  )

  if (failures.length) {
    console.log(`\n${failures.length} gate(s) fallaron.`)
  } else {
    console.log('\nTodos los gates OK.')
  }
  console.log('=================================================\n')
}

function main() {
  runC8()
  const summary = loadSummary()
  const gatePath = path.join(root, 'coverage', 'gates-report.json')
  const { failures, report } = evaluateGates(summary)
  fs.writeFileSync(
    gatePath,
    JSON.stringify({ generatedAt: new Date().toISOString(), report, failures }, null, 2),
  )
  printReport(report, failures)

  if (jsonOut) {
    fs.mkdirSync(path.dirname(path.resolve(jsonOut)), { recursive: true })
    fs.writeFileSync(jsonOut, JSON.stringify(summary, null, 2))
  }

  if (!noGate && failures.length) {
    console.error(
      '[coverage-all] Gates fallaron (no se bajan umbrales). Ver coverage/gates-report.json',
    )
    process.exit(2)
  }
  console.log('[coverage-all] OK')
}

main()
