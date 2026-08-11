#!/usr/bin/env bash
# Reversible launcher for Midor MCP (stdio).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
export MIDOR_DB_PATH="${MIDOR_DB_PATH:-${DATABASE_URL#file:}}"
if [[ -z "${MIDOR_DB_PATH:-}" || "${MIDOR_DB_PATH}" == "${DATABASE_URL:-}" ]]; then
  export MIDOR_DB_PATH="${ROOT}/prisma/dev.db"
fi
# MIDOR_VAULT_PATH must be set by the user for vault confirmation reads
cd "$ROOT"
exec npx tsx scripts/mcp/midor-mcp.ts
