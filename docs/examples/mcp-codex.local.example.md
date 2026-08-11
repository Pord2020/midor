# Ejemplo local — Codex MCP midor (no instalar globalmente sin pedirlo)

```bash
# Desde el checkout Midor
chmod +x scripts/mcp/run-midor.sh

# Añadir solo en tu entorno de prueba (reversible)
codex mcp add midor-test -- \
  env MIDOR_DB_PATH="$(pwd)/prisma/dev.db" \
      MIDOR_VAULT_PATH="$(pwd)/vault" \
  -- npx tsx "$(pwd)/scripts/mcp/midor-mcp.ts"

codex mcp list
# Probar tools/list vía tu flujo Codex habitual

# Quitar
codex mcp remove midor-test
```

Variables seguras: no pongas tokens X ni secretos en el comando MCP.
