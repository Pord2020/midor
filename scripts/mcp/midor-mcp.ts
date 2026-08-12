#!/usr/bin/env npx tsx
/**
 * Midor MCP entrypoint (stdio).
 *
 *   MIDOR_DB_PATH=... MIDOR_VAULT_PATH=... npx tsx scripts/mcp/midor-mcp.ts
 *
 * mcp-server.ts is only a compatibility alias to this same read-only server.
 */
import { startMidorMcpStdio } from '../../lib/mcp/server'

startMidorMcpStdio().catch((err) => {
  console.error('[midor-mcp]', err instanceof Error ? err.message : err)
  process.exit(1)
})
