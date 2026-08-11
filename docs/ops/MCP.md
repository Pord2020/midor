# MCP Midor — operaciones

## Qué es

Servidor MCP **midor** (stdio, solo lectura por defecto) para que Codex y Claude consulten el Second Brain: nodos, relaciones, rutas de aprendizaje, repaso y Semanario.

El entrypoint legacy `mcp-server.ts` (marca Siftly) queda deprecado; no usar el nombre Siftly en producto.

## Variables

| Variable | Descripción |
|----------|-------------|
| `MIDOR_DB_PATH` | Ruta absoluta al SQLite (preferida) |
| `DATABASE_URL` | Alternativa `file:…` |
| `MIDOR_VAULT_PATH` | Vault Markdown (lectura segura, allowlist) |

## Arranque local

```bash
cd /path/to/midor-studio
MIDOR_DB_PATH="$(pwd)/prisma/dev.db" \
MIDOR_VAULT_PATH="/path/to/Second Brain" \
npx tsx scripts/mcp/midor-mcp.ts
```

Self-test (sin cliente):

```bash
MIDOR_DB_PATH=… npm run mcp:self-test
```

## Herramientas (solo lectura)

- `midor_health` — self-test (sin secretos; basenames opcionales con `verbose`)
- `midor_get_context` — orientación del brain
- `midor_search_nodes` — búsqueda parametrizada / FTS (límite ≤30)
- `midor_read_node` — metadata + vault confirm
- `midor_get_related` — prereqs / wikilinks
- `midor_list_learning_paths` — listado paginado de rutas
- `midor_get_learning_path` — ruta + progreso
- `midor_get_due_learning` — due + continuar
- `midor_list_weeklies` / `midor_read_weekly`
- `midor_taxonomy_provenance` — capas, checksum, política (SIMCE/PAES ≠ prereq)
- `midor_find_for_project`

No hay tools de escritura destructiva en esta oleada.

## Instalación Codex (sintaxis real)

Detectada con `codex mcp --help` (CLI Codex):

```bash
# Listar servidores
codex mcp list

# Añadir servidor stdio (ajusta rutas)
codex mcp add midor -- npx tsx /ABS/PATH/midor-studio/scripts/mcp/midor-mcp.ts

# Con env (si la CLI lo soporta vía wrapper):
# crear un script shell reversible:
```

Script reversible recomendado `scripts/mcp/run-midor.sh`:

```bash
#!/usr/bin/env bash
set -euo pipefail
export MIDOR_DB_PATH="${MIDOR_DB_PATH:-$HOME/Library/Application Support/studio.midor.desktop/midor.db}"
export MIDOR_VAULT_PATH="${MIDOR_VAULT_PATH:-$HOME/Documents/Midor/Second Brain}"
exec npx tsx "$(dirname "$0")/midor-mcp.ts"
```

```bash
chmod +x scripts/mcp/run-midor.sh
codex mcp add midor -- /ABS/PATH/midor-studio/scripts/mcp/run-midor.sh
# quitar:
codex mcp remove midor
```

Si tu versión de Codex usa otro subcomando, confía en `codex mcp --help` local.

## Instalación Claude Code (sintaxis real)

Detectada con `claude mcp --help`:

```bash
claude mcp list
claude mcp add midor -- npx tsx /ABS/PATH/midor-studio/scripts/mcp/midor-mcp.ts
# o con scope usuario:
claude mcp add --scope user midor -- /ABS/PATH/midor-studio/scripts/mcp/run-midor.sh
claude mcp remove midor
```

## Seguridad

- Solo lectura; no hay tools de escritura en v1.
- SQL parametrizado (sin concatenar input en la estructura SQL).
- Path traversal bloqueado hacia fuera del vault.
- Errores sin volcar secretos.
- Límites de filas y tamaño de cuerpo.

## Migración desde `siftly`

1. Añadir servidor `midor` como arriba.
2. Quitar config `siftly` apuntando a `mcp-server.ts`.
3. El archivo legacy puede permanecer en el repo con warning de deprecación.
