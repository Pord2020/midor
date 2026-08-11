# Candidate — Midor oleada 2 (learning depth)

**Sobre:** learning-system-v1 / 0.1.7  
**Rama:** `grok/midor-learning-x-mcp-20260811`  
**No publicar** sin OAuth X real, E2E browser+Axe completo, migración sobre copia de DB real e instalación MCP en clientes reales.

## Highlights

1. Onboarding de meta (propósito, horizonte, texto libre / bookmarks / hebra Taxonomy).
2. Edición de ruta pre-evidencia; regeneración versionada; build concurrente idempotente.
3. Unidades con recuperación, aplicación, reflexión y feedback explicativo.
4. Para hoy con presupuesto de minutos y cola de atrasos.
5. OS Taxonomy v2: capas, fixtures locales, assessment nunca como prereq.
6. Semanario como periódico (secciones editoriales, 3 semanas sintéticas, fallback sin IA).
7. X: contract tests 401/403/429/5xx/resume; UI honesta; import manual JSON.
8. MCP: list paths, taxonomy provenance, health sin rutas sensibles.

## Migración

```sql
-- prisma/migrations/20260811000001_wave2_learning_depth/migration.sql
-- o bootstrap: prisma/schema.full.sql
```

## No es “listo para producción”

Falta: cuenta X real, créditos API, Playwright E2E con DB temp unificada en CI, Axe package, MCP instalado en Codex/Claude del usuario.
