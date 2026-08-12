# Ejemplo local — Claude Code MCP midor (no tocar config global sin pedirlo)

```bash
# Wrapper reversible
cat > /tmp/midor-mcp-wrapper.sh <<'EOF'
#!/usr/bin/env bash
set -euo pipefail
ROOT="/ABS/PATH/midor-studio"
export MIDOR_DB_PATH="${MIDOR_DB_PATH:-/ABS/PATH/test-or-app-data/midor.db}"
export MIDOR_VAULT_PATH="${MIDOR_VAULT_PATH:-$ROOT/vault}"
cd "$ROOT"
exec npx tsx scripts/mcp/midor-mcp.ts
EOF
chmod +x /tmp/midor-mcp-wrapper.sh

# Añadir scope local del proyecto si tu Claude lo soporta
claude mcp add midor-test -s local -- /tmp/midor-mcp-wrapper.sh

claude mcp list

# Quitar
claude mcp remove midor-test
```

Smoke local sin modificar la configuración de Codex/Claude:

```bash
npm run mcp:self-test
npm run mcp:smoke
```
