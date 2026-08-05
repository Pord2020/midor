# Midor Studio — contexto de stack (para agentes)

> Ancla de adaptación. Los agentes en `.claude/agents/` son copias del kit genérico
> (`/Users/witi/Agentes -`) con este contexto inyectado. **No reescriben** la filosofía del rol.

## Producto

**Midor Studio** — interfaz web del **Second Brain** (vault Obsidian).

- **Root app:** `/Users/witi/Documents/Midor/studio`
- **Vault SSOT:** `/Users/witi/Documents/Midor/Second Brain` (Markdown, patrón LLM Wiki Karpathy)
- **URL local:** `https://midor.localhost` (Portless; `npm run dev`) — si el proxy está en 1355: `https://midor.localhost:1355`
- **Sin proxy (tests):** `http://localhost:3000` (`npm run dev:direct`)
- **Config:** `portless.json` `{ "name": "midor" }`
- **Índice local:** SQLite `prisma/dev.db` (caché de búsqueda/grafo/aprendizaje; **no** es la fuente de verdad)

## Vocabulario canónico (UI)

| Preferir | Evitar en UX |
|----------|----------------|
| nodo, fuente, concepto, entidad, dominio | bookmark, tweet (salvo origen X real) |
| Capturar | Importar bookmarks del navegador |
| Preguntar | Búsqueda IA separada |
| Feed de estudio | flashcards como producto principal |
| Semanario | “digest de 298 bookmarks” |

## Stack técnico detectado

| Capa | Tecnología |
|------|------------|
| Framework | **Next.js 16** (App Router), **React 19**, **TypeScript** |
| Estilos | **Tailwind CSS v4**, lucide-react, radix-ui |
| Datos | **Prisma 7** + **SQLite** (`better-sqlite3`, adapter Prisma) |
| Grafo UI | **@xyflow/react** |
| IA | Proveedor configurable: gateway OpenAI-compatible, xAI o Anthropic SDK |
| Full-text | FTS5 (`lib/fts.ts`) |
| Legacy | restos de Siftly (X import, mindmap, categorize pipeline) |

## Arquitectura real (no forzar hexagonal)

```
app/                 # rutas UI + app/api/* (Route Handlers)
components/          # UI React
lib/                 # lógica de negocio / integración (indexer, AI, learning, digest…)
prisma/              # schema SQLite (Bookmark genérico + LearningCard + PrerequisiteEdge + WikiLink…)
.claude/agents/      # roles de auditoría/implementación
../Second Brain/     # raw/ + wiki/ (SSOT conocimiento)
```

- **No** hay capas domain/application/infrastructure separadas al estilo ports & adapters.
- El modelo Prisma `Bookmark` es un **nodo genérico** (vault + legacy X).
- Dependencias: UI → API → lib → Prisma / vault filesystem / APIs externas.

**Hexagonal reviewer:** evaluar integridad conceptual (separación UI/API/lib, no lógica de negocio en componentes) **sin exigir** carpetas hexagonal. Si el patrón no aplica, reportarlo y puntuar adaptado.

## Módulos de producto (estado actual)

| Ruta | Función |
|------|---------|
| `/ask` | Preguntar al cerebro (RAG + proveedor activo) |
| `/feed` | Feed de estudio (timeline, no flashcards) |
| `/paths` | Rutas de aprendizaje + prerequisitos |
| `/graph` | Grafo wikilinks del vault |
| `/bookmarks` | Explorar nodos |
| `/collections` | Colecciones de recursos |
| `/digest` | Semanario estilo periódico |
| `/trending` | Tendencias por dominios/autores reales |
| `/import` | Capturar: sync vault + inputs URL |
| `/settings` | Proveedor/modelo IA + vault path |

## Flujos críticos a auditar

1. **Capturar → Sync vault → índice** (`/import`, `POST /api/sync/vault`, `lib/vault-indexer.ts`)
2. **Preguntar** (`/ask`, `POST /api/ask`)
3. **Feed / profundizar** (`/feed` → paths/ask)
4. **Rutas + grafo** (`/paths`, `/graph`, `lib/learning.ts`)
5. **Semanario** (`/digest`, `lib/digest.ts`)
6. **URL ingest** (`POST /api/ingest/url`)

## Calidad y convenciones

- TypeScript estricto del proyecto Next.
- No commitear `.env.local` ni `*.db`.
- Service worker: desactivado (Siftly SW causaba hydration stale).
- Idioma de producto y de reportes de auditoría: **español**.

## Backlog / docs

- Sin gestor OpenProject/Jira formal en el repo.
- Estado de producto: `README.md`, este archivo, `docs/audits/`.
- Vault docs: `../Second Brain/README.md`, `GOAL.md`, `SPRINT-PLAN.md`, `CLAUDE.md`.
