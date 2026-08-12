/**
 * Next.js server boot hook — runs once in the Node runtime.
 * 1) SQLite schema migrator (0.1.7 → 0.1.8) with backup/recovery
 * 2) Desktop env / secrets.env API keys → Setting table
 *
 * Skip schema migrate with MIDOR_SKIP_MIGRATE=1 (tests / special boots).
 */
export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    try {
      const { ensureDatabaseMigrated } = await import('./lib/db/migrator')
      const report = await ensureDatabaseMigrated({ silent: false })
      if (report && report.status !== 'already_target' && report.status !== 'noop') {
        console.info(
          `[instrumentation] db migrate status=${report.status} ${report.fromVersion}→${report.toVersion}`,
        )
      }
    } catch (e) {
      console.error('[instrumentation] database migration failed:', e)
      // Do not crash the whole process in dev if DB is locked; rethrow in production desktop
      if (process.env.MIDOR_DESKTOP === '1' || process.env.NODE_ENV === 'production') {
        throw e
      }
    }

    const { bootstrapDesktopSecrets } = await import('./lib/desktop-secrets')
    await bootstrapDesktopSecrets()
  }
}
