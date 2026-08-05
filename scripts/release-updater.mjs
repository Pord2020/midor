#!/usr/bin/env node
/**
 * Full auto-update release circuit for Midor Desktop (Apple Silicon first).
 *
 * 1) Ensures gift seed + arm64 natives on server bundle (optional skip rebuild)
 * 2) tauri build --target aarch64-apple-darwin with signing key → .app.tar.gz + .sig
 * 3) publish-release-manifest.mjs → latest.json
 * 4) gh release create with dmg (hdiutil fallback) + tar + sig + latest.json
 *
 * Usage (from studio/):
 *   npm run desktop:release -- 0.1.3
 *
 * Env:
 *   MIDOR_GITHUB_REPO=Pord2020/midor
 *   TAURI_SIGNING_PRIVATE_KEY_PATH=~/.tauri/midor.key
 *   MIDOR_SKIP_DESKTOP_BUILD=1   # reuse resources/server
 */
import {
  existsSync,
  mkdirSync,
  copyFileSync,
  writeFileSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
} from 'fs'
import { join, dirname, basename } from 'path'
import { fileURLToPath } from 'url'
import { spawnSync } from 'child_process'
import { homedir } from 'os'

const __dirname = dirname(fileURLToPath(import.meta.url))
const root = join(__dirname, '..')
const version = (process.argv[2] || '').replace(/^v/, '')
if (!version) {
  console.error('Uso: npm run desktop:release -- <version>')
  console.error('Ej:  npm run desktop:release -- 0.1.3')
  process.exit(1)
}

const repo = process.env.MIDOR_GITHUB_REPO || 'Pord2020/midor'
const keyPath =
  process.env.TAURI_SIGNING_PRIVATE_KEY_PATH ||
  join(homedir(), '.tauri', 'midor.key')
const triple = 'aarch64-apple-darwin'
const arch = 'aarch64'

function run(cmd, args, env = {}) {
  console.log(`\n> ${cmd} ${args.join(' ')}`)
  const r = spawnSync(cmd, args, {
    cwd: root,
    stdio: 'inherit',
    env: { ...process.env, ...env },
    shell: process.platform === 'win32',
  })
  if (r.status !== 0) process.exit(r.status ?? 1)
}

function runAllowFail(cmd, args, env = {}) {
  console.log(`\n> ${cmd} ${args.join(' ')}`)
  return spawnSync(cmd, args, {
    cwd: root,
    stdio: 'inherit',
    env: { ...process.env, ...env },
    shell: process.platform === 'win32',
  })
}

if (!existsSync(keyPath)) {
  console.error('Falta clave de firma:', keyPath)
  process.exit(1)
}

// Bump version in package + tauri conf + Cargo.toml
function setVersion(v) {
  const pkgPath = join(root, 'package.json')
  const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'))
  pkg.version = v
  writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + '\n')

  const confPath = join(root, 'src-tauri', 'tauri.conf.json')
  const conf = JSON.parse(readFileSync(confPath, 'utf8'))
  conf.version = v
  // Ensure updater endpoint
  conf.plugins = conf.plugins || {}
  conf.plugins.updater = conf.plugins.updater || {}
  conf.plugins.updater.endpoints = [
    `https://github.com/${repo}/releases/latest/download/latest.json`,
  ]
  writeFileSync(confPath, JSON.stringify(conf, null, 2) + '\n')

  const cargoPath = join(root, 'src-tauri', 'Cargo.toml')
  let cargo = readFileSync(cargoPath, 'utf8')
  cargo = cargo.replace(/^version = "[^"]+"/m, `version = "${v}"`)
  writeFileSync(cargoPath, cargo)
  console.log(`version → ${v}`)
  console.log(`updater endpoint → Pord2020/midor (repo=${repo})`)
}

setVersion(version)

// Optional: refresh desktop server bundle
if (process.env.MIDOR_SKIP_DESKTOP_BUILD !== '1') {
  // Prefer reusing existing server if present + seed; full next build is slow
  const serverJs = join(root, 'src-tauri', 'resources', 'server', 'server.js')
  if (!existsSync(serverJs)) {
    run('npm', ['run', 'build:desktop'], {
      MIDOR_BUNDLE_XAI_KEY: process.env.MIDOR_BUNDLE_XAI_KEY || '',
    })
  } else {
    console.log('Reusing src-tauri/resources/server (set MIDOR_FORCE_DESKTOP_BUILD=1 to rebuild)')
  }
}

// Ensure arm64 node sidecar
if (!existsSync(join(root, 'src-tauri', 'binaries', `node-${triple}`))) {
  run('npm', ['run', 'desktop:fetch-node'], { MIDOR_FETCH_ALL_NODE: '1' })
}

// Tauri build signed for updater — prefer app bundle only to avoid flaky DMG script
// CLI expects TAURI_SIGNING_PRIVATE_KEY (contents); PATH alone is unreliable on some versions
const keyContents = readFileSync(keyPath, 'utf8').trim()
const signEnv = {
  TAURI_SIGNING_PRIVATE_KEY: keyContents,
  TAURI_SIGNING_PRIVATE_KEY_PATH: keyPath,
  MIDOR_GITHUB_REPO: repo,
}
const tauriArgs = [
  'tauri',
  'build',
  '--target',
  triple,
  '--bundles',
  'app',
  '--config',
  JSON.stringify({ build: { beforeBuildCommand: '' } }),
]
const tr = runAllowFail('npx', tauriArgs, signEnv)
if (tr.status !== 0) {
  console.error('tauri build falló')
  process.exit(tr.status ?? 1)
}

const bundleBase = join(root, 'src-tauri', 'target', triple, 'release', 'bundle')
const macosDir = join(bundleBase, 'macos')
const appPath = join(macosDir, 'Midor.app')
if (!existsSync(appPath)) {
  console.error('No se generó Midor.app en', macosDir)
  process.exit(1)
}

// Verify updater artifacts
let tar = readdirSync(macosDir).find((n) => n.endsWith('.app.tar.gz') && !n.endsWith('.sig'))
let sig = tar ? `${tar}.sig` : null
if (!tar || !existsSync(join(macosDir, sig))) {
  // Some Tauri versions name Midor.app.tar.gz next to app
  const names = readdirSync(macosDir)
  console.error('Faltan .app.tar.gz / .sig. Archivos en macos/:', names)
  console.error('¿TAURI_SIGNING_PRIVATE_KEY_PATH correcta? createUpdaterArtifacts=true?')
  process.exit(1)
}
tar = join(macosDir, tar)
sig = join(macosDir, basename(tar) + '.sig')
if (!existsSync(sig)) sig = join(macosDir, readdirSync(macosDir).find((n) => n.endsWith('.app.tar.gz.sig')))

// hdiutil DMG for humans (gift + install helper)
const distDir = join(root, 'dist')
mkdirSync(distDir, { recursive: true })
const stage = join(distDir, `_stage_${version}`)
rmSync(stage, { recursive: true, force: true })
mkdirSync(stage, { recursive: true })
spawnSync('ditto', [appPath, join(stage, 'Midor.app')], { stdio: 'inherit' })
try {
  symlinkSync('/Applications', join(stage, 'Applications'))
} catch {
  /* ignore */
}
writeFileSync(
  join(stage, 'INSTALAR-MIDOR.command'),
  `#!/bin/bash
set -e
cd "$(dirname "$0")"
DEST="/Applications/Midor.app"
rm -rf "$DEST"
ditto "$(pwd)/Midor.app" "$DEST"
xattr -cr "$DEST" 2>/dev/null || true
codesign --force --deep --sign - "$DEST" 2>/dev/null || true
open "$DEST"
`,
  { mode: 0o755 },
)
writeFileSync(
  join(stage, 'LEEME.txt'),
  `Midor ${version}\n\n1. INSTALAR-MIDOR.command\n2. Si bloquea: Ajustes → Privacidad y seguridad → Abrir de todos modos\n`,
)
const dmgOut = join(distDir, `Midor_${version}_arm64.dmg`)
rmSync(dmgOut, { force: true })
const hd = spawnSync(
  'hdiutil',
  ['create', '-volname', `Midor ${version}`, '-srcfolder', stage, '-ov', '-format', 'UDZO', dmgOut],
  { stdio: 'inherit' },
)
rmSync(stage, { recursive: true, force: true })
if (hd.status !== 0 || !existsSync(dmgOut)) {
  console.warn('hdiutil DMG falló — el release igual puede ir con tar.gz para updater')
}

// Copy tar/sig to dist for convenience
copyFileSync(tar, join(distDir, basename(tar)))
copyFileSync(sig, join(distDir, basename(sig)))

// latest.json
run(
  'node',
  ['scripts/publish-release-manifest.mjs', version],
  {
    MIDOR_GITHUB_REPO: repo,
    MIDOR_ARCH: arch,
    MIDOR_TARGET_TRIPLE: triple,
  },
)

const latestJson = join(bundleBase, 'latest.json')
if (!existsSync(latestJson)) {
  console.error('latest.json no generado')
  process.exit(1)
}
copyFileSync(latestJson, join(distDir, 'latest.json'))

// Publish GitHub release
const files = [tar, sig, latestJson]
if (existsSync(dmgOut)) files.push(dmgOut)

// Delete existing tag/release if re-running
spawnSync('gh', ['release', 'delete', `v${version}`, '-R', repo, '--yes'], {
  stdio: 'inherit',
})
spawnSync('git', ['push', `https://github.com/${repo}.git`, `:refs/tags/v${version}`], {
  stdio: 'inherit',
  cwd: root,
})

const notes = `## Midor ${version}

### Descarga (instalación manual)
[Midor_${version}_arm64.dmg](https://github.com/${repo}/releases/download/v${version}/Midor_${version}_arm64.dmg)

### Auto-update
Las apps ya instaladas (con este circuito) reciben el aviso **Actualizar** y bajan:
- \`latest.json\` + \`${basename(tar)}\` firmado

### Notas
- Apple Silicon (arm64) / MacBook Neo
- Grok encapsulado en builds gift
- Endpoint: https://github.com/${repo}/releases/latest/download/latest.json
`

const ghArgs = [
  'release',
  'create',
  `v${version}`,
  ...files,
  '-R',
  repo,
  '--title',
  `Midor ${version}`,
  '--notes',
  notes,
]
run('gh', ghArgs)

console.log(`
=== Release listo ===
Repo:     https://github.com/${repo}
Release:  https://github.com/${repo}/releases/tag/v${version}
latest:   https://github.com/${repo}/releases/latest/download/latest.json
DMG:      https://github.com/${repo}/releases/latest/download/Midor_${version}_arm64.dmg
`)
