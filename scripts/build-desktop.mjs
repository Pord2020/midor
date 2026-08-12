#!/usr/bin/env node
/**
 * Prepara el bundle desktop para Tauri:
 * 1) Descarga Node oficial → src-tauri/binaries/node-$TRIPLE (sidecar)
 * 2) next build standalone → src-tauri/resources/server
 * 3) Rebuild de nativos (better-sqlite3) con el Node embebido
 *
 * Uso: npm run build:desktop
 * Luego: npm run tauri:build
 */

import {
  cpSync,
  existsSync,
  mkdirSync,
  rmSync,
  writeFileSync,
  readFileSync,
  chmodSync,
  readdirSync,
  lstatSync,
  readlinkSync,
  mkdtempSync,
} from 'fs'
import { basename, join, dirname } from 'path'
import { tmpdir } from 'os'
import { fileURLToPath } from 'url'
import { spawnSync } from 'child_process'
import { createHash } from 'crypto'
import { ensureNodeSidecars } from './fetch-node-sidecar.mjs'

const __dirname = dirname(fileURLToPath(import.meta.url))
const root = join(__dirname, '..')
const outServer = join(root, 'src-tauri', 'resources', 'server')
const binariesDir = join(root, 'src-tauri', 'binaries')
const buildTempRoot = mkdtempSync(join(tmpdir(), 'midor-desktop-build-'))
const isolatedBuildDb = join(buildTempRoot, 'empty.db')

process.once('exit', () => {
  rmSync(buildTempRoot, { recursive: true, force: true })
})

function run(cmd, args, env = {}, opts = {}) {
  console.log(`\n> ${cmd} ${args.join(' ')}`)
  const r = spawnSync(cmd, args, {
    cwd: root,
    stdio: 'inherit',
    env: { ...process.env, ...env },
    shell: process.platform === 'win32',
    ...opts,
  })
  if (r.status !== 0) {
    process.exit(r.status ?? 1)
  }
}

function copyDir(src, dest) {
  if (!existsSync(src)) {
    console.warn(`  skip (missing): ${src}`)
    return
  }
  mkdirSync(dirname(dest), { recursive: true })
  // NO dereference: los aliases de Turbopack en .next/node_modules son
  // symlinks relativos y deben copiarse como links (no absolutos rotos).
  cpSync(src, dest, {
    recursive: true,
    dereference: false,
    preserveTimestamps: true,
  })
  console.log(`  copied ${src} → ${dest}`)
}

/**
 * Turbopack deja aliases hasheados en `.next/node_modules/pkg-<hash>` que
 * apuntan (relativo) a `node_modules/pkg`.
 *
 * IMPORTANTE: Tauri al empaquetar resources **elimina symlinks**. Si dejamos
 * symlinks, en el .app falta better-sqlite3-HASH y Next responde
 * "Internal Server Error". Por eso materializamos copias reales.
 */
function fixTurbopackExternalAliases(serverDir) {
  const standaloneAliases = join(
    root,
    '.next',
    'standalone',
    '.next',
    'node_modules',
  )
  const destAliases = join(serverDir, '.next', 'node_modules')
  if (!existsSync(standaloneAliases)) {
    console.warn(
      '  skip turbopack aliases: no hay .next/standalone/.next/node_modules',
    )
    return
  }

  rmSync(destAliases, { recursive: true, force: true })
  mkdirSync(destAliases, { recursive: true })

  function walk(srcDir, destDir, relBase = '') {
    for (const name of readdirSync(srcDir)) {
      const s = join(srcDir, name)
      const d = join(destDir, name)
      const st = lstatSync(s)
      if (st.isSymbolicLink()) {
        const target = readlinkSync(s)
        // Resolve relative to the symlink location in standalone, then copy
        // the real package into dest (no symlink — survives Tauri bundle).
        const resolved = join(dirname(s), target)
        mkdirSync(dirname(d), { recursive: true })
        try {
          if (existsSync(resolved)) {
            cpSync(resolved, d, { recursive: true, dereference: true })
            console.log(`  alias(copy) ${relBase}${name} ← ${target}`)
          } else {
            // Fallback: try relative to serverDir node_modules
            // hashed names like better-sqlite3-90e… or @prisma/client-2c3…
            let alt = null
            if (name.startsWith('better-sqlite3')) {
              alt = join(serverDir, 'node_modules', 'better-sqlite3')
            } else if (name.includes('client')) {
              alt = join(serverDir, 'node_modules', '@prisma', 'client')
            }
            if (alt && existsSync(alt)) {
              cpSync(alt, d, { recursive: true, dereference: true })
              console.log(`  alias(copy-fallback) ${relBase}${name}`)
            } else {
              console.warn(`  alias miss ${relBase}${name} → ${resolved}`)
            }
          }
        } catch (e) {
          console.warn(`  alias fail ${relBase}${name}: ${e.message}`)
        }
      } else if (st.isDirectory()) {
        mkdirSync(d, { recursive: true })
        walk(s, d, `${relBase}${name}/`)
      }
    }
  }

  walk(standaloneAliases, destAliases)
  console.log('  turbopack external aliases OK (materialized, no symlinks)')
}

/**
 * Copy packages that Next may import at runtime but standalone sometimes omits.
 * Also convert any leftover symlinks under serverDir to real files (Tauri-safe).
 */
function ensureRuntimePackages(serverDir) {
  const nm = join(serverDir, 'node_modules')
  const pkgs = [
    ['@prisma/adapter-better-sqlite3', join(root, 'node_modules', '@prisma', 'adapter-better-sqlite3')],
    ['@prisma/driver-adapter-utils', join(root, 'node_modules', '@prisma', 'driver-adapter-utils')],
    ['@prisma/client', join(root, 'node_modules', '@prisma', 'client')],
    // Document capture (PDF/DOCX/…) — dynamic imports must exist in the .app
    ['pdf-parse', join(root, 'node_modules', 'pdf-parse')],
    ['unpdf', join(root, 'node_modules', 'unpdf')],
    ['mammoth', join(root, 'node_modules', 'mammoth')],
    ['jszip', join(root, 'node_modules', 'jszip')],
  ]
  for (const [label, src] of pkgs) {
    if (!existsSync(src)) {
      console.warn(`  missing package source: ${label}`)
      continue
    }
    const dest = join(nm, ...label.split('/'))
    rmSync(dest, { recursive: true, force: true })
    mkdirSync(dirname(dest), { recursive: true })
    cpSync(src, dest, { recursive: true, dereference: true })
    console.log(`  ensured ${label}`)
  }
}

/** Replace every symlink under dir with a real file/dir copy. */
function materializeAllSymlinks(dir) {
  if (!existsSync(dir)) return
  let n = 0
  function walk(current) {
    let entries
    try {
      entries = readdirSync(current)
    } catch {
      return
    }
    for (const name of entries) {
      const p = join(current, name)
      let st
      try {
        st = lstatSync(p)
      } catch {
        continue
      }
      if (st.isSymbolicLink()) {
        let target
        try {
          target = readlinkSync(p)
        } catch {
          continue
        }
        const resolved = join(dirname(p), target)
        try {
          rmSync(p, { force: true })
          if (existsSync(resolved)) {
            const rst = lstatSync(resolved)
            if (rst.isDirectory() || (rst.isSymbolicLink() && existsSync(resolved))) {
              cpSync(resolved, p, { recursive: true, dereference: true })
            } else {
              cpSync(resolved, p, { dereference: true })
            }
            n++
          }
        } catch (e) {
          console.warn(`  materialize fail ${p}: ${e.message}`)
        }
      } else if (st.isDirectory()) {
        walk(p)
      }
    }
  }
  walk(dir)
  if (n) console.log(`  materialized ${n} symlink(s) under ${dir}`)
}

function hostTriple() {
  if (process.platform === 'darwin') {
    return process.arch === 'arm64'
      ? 'aarch64-apple-darwin'
      : 'x86_64-apple-darwin'
  }
  if (process.platform === 'linux') {
    return process.arch === 'arm64'
      ? 'aarch64-unknown-linux-gnu'
      : 'x86_64-unknown-linux-gnu'
  }
  return null
}

/**
 * Source revision embedded in the desktop server artifact.
 * Prefer CI (GITHUB_SHA) → git HEAD → unknown.
 */
function resolveSourceSha() {
  if (process.env.SOURCE_SHA) return String(process.env.SOURCE_SHA).trim()
  if (process.env.GITHUB_SHA) return String(process.env.GITHUB_SHA).trim()
  const r = spawnSync('git', ['rev-parse', 'HEAD'], {
    cwd: root,
    encoding: 'utf8',
  })
  if (r.status === 0) return (r.stdout || '').trim()
  return 'unknown'
}

function sha256File(filePath) {
  if (!existsSync(filePath)) return null
  return createHash('sha256').update(readFileSync(filePath)).digest('hex')
}

function statSyncSafe(p) {
  try {
    return readFileSync(p).length
  } catch {
    return 0
  }
}

/** Remove traced/dev junk that must never ship inside the .app. */
function stripServerBloat(serverDir) {
  const dropDirs = [
    'src-tauri',
    'dist',
    '.venv-markitdown',
    'docs',
    'tests',
    'test-results',
    'extension',
    'docker',
    'scripts',
    'cli',
    'vault',
    '.git',
    '.claude',
    'promo-video',
  ]
  for (const name of dropDirs) {
    const p = join(serverDir, name)
    if (existsSync(p)) {
      rmSync(p, { recursive: true, force: true })
      console.log(`  stripped ${name}/`)
    }
  }
  for (const name of [
    '.env',
    '.env.local',
    '.env.development',
    '.env.production',
    'mcp-server.js',
    'mcp-server.mjs',
    'mcp-server.ts',
    'tsconfig.tsbuildinfo',
    'playwright.config.ts',
    'eslint.config.mjs',
  ]) {
    const p = join(serverDir, name)
    if (existsSync(p)) {
      rmSync(p, { force: true })
      console.log(`  stripped ${name}`)
    }
  }
}

/**
 * Bundle a seed-secrets.env inside the server resources only when explicitly
 * requested by MIDOR_BUNDLE_XAI_KEY.
 * On first app launch, Tauri copies it to Application Support/secrets.env
 * so the recipient never pastes an API key.
 */
function writeGiftSeedSecrets(serverDir) {
  const resourcesRoot = join(root, 'src-tauri', 'resources')
  const serverSeed = join(serverDir, 'seed-secrets.env')
  const resourcesSeed = join(resourcesRoot, 'seed-secrets.env')
  const key = (process.env.MIDOR_BUNDLE_XAI_KEY || '').trim()
  const model = (process.env.XAI_MODEL || '').trim() || 'grok-4.5'

  if (process.env.MIDOR_SKIP_GIFT_SEED === '1' || !key) {
    rmSync(serverSeed, { force: true })
    rmSync(resourcesSeed, { force: true })
    console.log('  gift seed skipped (set MIDOR_BUNDLE_XAI_KEY explicitly to opt in)')
    return
  }

  // JSON-stringify values so special chars in keys are safe
  const body =
    '# Midor gift seed — first launch copies to app-data secrets.env\n' +
    '# Do not commit this file. Regenerated by build:desktop when a key is available.\n' +
    `XAI_API_KEY=${JSON.stringify(key)}\n` +
    `XAI_MODEL=${JSON.stringify(model)}\n`

  writeFileSync(serverSeed, body, { mode: 0o600 })
  // Also leave a copy next to resources/ for easy inspection of gift builds
  mkdirSync(resourcesRoot, { recursive: true })
  writeFileSync(resourcesSeed, body, { mode: 0o600 })
  console.log(
    `  gift seed-secrets.env written (XAI key encapsulated, model=${model})`,
  )
}

function sidecarNodePath() {
  const triple = hostTriple()
  if (!triple) return null
  const p = join(binariesDir, `node-${triple}`)
  return existsSync(p) ? p : null
}

/**
 * Rebuild better-sqlite3 (y similares) con el Node del sidecar
 * para que el ABI coincida con el runtime embebido.
 */
function rebuildNativesWithSidecar(nodeBin, serverDir) {
  if (!existsSync(nodeBin)) {
    console.warn('  skip rebuild: no hay sidecar node')
    return
  }
  console.log(`\n=== Rebuild nativos con sidecar ${nodeBin} ===`)
  const nodeDir = dirname(nodeBin)
  const env = {
    ...process.env,
    PATH: `${nodeDir}:${process.env.PATH || ''}`,
  }

  // Verificar versión
  const ver = spawnSync(nodeBin, ['-p', 'process.version'], { encoding: 'utf8' })
  console.log(`  sidecar node: ${(ver.stdout || '').trim()}`)

  const bsql = join(serverDir, 'node_modules', 'better-sqlite3')
  if (!existsSync(bsql)) {
    console.warn('  better-sqlite3 no está en standalone; skip rebuild')
    return
  }

  // A Next standalone copy normally omits binding.gyp and the native sources.
  // Only rebuild in place when those sources are actually present; otherwise
  // go directly to the complete root package and copy the resulting binding.
  const standaloneHasNativeSources = existsSync(join(bsql, 'binding.gyp'))
  const rebuild = standaloneHasNativeSources
    ? spawnSync(
        process.platform === 'win32' ? 'npm.cmd' : 'npm',
        ['rebuild', 'better-sqlite3'],
        {
          cwd: serverDir,
          env,
          stdio: 'inherit',
          shell: process.platform === 'win32',
        },
      )
    : { status: 1 }

  if (!standaloneHasNativeSources) {
    console.log('  standalone sin fuentes nativas; rebuild desde root')
  }

  if (rebuild.status !== 0) {
    // Last resort: rebuild from monorepo node_modules into server
    if (standaloneHasNativeSources) {
      console.warn('  rebuild en server falló; reintentando desde root…')
    }
    const r2 = spawnSync(
      process.platform === 'win32' ? 'npm.cmd' : 'npm',
      ['rebuild', 'better-sqlite3'],
      {
        cwd: root,
        env,
        stdio: 'inherit',
        shell: process.platform === 'win32',
      },
    )
    if (r2.status === 0) {
      // copy rebuilt binding into standalone tree
      const srcBinding = join(root, 'node_modules', 'better-sqlite3')
      const destBinding = join(serverDir, 'node_modules', 'better-sqlite3')
      if (existsSync(srcBinding) && existsSync(destBinding)) {
        // copy build/Release/*.node
        const release = join(srcBinding, 'build', 'Release')
        if (existsSync(release)) {
          copyDir(release, join(destBinding, 'build', 'Release'))
        }
        // prebuilds
        const prebuilds = join(srcBinding, 'prebuilds')
        if (existsSync(prebuilds)) {
          copyDir(prebuilds, join(destBinding, 'prebuilds'))
        }
      }
    } else {
      console.warn(
        '  ⚠ No se pudo rebuild better-sqlite3. El DMG puede fallar si el ABI no coincide.\n' +
          '    Usá la misma major de Node que MIDOR_EMBED_NODE_VERSION al buildear.',
      )
    }
  } else {
    console.log('  better-sqlite3 rebuild OK')
  }

  // Quick load test
  const test = spawnSync(
    nodeBin,
    [
      '-e',
      `try { require('better-sqlite3'); console.log('better-sqlite3: load OK') } catch(e) { console.error(e); process.exit(1) }`,
    ],
    { cwd: serverDir, env, encoding: 'utf8' },
  )
  if (test.status === 0) {
    console.log(`  ${(test.stdout || '').trim()}`)
  } else {
    console.warn(`  load test failed:\n${test.stderr || test.stdout}`)
  }
}

console.log('=== Midor desktop build (Node sidecar + Next standalone) ===')

// 0) Node sidecar(s)
const { version: nodeVersion, paths: nodePaths } = await ensureNodeSidecars()
const nodeBin = sidecarNodePath() || nodePaths[0]
if (nodeBin) chmodSync(nodeBin, 0o755)

// 1) Prisma client
run('npx', ['prisma', 'generate'])

// Build-time DB is always synthetic and outside the checkout. This prevents
// Next instrumentation or page collection from reading/migrating prisma/dev.db.
run('npx', ['tsx', 'scripts/create-empty-db.ts', '--out', isolatedBuildDb])

// 2) Next production build with standalone output
// Same major/minor as sidecar (we fetch process.version) → ABI match
run('npx', ['next', 'build', '--webpack'], {
  MIDOR_DESKTOP: '1',
  MIDOR_SKIP_MIGRATE: '1',
  DATABASE_URL: `file:${isolatedBuildDb}`,
})

const standalone = join(root, '.next', 'standalone')
if (!existsSync(standalone)) {
  console.error(
    'ERROR: .next/standalone no existe. ¿next.config tiene output: "standalone" cuando MIDOR_DESKTOP=1?',
  )
  process.exit(1)
}

// 3) Fresh resources/server
rmSync(outServer, { recursive: true, force: true })
mkdirSync(outServer, { recursive: true })
copyDir(standalone, outServer)

copyDir(join(root, '.next', 'static'), join(outServer, '.next', 'static'))
copyDir(join(root, 'public'), join(outServer, 'public'))
copyDir(join(root, 'prisma'), join(outServer, 'prisma'))
const bundledPrismaDir = join(outServer, 'prisma')
for (const name of readdirSync(bundledPrismaDir)) {
  if (/\.db(?:-(?:journal|shm|wal))?$/.test(name)) {
    rmSync(join(bundledPrismaDir, name), { force: true })
  }
}
copyDir(join(root, 'app', 'generated'), join(outServer, 'app', 'generated'))

// Plantilla DB limpia 0.1.8, generada en aislamiento: nunca copiar dev.db ni
// otros DB locales/CI que puedan existir ignorados dentro de prisma/.
console.log('\n=== Clean empty.db template (0.1.8) ===')
if (existsSync(isolatedBuildDb)) {
  const destEmpty = join(outServer, 'prisma', 'empty.db')
  cpSync(isolatedBuildDb, destEmpty)
  console.log(
    `  copied empty.db template (${statSyncSafe(isolatedBuildDb)} bytes, sha256=${sha256File(isolatedBuildDb)?.slice(0, 12)}…)`,
  )
} else {
  console.error('ERROR: isolated empty.db missing after generation')
  process.exit(1)
}

// Gift seed is opt-in only. Ordinary/CI builds never read local credentials.
// Source: MIDOR_BUNDLE_XAI_KEY exclusively. MIDOR_SKIP_GIFT_SEED=1 is an extra hard gate.
writeGiftSeedSecrets(outServer)

// Next standalone file tracing can pull src-tauri/ (incl. target/) into the
// server tree — that balloons the .app to 10GB+. Always strip non-runtime junk.
stripServerBloat(outServer)

// 3b) External aliases as REAL copies (Tauri drops symlinks → Internal Server Error)
console.log('\n=== External package aliases ===')
fixTurbopackExternalAliases(outServer)

// 3c) Packages required by Prisma adapter / desktop runtime
console.log('\n=== Runtime packages ===')
ensureRuntimePackages(outServer)

// 4) Align native modules with embedded Node
if (nodeBin) {
  rebuildNativesWithSidecar(nodeBin, outServer)
}

// 5) No symlinks left for Tauri to drop when packing the .app
console.log('\n=== Materialize symlinks (Tauri-safe) ===')
materializeAllSymlinks(outServer)

const sourceSha = resolveSourceSha()
const emptySha = sha256File(join(outServer, 'prisma', 'empty.db'))
const manifestBody = `Midor desktop server bundle
builtAt=${new Date().toISOString()}
SOURCE_SHA=${sourceSha}
embedNode=${nodeVersion}
buildHostNode=${process.version}
sidecar=${nodeBin ? basename(nodeBin) : 'none'}
emptyDbSha256=${emptySha || 'none'}
schemaVersion=0.1.8
`
writeFileSync(join(outServer, 'MIDOR_DESKTOP.txt'), manifestBody)
writeFileSync(join(outServer, 'SOURCE_SHA'), `${sourceSha}\n`)
// Also mirror under resources root for easy inspection of the .app bundle
const resourcesRoot = join(root, 'src-tauri', 'resources')
mkdirSync(resourcesRoot, { recursive: true })
writeFileSync(join(resourcesRoot, 'SOURCE_SHA'), `${sourceSha}\n`)
writeFileSync(join(resourcesRoot, 'MIDOR_DESKTOP.txt'), manifestBody)
console.log(`  SOURCE_SHA=${sourceSha}`)

const pkgPath = join(outServer, 'package.json')
if (existsSync(pkgPath)) {
  try {
    const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'))
    pkg.name = pkg.name || 'midor-server'
    writeFileSync(pkgPath, JSON.stringify(pkg, null, 2))
  } catch {
    /* ignore */
  }
}

console.log(`
=== OK ===
Servidor:  ${outServer}
Node sidecar(s):
${nodePaths.map((p) => `  ${p}`).join('\n')}

Siguiente:
  npm run tauri:build

El .app usará el Node embebido (externalBin), sin depender del Node del sistema.
`)
