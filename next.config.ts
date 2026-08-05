import type { NextConfig } from 'next'

/**
 * MIDOR_DESKTOP=1 (npm run build:desktop) → output standalone
 * para empaquetar el servidor Next dentro del .app / .dmg de Tauri.
 */
const isDesktop = process.env.MIDOR_DESKTOP === '1'

const nextConfig: NextConfig = {
  ...(isDesktop ? { output: 'standalone' as const } : {}),
  // Native / CJS packages used by document capture (do not bundle into Turbopack graph)
  serverExternalPackages: ['pdf-parse', 'unpdf', 'mammoth', 'better-sqlite3'],
  // The development SQLite file is never part of the desktop runtime. Exclude
  // its journal/WAL sidecars from Next tracing so a concurrent local server
  // cannot make a release build fail while copying a transient file.
  outputFileTracingExcludes: {
    '*': ['./prisma/dev.db', './prisma/dev.db-*', './prisma/*.db-*'],
  },
  // Enable server boot hook (instrumentation.ts → desktop secrets migrate)
  experimental: {
    // keep empty; instrumentation is stable in Next 16 via instrumentation.ts
  },
  turbopack: {
    root: __dirname,
  },
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: '*.twimg.com',
      },
    ],
  },
}

export default nextConfig
