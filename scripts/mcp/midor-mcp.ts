#!/usr/bin/env npx tsx
/**
 * Midor MCP entrypoint (stdio).
 *
 *   MIDOR_DB_PATH=... MIDOR_VAULT_PATH=... npx tsx scripts/mcp/midor-mcp.ts
 *
 * Legacy: mcp-server.ts still exists as Siftly-era; prefer this entry for product "midor".
 */
import { startMidorMcpStdio } from '../../lib/mcp/server'

startMidorMcpStdio().catch((err) => {
  console.error('[midor-mcp]', err instanceof Error ? err.message : err)
  process.exit(1)
})
