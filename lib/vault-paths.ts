import path from 'path'
import fs from 'fs'

/** Absolute path to the Midor Second Brain Obsidian vault. */
const FALLBACK_VAULT_PATH = path.resolve(process.cwd(), '..', 'Second Brain')

/** Read dynamically: onboarding can change the desktop vault without restarting Next. */
export function getConfiguredVaultPath(): string {
  return path.resolve(process.env.MIDOR_VAULT_PATH?.trim() || FALLBACK_VAULT_PATH)
}

/** Compatibility for scripts; request-time code should use getConfiguredVaultPath(). */
export const DEFAULT_VAULT_PATH = getConfiguredVaultPath()

export function vaultRelative(absPath: string, vaultRoot = getConfiguredVaultPath()): string {
  return path.relative(vaultRoot, absPath).split(path.sep).join('/')
}

export function vaultAbsolute(relPath: string, vaultRoot = getConfiguredVaultPath()): string {
  return path.join(vaultRoot, ...relPath.split('/'))
}

/**
 * Resolve and allowlist a vault path.
 * In production (or when MIDOR_STRICT_VAULT=1), only DEFAULT_VAULT_PATH is allowed.
 * In development, optional override must resolve under the same realpath parent tree
 * or exactly match DEFAULT_VAULT_PATH.
 */
export function resolveAllowedVaultPath(requested?: string | null): {
  ok: true
  path: string
} | {
  ok: false
  error: string
} {
  const allowed = getConfiguredVaultPath()
  const realpath = (value: string): string | null => {
    try { return fs.realpathSync(value) } catch { return null }
  }
  const allowedReal = realpath(allowed) ?? allowed
  if (!requested || !requested.trim()) {
    return { ok: true, path: allowed }
  }

  const strict =
    process.env.MIDOR_STRICT_VAULT === '1' ||
    process.env.NODE_ENV === 'production'

  let candidate: string
  try {
    candidate = path.resolve(requested.trim())
  } catch {
    return { ok: false, error: 'Ruta de vault inválida' }
  }

  if (strict) {
    const candidateReal = realpath(candidate)
    if (candidate !== allowed && candidateReal !== allowedReal) {
      return {
        ok: false,
        error: 'En producción solo se permite MIDOR_VAULT_PATH. No se acepta vaultPath del body.',
      }
    }
    return { ok: true, path: allowed }
  }

  // Dev: allow exact match or a path that already exists and equals resolved default
  if (candidate === allowed || realpath(candidate) === allowedReal) return { ok: true, path: allowed }

  // Allow only if both resolve under the same Documents/Midor parent
  const midorRoot = path.resolve(path.dirname(allowed))
  const candidateForScope = realpath(candidate) ?? candidate
  const rel = path.relative(midorRoot, candidateForScope)
  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    return {
      ok: false,
      error: `vaultPath debe estar bajo ${midorRoot}`,
    }
  }

  try {
    if (!fs.existsSync(candidate)) {
      return { ok: false, error: `El vault no existe: ${candidate}` }
    }
  } catch {
    return { ok: false, error: 'No se pudo validar el vault' }
  }

  return { ok: true, path: candidate }
}
