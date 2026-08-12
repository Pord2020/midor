#!/usr/bin/env npx tsx
/**
 * Compatibility entrypoint for older local MCP configurations.
 * It exposes exactly the current read-only Midor server.
 */
import { startMidorMcpStdio } from './lib/mcp/server'

startMidorMcpStdio().catch((error) => {
  console.error(error instanceof Error ? error.message : 'No se pudo iniciar Midor MCP')
  process.exit(1)
})
