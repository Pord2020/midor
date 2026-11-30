import { createHash, randomUUID } from 'node:crypto'
import {
  chmodSync,
  closeSync,
  copyFileSync,
  existsSync,
  fsyncSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  readSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import path from 'node:path'
import BetterSqlite3 from 'better-sqlite3'
import { detectSchemaVersion } from './migrator'
import { SCHEMA_VERSION_017, SCHEMA_VERSION_018, type SchemaVersion } from './schema-versions'

const MANIFEST_VERSION = 1 as const
const SUPPORTED_SCHEMA_VERSIONS = new Set<string>([SCHEMA_VERSION_017, SCHEMA_VERSION_018])

export interface BackupManifest {
  manifestVersion: typeof MANIFEST_VERSION
  createdAt: string
  sourceFile: string
  backupFile: string
  bytes: number
  sha256: string
  integrityCheck: 'ok'
  schemaVersion: SchemaVersion
}

export interface BackupSet {
  backupPath: string
  manifestPath: string
  manifest: BackupManifest
}

export interface CreateOperationalBackupOptions {
  dbPath: string
  backupDir: string
  /** Number of complete, newest backup sets to retain. */
  keep?: number
  /** Injectable clock for deterministic tests. */
  now?: Date
}

export interface CreateOperationalBackupResult extends BackupSet {
  removed: BackupSet[]
}

export interface RestoreOperationalBackupOptions {
  dbPath: string
  manifestPath: string
  /** Explicit operator acknowledgement; the app must be fully stopped. */
  confirmAppStopped?: boolean
}

export interface RestoreOperationalBackupResult {
  dbPath: string
  manifestPath: string
  sha256: string
  bytes: number
  schemaVersion: SchemaVersion
}

function quoteSqliteString(value: string): string {
  return `'${value.replaceAll("'", "''")}'`
}

function fileSha256(filePath: string): string {
  const hash = createHash('sha256')
  const fd = openSync(filePath, 'r')
  const buffer = Buffer.allocUnsafe(1024 * 1024)
  try {
    for (;;) {
      const bytesRead = readSync(fd, buffer, 0, buffer.length, null)
      if (bytesRead === 0) break
      hash.update(buffer.subarray(0, bytesRead))
    }
  } finally {
    closeSync(fd)
  }
  return hash.digest('hex')
}

function syncFile(filePath: string): void {
  const fd = openSync(filePath, 'r')
  try {
    fsyncSync(fd)
  } finally {
    closeSync(fd)
  }
}

function syncDirectory(dirPath: string): void {
  if (process.platform === 'win32') return
  const fd = openSync(dirPath, 'r')
  try {
    fsyncSync(fd)
  } finally {
    closeSync(fd)
  }
}

function writeJsonAtomic(filePath: string, value: unknown): void {
  const tempPath = `${filePath}.tmp-${process.pid}-${randomUUID()}`
  const fd = openSync(tempPath, 'wx', 0o600)
  try {
    writeFileSync(fd, `${JSON.stringify(value, null, 2)}\n`, 'utf8')
    fsyncSync(fd)
  } finally {
    closeSync(fd)
  }
  try {
    renameSync(tempPath, filePath)
    chmodSync(filePath, 0o600)
    syncDirectory(path.dirname(filePath))
  } finally {
    rmSync(tempPath, { force: true })
  }
}

function assertIntegrityAndSchema(filePath: string): SchemaVersion {
  const db = new BetterSqlite3(filePath, { readonly: true, fileMustExist: true })
  try {
    const rows = db.prepare('PRAGMA integrity_check').all() as Array<{ integrity_check: string }>
    if (rows.length !== 1 || rows[0]?.integrity_check !== 'ok') {
      const detail = rows.map((row) => row.integrity_check).join('; ') || 'unknown'
      throw new Error(`SQLite integrity_check failed: ${detail}`)
    }
    const schemaVersion = detectSchemaVersion(db)
    if (!SUPPORTED_SCHEMA_VERSIONS.has(schemaVersion)) {
      throw new Error(`Unsupported Midor schema for operational backup: ${schemaVersion}`)
    }
    return schemaVersion as SchemaVersion
  } finally {
    db.close()
  }
}

function isPlainBasename(value: string): boolean {
  return value.length > 0 && path.basename(value) === value && value !== '.' && value !== '..'
}

function parseManifest(manifestPath: string): BackupManifest {
  let value: unknown
  try {
    value = JSON.parse(readFileSync(manifestPath, 'utf8'))
  } catch (error) {
    throw new Error(`Invalid backup manifest JSON: ${(error as Error).message}`)
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('Invalid backup manifest: expected an object')
  }
  const manifest = value as Partial<BackupManifest>
  if (
    manifest.manifestVersion !== MANIFEST_VERSION ||
    typeof manifest.createdAt !== 'string' ||
    !Number.isFinite(Date.parse(manifest.createdAt)) ||
    typeof manifest.sourceFile !== 'string' ||
    !isPlainBasename(manifest.sourceFile) ||
    typeof manifest.backupFile !== 'string' ||
    !isPlainBasename(manifest.backupFile) ||
    typeof manifest.bytes !== 'number' ||
    !Number.isSafeInteger(manifest.bytes) ||
    manifest.bytes <= 0 ||
    typeof manifest.sha256 !== 'string' ||
    !/^[a-f0-9]{64}$/.test(manifest.sha256) ||
    manifest.integrityCheck !== 'ok' ||
    typeof manifest.schemaVersion !== 'string' ||
    !SUPPORTED_SCHEMA_VERSIONS.has(manifest.schemaVersion)
  ) {
    throw new Error('Invalid or unsupported backup manifest')
  }
  return manifest as BackupManifest
}

function readBackupSets(backupDir: string): BackupSet[] {
  if (!existsSync(backupDir)) return []
  const sets: BackupSet[] = []
  for (const name of readdirSync(backupDir)) {
    if (!name.startsWith('midor-backup-') || !name.endsWith('.manifest.json')) continue
    const manifestPath = path.join(backupDir, name)
    try {
      if (!lstatSync(manifestPath).isFile()) continue
      const manifest = parseManifest(manifestPath)
      const backupPath = path.join(backupDir, manifest.backupFile)
      if (!existsSync(backupPath) || !lstatSync(backupPath).isFile()) continue
      sets.push({ backupPath, manifestPath, manifest })
    } catch {
      // Malformed or incomplete sets are never trusted and never auto-deleted.
    }
  }
  return sets.sort((a, b) => {
    const byDate = Date.parse(b.manifest.createdAt) - Date.parse(a.manifest.createdAt)
    return byDate || b.manifestPath.localeCompare(a.manifestPath)
  })
}

function validateKeep(keep: number): void {
  if (!Number.isSafeInteger(keep) || keep < 1 || keep > 3650) {
    throw new Error('Backup retention keep must be an integer between 1 and 3650')
  }
}

function pruneOperationalBackups(backupDir: string, keep: number): BackupSet[] {
  validateKeep(keep)
  const sets = readBackupSets(backupDir)
  const retainedFiles = new Set(sets.slice(0, keep).map((set) => set.manifest.backupFile))
  const removed: BackupSet[] = []
  for (const set of sets.slice(keep)) {
    rmSync(set.manifestPath, { force: true })
    if (!retainedFiles.has(set.manifest.backupFile)) rmSync(set.backupPath, { force: true })
    removed.push(set)
  }
  if (removed.length > 0) syncDirectory(backupDir)
  return removed
}

export function createOperationalBackup(
  options: CreateOperationalBackupOptions,
): CreateOperationalBackupResult {
  const dbPath = path.resolve(options.dbPath)
  const backupDir = path.resolve(options.backupDir)
  const keep = options.keep ?? 7
  validateKeep(keep)

  if (!existsSync(dbPath) || !lstatSync(dbPath).isFile()) {
    throw new Error(`Cannot backup missing or non-file database: ${dbPath}`)
  }
  mkdirSync(backupDir, { recursive: true, mode: 0o700 })
  chmodSync(backupDir, 0o700)

  const createdAt = (options.now ?? new Date()).toISOString()
  const timestamp = createdAt.replace(/[:.]/g, '-')
  const id = `${timestamp}-${randomUUID()}`
  const backupFile = `midor-backup-${id}.sqlite3`
  const manifestFile = `midor-backup-${id}.manifest.json`
  const backupPath = path.join(backupDir, backupFile)
  const manifestPath = path.join(backupDir, manifestFile)
  const tempBackupPath = `${backupPath}.tmp-${process.pid}`

  const source = new BetterSqlite3(dbPath, { fileMustExist: true })
  try {
    source.pragma('busy_timeout = 5000')
    source.exec(`VACUUM INTO ${quoteSqliteString(tempBackupPath)}`)
  } finally {
    source.close()
  }

  try {
    if (!existsSync(tempBackupPath) || statSync(tempBackupPath).size <= 0) {
      throw new Error('Operational backup snapshot is missing or empty')
    }
    chmodSync(tempBackupPath, 0o600)
    const schemaVersion = assertIntegrityAndSchema(tempBackupPath)
    const bytes = statSync(tempBackupPath).size
    const sha256 = fileSha256(tempBackupPath)
    syncFile(tempBackupPath)
    renameSync(tempBackupPath, backupPath)
    syncDirectory(backupDir)

    const manifest: BackupManifest = {
      manifestVersion: MANIFEST_VERSION,
      createdAt,
      sourceFile: path.basename(dbPath),
      backupFile,
      bytes,
      sha256,
      integrityCheck: 'ok',
      schemaVersion,
    }
    writeJsonAtomic(manifestPath, manifest)
    const removed = pruneOperationalBackups(backupDir, keep)
    return { backupPath, manifestPath, manifest, removed }
  } catch (error) {
    rmSync(tempBackupPath, { force: true })
    rmSync(backupPath, { force: true })
    rmSync(manifestPath, { force: true })
    throw error
  }
}

export function restoreOperationalBackup(
  options: RestoreOperationalBackupOptions,
): RestoreOperationalBackupResult {
  if (options.confirmAppStopped !== true) {
    throw new Error('Restore requires confirmAppStopped=true after fully stopping Midor')
  }

  const dbPath = path.resolve(options.dbPath)
  const manifestPath = path.resolve(options.manifestPath)
  if (!existsSync(manifestPath) || !lstatSync(manifestPath).isFile()) {
    throw new Error(`Backup manifest is missing or not a file: ${manifestPath}`)
  }
  const manifest = parseManifest(manifestPath)
  if (path.basename(dbPath) !== manifest.sourceFile) {
    throw new Error(
      `Backup belongs to a different database filename (${manifest.sourceFile}); target is ${path.basename(dbPath)}`,
    )
  }

  const backupPath = path.join(path.dirname(manifestPath), manifest.backupFile)
  if (!existsSync(backupPath) || !lstatSync(backupPath).isFile()) {
    throw new Error(`Backup snapshot is missing or not a file: ${backupPath}`)
  }
  const actualBytes = statSync(backupPath).size
  if (actualBytes !== manifest.bytes) {
    throw new Error(`Backup size mismatch: manifest=${manifest.bytes}, actual=${actualBytes}`)
  }
  const actualSha256 = fileSha256(backupPath)
  if (actualSha256 !== manifest.sha256) {
    throw new Error('Backup checksum mismatch; live database was not changed')
  }
  const schemaVersion = assertIntegrityAndSchema(backupPath)
  if (schemaVersion !== manifest.schemaVersion) {
    throw new Error(
      `Backup schema mismatch: manifest=${manifest.schemaVersion}, snapshot=${schemaVersion}`,
    )
  }

  mkdirSync(path.dirname(dbPath), { recursive: true, mode: 0o700 })
  const candidatePath = path.join(
    path.dirname(dbPath),
    `.${path.basename(dbPath)}.restore-${process.pid}-${randomUUID()}.tmp`,
  )
  copyFileSync(backupPath, candidatePath)
  try {
    chmodSync(candidatePath, 0o600)
    syncFile(candidatePath)
    const candidateSchema = assertIntegrityAndSchema(candidatePath)
    if (candidateSchema !== manifest.schemaVersion || fileSha256(candidatePath) !== manifest.sha256) {
      throw new Error('Restore candidate verification failed; live database was not changed')
    }

    // All validation completes before the first mutation of the live database.
    // Midor must remain stopped until this rename and sidecar cleanup finish.
    renameSync(candidatePath, dbPath)
    chmodSync(dbPath, 0o600)
    rmSync(`${dbPath}-wal`, { force: true })
    rmSync(`${dbPath}-shm`, { force: true })
    syncDirectory(path.dirname(dbPath))
  } finally {
    rmSync(candidatePath, { force: true })
  }

  return {
    dbPath,
    manifestPath,
    sha256: manifest.sha256,
    bytes: manifest.bytes,
    schemaVersion: manifest.schemaVersion,
  }
}
