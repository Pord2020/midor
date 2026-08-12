# Candidate release notes — Midor Learning System

**Candidate:** learning-system-v1 (sobre 0.1.7)  
**Rama:** `grok/midor-learning-x-mcp-20260811`  
**No publicar** hasta OAuth X real + QA visual + decisión de producto.

## Highlights

1. **Centro de Aprendizaje** (`/learn`) — metas, rutas versionadas, evidencia de avance, Para hoy, repaso.
2. **Semanario durable** — ediciones, artículos, archivo, Markdown en vault.
3. **MCP midor** — lectura del Second Brain para Codex/Claude.
4. **X OAuth 2.0 PKCE** — API oficial de bookmarks; cookies GraphQL deprecadas (410).

## Migración

- Schema aditivo: aplicar `prisma/migrations/20260811000000_learning_weekly_x/migration.sql` o regenerar desde `prisma/schema.prisma`.
- Bootstrap completo de DB vacía: `prisma/schema.full.sql`.
- Tokens X en secrets desktop, no en vault.

## Checklist pre-release

- [ ] OAuth interactivo + import 7d observable
- [ ] Playwright learn+digest desktop/móvil + Axe
- [ ] MCP añadido y tools/list en Codex y Claude
- [ ] Migración sobre copia de DB 0.1.7 real (no producción)
- [ ] Changelog de producto en español

## Breaking

- `/api/import/live/sync` → **410** (replacement OAuth).
- `/learn` ya no redirige al Feed.
