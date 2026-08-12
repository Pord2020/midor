#!/usr/bin/env node
/**
 * Build a "llegar y usar" Midor DMG for someone else (e.g. polola):
 * - Encapsulates XAI_API_KEY only after explicit MIDOR_BUNDLE_XAI_KEY opt-in
 * - Signs updater artifacts if ~/.tauri/midor.key is present
 * - Copies DMG + short README to studio/dist/
 *
 * Usage (from studio/):
 *   npm run desktop:gift
 */

import {
  existsSync,
  mkdirSync,
  copyFileSync,
  readdirSync,
  writeFileSync,
  readFileSync,
  statSync,
  rmSync,
  symlinkSync,
} from 'fs'
import { join, dirname, basename } from 'path'
import { fileURLToPath } from 'url'
import { spawnSync } from 'child_process'
import { homedir } from 'os'

const __dirname = dirname(fileURLToPath(import.meta.url))
const root = join(__dirname, '..')
const distDir = join(root, 'dist')
const home = homedir()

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

function parseDotEnv(filePath) {
  if (!existsSync(filePath)) return {}
  const out = {}
  for (const raw of readFileSync(filePath, 'utf8').split(/\r?\n/)) {
    const line = raw.trim()
    if (!line || line.startsWith('#') || !line.includes('=')) continue
    const eq = line.indexOf('=')
    const key = line.slice(0, eq).trim()
    let val = line.slice(eq + 1).trim()
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1)
    }
    if (key) out[key] = val
  }
  return out
}

const local = parseDotEnv(join(root, '.env.local'))
const xai =
  (process.env.MIDOR_BUNDLE_XAI_KEY || '').trim()

if (!xai) {
  console.error(
    'ERROR: no explicit bundle key found.\n' +
      '  Export MIDOR_BUNDLE_XAI_KEY=... only if you intentionally want the DMG to contain it.',
  )
  process.exit(1)
}

const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
const version = pkg.version || '0.1.0'

console.log('=== Midor gift build ===')
console.log(`  version: ${version}`)
console.log(`  XAI key: explicitly provided (${xai.length} chars)`)
console.log('  first launch will seed secrets.env automatically')

const keyPath = join(home, '.tauri', 'midor.key')
const signEnv = {}
if (existsSync(keyPath)) {
  signEnv.TAURI_SIGNING_PRIVATE_KEY_PATH = keyPath
  console.log('  updater signing: ~/.tauri/midor.key')
} else {
  console.warn(
    '  ⚠ no ~/.tauri/midor.key — DMG ok, but updater signatures may be missing',
  )
}

// 1) package Next + seed
run('npm', ['run', 'build:desktop'], {
  MIDOR_BUNDLE_XAI_KEY: xai,
  XAI_MODEL: local.XAI_MODEL || process.env.XAI_MODEL || 'grok-4.5',
})

// 2) Tauri .app + .dmg
const tauri = spawnSync(
  process.platform === 'win32' ? 'npm.cmd' : 'npm',
  ['run', 'tauri:build'],
  {
    cwd: root,
    stdio: 'inherit',
    env: { ...process.env, ...signEnv },
    shell: process.platform === 'win32',
  },
)

// 3) Collect / package → dist/
mkdirSync(distDir, { recursive: true })
const dmgDir = join(root, 'src-tauri', 'target', 'release', 'bundle', 'dmg')
const macosDir = join(root, 'src-tauri', 'target', 'release', 'bundle', 'macos')
const appPath = join(macosDir, 'Midor.app')

if (!existsSync(appPath)) {
  console.error('ERROR: Midor.app no se generó. Revisá el log de tauri build.')
  process.exit(tauri.status ?? 1)
}

// Extra safety strip (in case tracing re-introduced bloat after build:desktop)
const serverInApp = join(appPath, 'Contents', 'Resources', 'server')
const nestedTauri = join(serverInApp, 'src-tauri')
if (existsSync(nestedTauri)) {
  rmSync(nestedTauri, { recursive: true, force: true })
  console.log('  stripped nested src-tauri from Midor.app')
}

let dmgCopied = null
if (existsSync(dmgDir)) {
  for (const name of readdirSync(dmgDir)) {
    if (!name.endsWith('.dmg')) continue
    const src = join(dmgDir, name)
    if (!statSync(src).isFile()) continue
    // Skip empty / tiny failed dmg scripts
    if (statSync(src).size < 1_000_000) continue
    const finalDest = join(distDir, basename(src))
    copyFileSync(src, finalDest)
    dmgCopied = finalDest
    console.log(`  DMG → ${finalDest}`)
  }
}

// Fallback: hdiutil if tauri's bundle_dmg.sh failed
if (!dmgCopied) {
  console.log('  tauri DMG missing — creating with hdiutil…')
  const stage = join(distDir, '_stage')
  rmSync(stage, { recursive: true, force: true })
  mkdirSync(stage, { recursive: true })
  spawnSync('cp', ['-R', appPath, join(stage, 'Midor.app')], { stdio: 'inherit' })
  try {
    symlinkSync('/Applications', join(stage, 'Applications'))
  } catch {
    /* ignore */
  }
  writeFileSync(
    join(stage, 'LEEME.txt'),
    `Midor ${version}\n\n1. Arrastrá Midor a Aplicaciones\n2. Clic derecho → Abrir (primera vez)\n3. Listo — sin pegar API key\n`,
  )
  const dmgOut = join(distDir, `Midor_${version}_x64.dmg`)
  const hd = spawnSync(
    'hdiutil',
    ['create', '-volname', `Midor ${version}`, '-srcfolder', stage, '-ov', '-format', 'UDZO', dmgOut],
    { stdio: 'inherit' },
  )
  rmSync(stage, { recursive: true, force: true })
  if (hd.status === 0 && existsSync(dmgOut)) {
    dmgCopied = dmgOut
    console.log(`  DMG (hdiutil) → ${dmgOut}`)
  } else if (tauri.status !== 0) {
    process.exit(tauri.status ?? 1)
  }
}

const readme = `# Midor ${version} — para instalar

## En su Mac

1. Abrí el archivo **.dmg**
2. Arrastrá **Midor** a la carpeta **Aplicaciones**
3. La primera vez: clic derecho en Midor → **Abrir** (Gatekeeper)
4. Listo — **no hace falta pegar ninguna API key** de Grok

## Qué trae

- Midor Studio listo para usar
- Grok (xAI) ya configurado
- Actualizaciones automáticas cuando haya un release en GitHub
  (Configuración → Actualizaciones)

## Vault (opcional)

Si usa Obsidian, en **Configuración** puede indicar la ruta de su vault.
Por defecto busca: \`~/Documents/Midor/Second Brain\`

## Soporte

Si no abre: clic derecho → Abrir.
Si la IA no responde: avísame y revisamos la key / red.

Construido: ${new Date().toISOString()}
Arch: ${process.arch} / ${process.platform}
`

writeFileSync(join(distDir, 'LEEME-instalacion.txt'), readme, 'utf8')
console.log(`  LEEME → ${join(distDir, 'LEEME-instalacion.txt')}`)

// optional: tar.gz + sig for updater (if present)
if (existsSync(macosDir)) {
  for (const name of readdirSync(macosDir)) {
    if (name.endsWith('.tar.gz') || name.endsWith('.tar.gz.sig')) {
      const src = join(macosDir, name)
      if (statSync(src).isFile()) {
        copyFileSync(src, join(distDir, name))
        console.log(`  updater artifact → ${name}`)
      }
    }
  }
}

console.log(`
=== Gift listo ===
Carpeta: ${distDir}
${dmgCopied ? `Enviar:  ${dmgCopied}` : '⚠ No se encontró DMG — revisá el log de tauri build'}

Podés mandarle el .dmg por AirDrop / Drive / WhatsApp (si pesa, Drive).
`)
