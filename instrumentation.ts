/**
 * Next.js server boot hook — runs once in the Node runtime.
 * Migrates env / secrets.env API keys into the Setting table so desktop
 * keeps working after reboots without .env.local.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { bootstrapDesktopSecrets } = await import('./lib/desktop-secrets')
    await bootstrapDesktopSecrets()
  }
}
