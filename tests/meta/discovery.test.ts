/**
 * Meta-test: confirma que los globs/directorios esperados de la suite unit
 * participan en discovery (existen y son importables por tsx --test).
 *
 * No ejecuta lógica de negocio; evita “suite fantasma” cuando se renombran paths.
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')

/** Directorios que deben aportar tests unit (plan v0.1.8). */
const EXPECTED_TEST_DIRS = [
  'lib/learning',
  'lib/weekly',
  'lib/x',
  'lib/mcp',
  'lib/os-taxonomy',
  'lib/vault',
  'tests/meta',
  'tests/mutation',
]

/** Archivos de test listados en package.json test:unit + coverage-all. */
const EXPECTED_UNIT_FILES = [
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
  'lib/x/bookmarks-api.test.ts',
  'lib/x/conversation.test.ts',
  'lib/x/oauth.test.ts',
  'lib/mcp/safe-path.test.ts',
  'lib/weekly/week-key.test.ts',
  'lib/os-taxonomy/adapter.test.ts',
]

const EXPECTED_MUTATION_FILES = [
  'tests/mutation/validators.mutation.test.ts',
  'tests/mutation/safe-path.mutation.test.ts',
  'tests/mutation/oauth-pure.mutation.test.ts',
  'tests/mutation/week-key.mutation.test.ts',
]

function listTestFiles(dirRel: string): string[] {
  const abs = path.join(root, dirRel)
  if (!fs.existsSync(abs)) return []
  const out: string[] = []
  const walk = (d: string) => {
    for (const ent of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, ent.name)
      if (ent.isDirectory()) walk(p)
      else if (/\.test\.ts$/.test(ent.name)) {
        out.push(path.relative(root, p).split(path.sep).join('/'))
      }
    }
  }
  walk(abs)
  return out
}

describe('test discovery meta', () => {
  it('expected unit test files exist', () => {
    for (const f of EXPECTED_UNIT_FILES) {
      assert.ok(fs.existsSync(path.join(root, f)), `falta unit test: ${f}`)
    }
  })

  it('expected mutation reinforcement files exist', () => {
    for (const f of EXPECTED_MUTATION_FILES) {
      assert.ok(fs.existsSync(path.join(root, f)), `falta mutation test: ${f}`)
    }
  })

  it('each expected domain directory contributes at least one *.test.ts', () => {
    for (const dir of EXPECTED_TEST_DIRS) {
      const tests = listTestFiles(dir)
      assert.ok(
        tests.length >= 1,
        `directorio sin tests descubiertos: ${dir} (globs *.test.ts)`,
      )
    }
  })

  it('coverage harness + stryker config are present', () => {
    for (const f of [
      'c8.config.json',
      'stryker.config.mjs',
      'scripts/coverage-all.mjs',
    ]) {
      assert.ok(fs.existsSync(path.join(root, f)), `falta harness: ${f}`)
    }
  })

  it('onboarding and contextual help QA are registered', () => {
    for (const f of ['tests/qa/onboarding-help.spec.ts', 'tests/qa/novedades.spec.ts']) {
      assert.ok(fs.existsSync(path.join(root, f)), `falta QA: ${f}`)
    }
  })

  it('package.json exposes test:coverage and test:mutation', () => {
    const pkg = JSON.parse(
      fs.readFileSync(path.join(root, 'package.json'), 'utf8'),
    ) as { scripts?: Record<string, string> }
    assert.ok(pkg.scripts?.['test:coverage'], 'script test:coverage')
    assert.ok(pkg.scripts?.['test:mutation'], 'script test:mutation')
  })
})
