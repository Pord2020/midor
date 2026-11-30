/**
 * Next.js server boot hook — runs once in the Node runtime.
 * 1) SQLite schema migrator (0.1.7 → 0.1.8) with backup/recovery
 * 2) Copy-verify-delete migration of legacy credentials out of SQLite
 *
 * Skip schema migrate with MIDOR_SKIP_MIGRATE=1 (tests / special boots).
 */
export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    try {
      // Remove legacy credentials from SQLite before any migration snapshot is
      // created. The copy→verify→delete migration fails closed on persistence.
      const { bootstrapDesktopSecrets } = await import('./lib/desktop-secrets')
      await bootstrapDesktopSecrets()

      const { ensureDatabaseMigrated } = await import('./lib/db/migrator')
      const report = await ensureDatabaseMigrated({ silent: false })
      if (report && report.status !== 'already_target' && report.status !== 'noop') {
        console.info(
          `[instrumentation] db migrate status=${report.status} ${report.fromVersion}→${report.toVersion}`,
        )
      }

      const { resolveDbPath } = await import('./lib/db/migrator')
      const { scheduleAutomaticBackups } = await import('./lib/db/backup-scheduler')
      const path = await import('node:path')
      const dbPath = resolveDbPath()
      scheduleAutomaticBackups({
        dbPath,
        backupDir: path.join(process.env.MIDOR_APP_DATA ?? path.dirname(dbPath), 'backups'),
        keep: 14,
      })
    } catch (e) {
      console.error(`[instrumentation] startup safety failed: ${e instanceof Error ? e.name : 'unknown'}`)
      // Do not crash the whole process in dev if DB is locked; rethrow in production desktop
      if (process.env.MIDOR_DESKTOP === '1' || process.env.NODE_ENV === 'production') {
        throw e
      }
    }

  }
}
