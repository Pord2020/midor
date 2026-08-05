/**
 * Optional Microsoft MarkItDown conversion (PDF/Office → Markdown).
 * Prefer project venv, then PATH. Never hardcode paths Turbopack can trace
 * into .venv-markitdown (causes Next build panic on invalid symlinks).
 */

import { spawnSync } from 'child_process'
import fs from 'fs'
import os from 'os'
import path from 'path'

/** Built at runtime so the bundler does not open .venv-* as assets. */
function venvDirName(): string {
  return ['.', 'venv', '-', 'markitdown'].join('')
}

function projectRoot(): string {
  const cwd = process.cwd()
  if (fs.existsSync(path.join(cwd, 'package.json'))) return cwd
  return cwd
}

function candidates(): { bins: string[]; pythons: string[] } {
  const root = projectRoot()
  const venv = venvDirName()
  const bins: string[] = []
  const pythons: string[] = []

  // Env overrides first (desktop packaging / CI)
  if (process.env.MIDOR_MARKITDOWN_BIN) bins.push(process.env.MIDOR_MARKITDOWN_BIN)
  if (process.env.MIDOR_MARKITDOWN_PYTHON) pythons.push(process.env.MIDOR_MARKITDOWN_PYTHON)

  const venvRoot = process.env.MIDOR_MARKITDOWN_VENV || path.join(root, venv)
  bins.push(path.join(venvRoot, 'bin', 'markitdown'))
  bins.push(path.join(venvRoot, 'Scripts', 'markitdown.exe'))
  bins.push(path.join(os.homedir(), '.local', 'bin', 'markitdown'))
  bins.push('markitdown')

  pythons.push(path.join(venvRoot, 'bin', 'python'))
  pythons.push(path.join(venvRoot, 'Scripts', 'python.exe'))
  pythons.push('python3')
  pythons.push('python')

  return { bins, pythons }
}

export type MarkitdownResult = {
  markdown: string
  converter: 'markitdown-cli' | 'markitdown-python'
}

export function convertWithMarkitdown(absPath: string): MarkitdownResult | null {
  if (!absPath || !fs.existsSync(absPath)) return null
  const { bins, pythons } = candidates()

  for (const bin of bins) {
    if (bin !== 'markitdown' && !fs.existsSync(bin)) continue
    const r = spawnSync(bin, [absPath], {
      encoding: 'utf8',
      maxBuffer: 20 * 1024 * 1024,
      timeout: 120_000,
      env: process.env,
    })
    if (r.status === 0 && (r.stdout || '').trim()) {
      return { markdown: r.stdout.trim(), converter: 'markitdown-cli' }
    }
  }

  const pyCode =
    'import sys\n' +
    'from markitdown import MarkItDown\n' +
    'md = MarkItDown()\n' +
    'r = md.convert(sys.argv[1])\n' +
    'text = getattr(r, "text_content", None) or getattr(r, "markdown", None) or str(r)\n' +
    'sys.stdout.write(text or "")\n'

  for (const py of pythons) {
    if (py !== 'python3' && py !== 'python' && !fs.existsSync(py)) continue
    const r = spawnSync(py, ['-c', pyCode, absPath], {
      encoding: 'utf8',
      maxBuffer: 20 * 1024 * 1024,
      timeout: 120_000,
      env: process.env,
    })
    if (r.status === 0 && (r.stdout || '').trim()) {
      return { markdown: r.stdout.trim(), converter: 'markitdown-python' }
    }
  }

  return null
}

export function convertBufferWithMarkitdown(
  buf: Buffer,
  filename: string,
): MarkitdownResult | null {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'midor-md-'))
  const safe = path.basename(filename).replace(/[^\w.\-()+ ]+/g, '_') || 'doc.bin'
  const tmpFile = path.join(tmpDir, safe)
  try {
    fs.writeFileSync(tmpFile, buf)
    return convertWithMarkitdown(tmpFile)
  } finally {
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true })
    } catch {
      /* ignore */
    }
  }
}

export function markitdownAvailable(): boolean {
  const { bins, pythons } = candidates()
  for (const bin of bins) {
    if (bin === 'markitdown') {
      const r = spawnSync(bin, ['--help'], { encoding: 'utf8', timeout: 5000 })
      if (r.status === 0 || (r.stdout || r.stderr || '').length > 0) return true
    } else if (fs.existsSync(bin)) {
      return true
    }
  }
  for (const py of pythons) {
    if (py !== 'python3' && py !== 'python' && !fs.existsSync(py)) continue
    const r = spawnSync(py, ['-c', 'import markitdown'], {
      encoding: 'utf8',
      timeout: 8000,
    })
    if (r.status === 0) return true
  }
  return false
}
