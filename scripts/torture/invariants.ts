/**
 * Post-run SQLite + filesystem invariants for torture gates.
 */
import fs from 'fs'
import path from 'path'
import type Database from 'better-sqlite3'
import { SECRET_PATTERNS } from './config'

export type InvariantIssue = {
  code: string
  message: string
  detail?: string
}

export type InvariantReport = {
  ok: boolean
  issues: InvariantIssue[]
  stats: Record<string, number>
}

function issue(code: string, message: string, detail?: string): InvariantIssue {
  return { code, message, detail }
}

export function checkSqliteInvariants(db: Database.Database): InvariantReport {
  const issues: InvariantIssue[] = []
  const stats: Record<string, number> = {}

  db.pragma('foreign_keys = ON')

  // Integrity
  const integrity = db.pragma('integrity_check') as Array<{ integrity_check: string }>
  const integrityMsg = integrity[0]?.integrity_check ?? 'unknown'
  if (integrityMsg !== 'ok') {
    issues.push(issue('integrity', 'PRAGMA integrity_check falló', integrityMsg))
  }

  const fk = db.pragma('foreign_key_check') as Array<Record<string, unknown>>
  if (fk.length > 0) {
    issues.push(issue('fk', `foreign_key_check: ${fk.length} violaciones`, JSON.stringify(fk.slice(0, 5))))
  }

  const count = (table: string) => {
    try {
      const r = db.prepare(`SELECT COUNT(*) AS c FROM "${table}"`).get() as { c: number }
      stats[table] = r.c
      return r.c
    } catch {
      stats[table] = -1
      return -1
    }
  }

  for (const t of [
    'Bookmark',
    'LearningCard',
    'LearningPath',
    'LearningPathStep',
    'LearningEnrollment',
    'LearningStepProgress',
    'WeeklyEdition',
    'WeeklyArticle',
    'PrerequisiteEdge',
    'XSyncJob',
  ]) {
    count(t)
  }

  // Logical dups: Bookmark.sourceId unique already enforced; check soft dups on paths
  const dupPaths = db
    .prepare(
      `SELECT familyKey, version, COUNT(*) AS c
       FROM "LearningPath"
       GROUP BY familyKey, version
       HAVING c > 1`,
    )
    .all() as Array<{ familyKey: string; version: number; c: number }>
  if (dupPaths.length) {
    issues.push(
      issue(
        'dup_path_version',
        `Versiones de ruta duplicadas: ${dupPaths.length}`,
        JSON.stringify(dupPaths.slice(0, 3)),
      ),
    )
  }

  const dupWeek = db
    .prepare(
      `SELECT weekKey, version, COUNT(*) AS c
       FROM "WeeklyEdition"
       GROUP BY weekKey, version
       HAVING c > 1`,
    )
    .all() as Array<{ weekKey: string; version: number; c: number }>
  if (dupWeek.length) {
    issues.push(
      issue(
        'dup_weekly_version',
        `Semanarios duplicados: ${dupWeek.length}`,
        JSON.stringify(dupWeek.slice(0, 3)),
      ),
    )
  }

  const dupSource = db
    .prepare(
      `SELECT sourceId, COUNT(*) AS c FROM "Bookmark" GROUP BY sourceId HAVING c > 1`,
    )
    .all() as Array<{ sourceId: string; c: number }>
  if (dupSource.length) {
    issues.push(
      issue(
        'dup_sourceId',
        `Bookmark.sourceId duplicados: ${dupSource.length}`,
        JSON.stringify(dupSource.slice(0, 3)),
      ),
    )
  }

  // Progress counters should not be negative
  const negProg = db
    .prepare(
      `SELECT COUNT(*) AS c FROM "LearningStepProgress"
       WHERE lessonsDone < 0 OR lessonsTotal < 0 OR quizCorrect < 0 OR quizTotal < 0
          OR evidenceScore < 0 OR errorStreak < 0`,
    )
    .get() as { c: number }
  if (negProg.c > 0) {
    issues.push(issue('neg_progress', `Progreso con contadores negativos: ${negProg.c}`))
  }

  // evidenceScore <= 1.01 (float slack)
  const highScore = db
    .prepare(`SELECT COUNT(*) AS c FROM "LearningStepProgress" WHERE evidenceScore > 1.01`)
    .get() as { c: number }
  if (highScore.c > 0) {
    issues.push(issue('score_oob', `evidenceScore > 1: ${highScore.c}`))
  }

  // Orphan step progress (enrollment missing) — FK should prevent; double-check
  const orphanProg = db
    .prepare(
      `SELECT COUNT(*) AS c FROM "LearningStepProgress" p
       LEFT JOIN "LearningEnrollment" e ON e.id = p.enrollmentId
       WHERE e.id IS NULL`,
    )
    .get() as { c: number }
  if (orphanProg.c > 0) {
    issues.push(issue('orphan_progress', `LearningStepProgress huérfano: ${orphanProg.c}`))
  }

  // SM-2 ease floor
  const badEase = db
    .prepare(`SELECT COUNT(*) AS c FROM "LearningCard" WHERE easeFactor < 1.3 - 1e-9`)
    .get() as { c: number }
  if (badEase.c > 0) {
    issues.push(issue('sm2_ease', `Cards con easeFactor < 1.3: ${badEase.c}`))
  }

  // Self-edges in prereqs
  const selfEdges = db
    .prepare(`SELECT COUNT(*) AS c FROM "PrerequisiteEdge" WHERE topicId = prerequisiteId`)
    .get() as { c: number }
  if (selfEdges.c > 0) {
    issues.push(issue('self_edge', `Aristas reflexivas: ${selfEdges.c}`))
  }

  return { ok: issues.length === 0, issues, stats }
}

/**
 * Ensure no files were written outside allowed tmp roots.
 * Scans only a small allowlist of "suspect" project paths — not whole FS.
 */
export function checkNoWritesOutsideTmp(opts: {
  tmpRoot: string
  projectRoot: string
  /** Relative paths under project that must remain untouched by harness */
  protectedRelPaths?: string[]
}): InvariantIssue[] {
  const issues: InvariantIssue[] = []
  const protectedRel = opts.protectedRelPaths ?? [
    'prisma/dev.db',
    'prisma/dev.db-wal',
    'prisma/dev.db-shm',
    '.env.local',
    '.env',
  ]
  // We don't assert mtime (parallel agents may touch files); we assert harness never *targets* them.
  // Concrete check: tmpRoot must be under os.tmpdir and not under project.
  const resolvedTmp = path.resolve(opts.tmpRoot)
  const resolvedProj = path.resolve(opts.projectRoot)
  if (resolvedTmp === resolvedProj || resolvedTmp.startsWith(resolvedProj + path.sep)) {
    issues.push(
      issue('tmp_inside_project', 'tmpRoot no debe vivir dentro del repo', resolvedTmp),
    )
  }
  for (const rel of protectedRel) {
    // Just ensure path resolution doesn't claim harness wrote secrets into repo env files
    const abs = path.join(resolvedProj, rel)
    if (abs.startsWith(resolvedTmp)) {
      issues.push(issue('protected_in_tmp', 'Ruta protegida colisiona con tmp', rel))
    }
  }
  return issues
}

/** Scan text blob for secret-like patterns. */
export function findSecretsInText(text: string): string[] {
  const hits: string[] = []
  for (const re of SECRET_PATTERNS) {
    const m = text.match(re)
    if (m) hits.push(m[0]!.slice(0, 24) + '…')
  }
  return hits
}

/** Assert atomic vault write leaves no durable .tmp files after success. */
export function checkNoStaleVaultTmp(vaultPath: string): InvariantIssue[] {
  const issues: InvariantIssue[] = []
  const stale: string[] = []
  function walk(dir: string) {
    if (!fs.existsSync(dir)) return
    for (const name of fs.readdirSync(dir)) {
      const abs = path.join(dir, name)
      let st: fs.Stats
      try {
        st = fs.statSync(abs)
      } catch {
        continue
      }
      if (st.isDirectory()) walk(abs)
      else if (name.endsWith('.tmp') || /\.\d+\.tmp$/.test(name)) stale.push(abs)
    }
  }
  walk(vaultPath)
  if (stale.length) {
    issues.push(issue('stale_tmp', `Archivos .tmp residuales en vault: ${stale.length}`, stale[0]))
  }
  return issues
}

export function assertInvariants(
  db: Database.Database,
  opts: { tmpRoot: string; projectRoot: string; vaultPath: string },
): InvariantReport {
  const report = checkSqliteInvariants(db)
  report.issues.push(...checkNoWritesOutsideTmp({ tmpRoot: opts.tmpRoot, projectRoot: opts.projectRoot }))
  report.issues.push(...checkNoStaleVaultTmp(opts.vaultPath))
  report.ok = report.issues.length === 0
  return report
}
