/**
 * MCP vault path boundary — pure FS safety (no MCP server protocol).
 * realpath resolution blocks symlink escape; never returns absolute paths.
 */
import fs from 'fs'
import path from 'path'

export const MCP_MAX_BODY = 24_000
export const MCP_MAX_FILE_BYTES = 2_000_000

/**
 * Safe path under vault root — realpath resolution blocks symlink escape.
 * Never trusts lexical `..` alone; absolute, null-byte and odd unicode separators rejected.
 */
export function safeVaultRead(
  vaultRoot: string,
  relPath: string,
):
  | {
      ok: true
      /** Relative path under vault (never absolute). */
      rel: string
      content: string
    }
  | { ok: false; error: string } {
  if (!relPath || typeof relPath !== 'string') return { ok: false, error: 'Ruta inválida' }
  if (relPath.includes('\0')) return { ok: false, error: 'Ruta inválida' }
  if (path.isAbsolute(relPath) || /^[a-zA-Z]:[\\/]/.test(relPath)) {
    return { ok: false, error: 'Path traversal denegado' }
  }
  if (relPath.includes('\\') || /%2e|%2f|%5c/i.test(relPath)) {
    return { ok: false, error: 'Ruta inválida' }
  }

  let rootReal: string
  try {
    rootReal = fs.realpathSync(path.resolve(vaultRoot))
  } catch {
    return { ok: false, error: 'Vault no disponible' }
  }

  const candidate = path.resolve(rootReal, relPath)
  const lexRel = path.relative(rootReal, candidate)
  if (lexRel.startsWith('..') || path.isAbsolute(lexRel)) {
    return { ok: false, error: 'Path traversal denegado' }
  }

  // Resolves nested symlinks. Missing/broken targets expose no filesystem detail.
  let realFile: string
  try {
    realFile = fs.realpathSync(candidate)
  } catch {
    return { ok: false, error: 'Archivo no encontrado' }
  }

  const under = path.relative(rootReal, realFile)
  if (under.startsWith('..') || path.isAbsolute(under)) {
    return { ok: false, error: 'Path traversal denegado' }
  }

  try {
    const st = fs.statSync(realFile)
    if (!st.isFile()) return { ok: false, error: 'Archivo no encontrado' }
    if (st.size > MCP_MAX_FILE_BYTES) return { ok: false, error: 'Archivo demasiado grande' }

    const content = fs.readFileSync(realFile, 'utf8').slice(0, MCP_MAX_BODY)
    return { ok: true, rel: under.split(path.sep).join('/'), content }
  } catch {
    // A concurrent unlink/permission change must remain a bounded read failure.
    return { ok: false, error: 'Archivo no disponible' }
  }
}
