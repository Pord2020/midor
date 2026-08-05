#!/usr/bin/env node
/**
 * Build latest.json for Tauri updater from local bundle artifacts.
 *
 * Usage:
 *   export TAURI_SIGNING_PRIVATE_KEY_PATH=$HOME/.tauri/midor.key
 *   # after tauri build (host or --target aarch64-apple-darwin)
 *   node scripts/publish-release-manifest.mjs 0.1.3
 *
 * Env:
 *   MIDOR_GITHUB_REPO=owner/repo   (default: Pord2020/midor)
 *   MIDOR_ARCH=x86_64|aarch64      (default: host arch)
 *   MIDOR_TARGET_TRIPLE=…         optional, e.g. aarch64-apple-darwin
 */
import { readFileSync, writeFileSync, existsSync, readdirSync } from 'fs'
import { join, dirname } from 'path'
import { fileURLToPath } from 'url'
import { execSync } from 'child_process'

const __dirname = dirname(fileURLToPath(import.meta.url))
const root = join(__dirname, '..')
const version = (process.argv[2] || '').replace(/^v/, '')
if (!version) {
  console.error('Uso: node scripts/publish-release-manifest.mjs <version>')
  console.error('Ej:  node scripts/publish-release-manifest.mjs 0.1.3')
  process.exit(1)
}

const repo = process.env.MIDOR_GITHUB_REPO || 'Pord2020/midor'
const arch =
  process.env.MIDOR_ARCH ||
  (process.arch === 'arm64' ? 'aarch64' : process.arch === 'x64' ? 'x86_64' : process.arch)

const triple =
  process.env.MIDOR_TARGET_TRIPLE ||
  (process.platform === 'darwin'
    ? arch === 'aarch64'
      ? 'aarch64-apple-darwin'
      : 'x86_64-apple-darwin'
    : '')

/** Candidate bundle roots (native host + cross-compile arm/x64). */
function bundleRoots() {
  const roots = []
  const triples = new Set(
    [
      triple,
      process.env.MIDOR_TARGET_TRIPLE,
      'aarch64-apple-darwin',
      'x86_64-apple-darwin',
    ].filter(Boolean),
  )
  for (const t of triples) {
    roots.push(join(root, 'src-tauri', 'target', t, 'release', 'bundle'))
  }
  roots.push(join(root, 'src-tauri', 'target', 'release', 'bundle'))
  return roots
}

function findFile(dir, pred) {
  if (!existsSync(dir)) return null
  const names = readdirSync(dir)
  const hit = names.find(pred)
  return hit ? join(dir, hit) : null
}

function findArtifacts() {
  for (const base of bundleRoots()) {
    const macosDir = join(base, 'macos')
    const dmgDir = join(base, 'dmg')
    const tar = findFile(
      macosDir,
      (n) => n.endsWith('.app.tar.gz') && !n.endsWith('.sig'),
    )
    const sig = tar && existsSync(`${tar}.sig`) ? `${tar}.sig` : findFile(macosDir, (n) => n.endsWith('.app.tar.gz.sig'))
    const dmg = findFile(dmgDir, (n) => n.endsWith('.dmg') && !n.startsWith('rw.'))
    if (tar && sig && existsSync(sig)) {
      return { base, macosDir, dmgDir, tar, sig, dmg }
    }
  }
  return null
}

const found = findArtifacts()
if (!found) {
  console.error('No encontré Midor.app.tar.gz + .sig')
  console.error('Busqué en:')
  for (const b of bundleRoots()) console.error('  -', join(b, 'macos'))
  console.error('')
  console.error('Corré con firma:')
  console.error('  export TAURI_SIGNING_PRIVATE_KEY_PATH=$HOME/.tauri/midor.key')
  console.error('  npx tauri build --target aarch64-apple-darwin --bundles app')
  process.exit(1)
}

const { tar, sig, dmg, base } = found
const signature = readFileSync(sig, 'utf8').trim()
// Infer platform from artifact path (cross-compile from Intel → still darwin-aarch64)
const pathHint = found.base + tar
const platformArch = pathHint.includes('aarch64')
  ? 'aarch64'
  : pathHint.includes('x86_64')
    ? 'x86_64'
    : arch
const platformKey = `darwin-${platformArch}`
const baseUrl = `https://github.com/${repo}/releases/download/v${version}`
const tarName = tar.split(/[/\\]/).pop()

const manifest = {
  version,
  notes: `Midor Studio v${version}`,
  pub_date: new Date().toISOString(),
  platforms: {
    [platformKey]: {
      signature,
      url: `${baseUrl}/${tarName}`,
    },
  },
}

const outJson = join(base, 'latest.json')
writeFileSync(outJson, JSON.stringify(manifest, null, 2))
console.log('Wrote', outJson)
console.log(JSON.stringify(manifest, null, 2))
console.log('Artifacts:')
console.log('  tar:', tar)
console.log('  sig:', sig)
if (dmg) console.log('  dmg:', dmg)

console.log(`
=== Publicar en GitHub ===

gh release create v${version} \\
  ${dmg ? `"${dmg}" \\` : ''}
  "${tar}" \\
  "${sig}" \\
  "${outJson}" \\
  -R ${repo} \\
  --title "Midor v${version}" \\
  --notes "Actualización Midor Studio v${version}"

Updater: https://github.com/${repo}/releases/latest/download/latest.json
`)

if (process.env.MIDOR_GH_RELEASE === '1') {
  const files = [tar, sig, outJson]
  if (dmg) files.push(dmg)
  const cmd = `gh release create v${version} ${files.map((f) => `"${f}"`).join(' ')} -R ${repo} --title "Midor v${version}" --notes "Midor Studio v${version}"`
  console.log('Running:', cmd)
  execSync(cmd, { stdio: 'inherit', cwd: root })
}
