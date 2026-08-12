#!/usr/bin/env bash
# Reversible launcher for Midor MCP (stdio).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
if [[ -z "${MIDOR_DB_PATH:-}" && -n "${DATABASE_URL:-}" ]]; then
  export MIDOR_DB_PATH="${DATABASE_URL#file:}"
fi
if [[ -z "${MIDOR_DB_PATH:-}" ]]; then
  case "$(uname -s)" in
    Darwin) export MIDOR_DB_PATH="${HOME}/Library/Application Support/studio.midor.desktop/midor.db" ;;
    *) export MIDOR_DB_PATH="${XDG_DATA_HOME:-${HOME}/.local/share}/studio.midor.desktop/midor.db" ;;
  esac
fi
# MIDOR_VAULT_PATH must be set by the user for vault confirmation reads
cd "$ROOT"
exec npx tsx scripts/mcp/midor-mcp.ts
