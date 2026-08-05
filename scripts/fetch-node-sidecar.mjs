#!/usr/bin/env node
/**
 * Descarga el binario oficial de Node.js y lo coloca como sidecar Tauri:
 *
 *   src-tauri/binaries/node-aarch64-apple-darwin
 *   src-tauri/binaries/node-x86_64-apple-darwin
 *
 * Por defecto solo la arquitectura del host. Con MIDOR_FETCH_ALL_NODE=1
 * descarga arm64 + x64 (builds Mac universales / CI).
 *
 * Versión: MIDOR_EMBED_NODE_VERSION o process.version (sin "v").
 */

import {
  existsSync,
  mkdirSync,
  chmodSync,
  copyFileSync,
  rmSync,
  readFileSync,
  writeFileSync,
} from 'fs'
import { join, dirname } from 'path'
import { fileURLToPath, pathToFileURL } from 'url'
import { spawnSync } from 'child_process'

const __dirname = dirname(fileURLToPath(import.meta.url))
const root = join(__dirname, '..')
const binariesDir = join(root, 'src-tauri', 'binaries')

const NODE_VERSION = (
  process.env.MIDOR_EMBED_NODE_VERSION ||
  process.version.replace(/^v/, '')
).trim()

/** node dist arch → rust target triple */
const MAC_TARGETS = [
  { dist: 'darwin-arm64', triple: 'aarch64-apple-darwin' },
  { dist: 'darwin-x64', triple: 'x86_64-apple-darwin' },
]

function hostMacTarget() {
  const arch = process.arch === 'arm64' ? 'darwin-arm64' : 'darwin-x64'
  return MAC_TARGETS.find((t) => t.dist === arch)
}

function run(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { stdio: 'inherit', ...opts })
  if (r.status !== 0) {
    throw new Error(`${cmd} ${args.join(' ')} failed (${r.status})`)
  }
}

async function download(url, dest) {
  console.log(`  ↓ ${url}`)
  const res = await fetch(url)
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`)
  const buf = Buffer.from(await res.arrayBuffer())
  writeFileSync(dest, buf)
  console.log(`  saved ${dest} (${(buf.length / 1024 / 1024).toFixed(1)} MB)`)
}

function extractNodeBinary(tgzPath, destBinary) {
  const tmp = join(binariesDir, `.tmp-node-${Date.now()}`)
  mkdirSync(tmp, { recursive: true })
  try {
    // macOS / Linux tar
    run('tar', ['-xzf', tgzPath, '-C', tmp])
    // node-vX.Y.Z-darwin-arm64/bin/node
    const entries = spawnSync('find', [tmp, '-type', 'f', '-name', 'node'], {
      encoding: 'utf8',
    })
    const nodePath = (entries.stdout || '')
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean)[0]
    if (!nodePath || !existsSync(nodePath)) {
      throw new Error(`No se encontró bin/node dentro de ${tgzPath}`)
    }
    mkdirSync(dirname(destBinary), { recursive: true })
    copyFileSync(nodePath, destBinary)
    chmodSync(destBinary, 0o755)
    console.log(`  → ${destBinary}`)
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }
}

async function fetchOne({ dist, triple }) {
  const dest = join(binariesDir, `node-${triple}`)
  const metaPath = `${dest}.version`
  if (
    existsSync(dest) &&
    existsSync(metaPath) &&
    readFileSync(metaPath, 'utf8').trim() === NODE_VERSION
  ) {
    console.log(`  skip (cache) node-${triple} @ ${NODE_VERSION}`)
    return dest
  }

  const name = `node-v${NODE_VERSION}-${dist}`
  const url = `https://nodejs.org/dist/v${NODE_VERSION}/${name}.tar.gz`
  const tgz = join(binariesDir, `${name}.tar.gz`)
  mkdirSync(binariesDir, { recursive: true })

  await download(url, tgz)
  extractNodeBinary(tgz, dest)
  writeFileSync(metaPath, NODE_VERSION)
  rmSync(tgz, { force: true })
  return dest
}

export async function ensureNodeSidecars({ all = false } = {}) {
  if (process.platform !== 'darwin' && !process.env.MIDOR_FETCH_ALL_NODE) {
    console.warn(
      '[fetch-node-sidecar] Host no es macOS; se intentará solo el target del host si aplica.',
    )
  }

  console.log(`=== Node sidecar v${NODE_VERSION} ===`)
  mkdirSync(binariesDir, { recursive: true })

  const fetchAll =
    all ||
    process.env.MIDOR_FETCH_ALL_NODE === '1' ||
    process.env.MIDOR_FETCH_ALL_NODE === 'true'

  const targets = fetchAll
    ? MAC_TARGETS
    : [hostMacTarget()].filter(Boolean)

  if (targets.length === 0) {
    throw new Error('No hay targets Node para este host')
  }

  const paths = []
  for (const t of targets) {
    paths.push(await fetchOne(t))
  }

  // Convenience symlink/copy without triple for local debugging (optional)
  writeFileSync(
    join(binariesDir, 'README.md'),
    `# Node sidecars (Tauri externalBin)

Generados por \`scripts/fetch-node-sidecar.mjs\`.

- Versión: ${NODE_VERSION}
- Archivos: \`node-<rust-target-triple>\`
- Config: \`tauri.conf.json → bundle.externalBin: ["binaries/node"]\`

No commitear los binarios (ver .gitignore).
`,
  )

  return { version: NODE_VERSION, paths }
}

// CLI
const isMain =
  Boolean(process.argv[1]) &&
  import.meta.url === pathToFileURL(process.argv[1]).href

if (isMain) {
  ensureNodeSidecars()
    .then((r) => {
      console.log(`\nOK — Node ${r.version} listo:`)
      r.paths.forEach((p) => console.log(`  ${p}`))
    })
    .catch((e) => {
      console.error(e)
      process.exit(1)
    })
}
