# Arquitectura: Midor Learning + Semanario + MCP + X

**Versión:** 1.0 · **Fecha:** 2026-08-11 · **Base:** 0.1.7

## 1. Principios

1. **Vault = SSOT** del conocimiento (ADR-002). SQLite = índice + estado operativo (SRS, progreso, tokens de sesión OAuth state, jobs).
2. **Cambios de esquema aditivos** y compatibles con datos 0.1.7.
3. **No borrar notas del vault** desde la app.
4. **Secretos** en `secrets.env` / llavero de escritorio, nunca en Setting en claro para tokens de usuario de X (access/refresh).
5. **IA con provenance**: aristas y generados versionados; estados `pending_review` / `ready` / `error` / `superseded`.

## 2. Componentes

```text
┌─────────────────────────────────────────────────────────────┐
│ UI App Router                                                │
│  /learn (hub)  /learn/paths/[id]  /learn/[bookmarkId]       │
│  /digest (archivo)  /import  /settings                      │
│  Feed · Paths · Universo (intactos)                         │
└───────────────┬─────────────────────────────────────────────┘
                │ route handlers (dynamic, no cache por defecto)
┌───────────────▼─────────────────────────────────────────────┐
│ lib/                                                         │
│  learning/  weekly/  x/  mcp/  os-taxonomy/                  │
│  ai-client · vault-indexer · desktop-secrets · fts          │
└───┬─────────────┬──────────────┬──────────────┬─────────────┘
    │             │              │              │
 SQLite        Vault FS      X API v2       Currículo Chile
 (índice+ops)  (SSOT md)     (OAuth PKCE)   (RO + SHA-256)
    │
 MCP midor (stdio) ──► Codex / Claude
```

## 3. Almacenamiento

### 3.1 SQLite (aditivo)

| Modelo | Rol |
|--------|-----|
| `LearningGoal` | Meta del usuario (qué, nivel, minutos/día) |
| `LearningPath` | Ruta versionada (estructura durable exportable) |
| `LearningPathStep` | Paso ordenado → nodo/currículum + razón/fuente |
| `LearningEnrollment` | Inscripción + cursor de reanudación |
| `LearningStepProgress` | Evidencia por paso (lección/quiz/ejercicio) |
| `LearningAttempt` | Intentos de evaluación |
| `LearningEvent` | Telemetría de aprendizaje (sin PII externa) |
| `WeeklyEdition` | Edición semanal + checksum + vaultPath |
| `WeeklyArticle` | Artículo con secciones, fuentes, provenance |
| `WeeklyReadingState` | leído / guardar para después |
| `XSyncJob` | Jobs de import (7d/60d) + progreso |
| `PrerequisiteEdge` extendido | campos opcionales de provenance/status |

Progreso SRS sigue en `LearningCard` (solo SQLite).

### 3.2 Vault

| Path | Contenido |
|------|-----------|
| `wiki/learning/paths/{pathId}-v{n}.md` | Estructura de ruta exportada |
| `wiki/learning/taxonomy.json` | Grafo prereqs (existente) |
| `wiki/semanario/YYYY/YYYY-Www.md` | Edición del Semanario (atómico) |
| `raw/x/...` | Fuentes X importadas (pipeline existente) |

### 3.3 Secretos X

| Clave | Dónde |
|-------|--------|
| `X_OAUTH_CLIENT_ID` | `secrets.env` o env de proceso |
| `X_OAUTH_CLIENT_SECRET` | `secrets.env` o env de proceso |
| `X_ACCESS_TOKEN` / `X_REFRESH_TOKEN` | **solo** secrets.env / keychain abstraction |
| OAuth `state` + PKCE verifier | SQLite temporal con TTL; no contiene tokens reutilizables |

## 4. Flujos

### 4.1 Crear ruta de aprendizaje

1. UI POST `/api/learn/goals` → goal.
2. POST `/api/learn/paths` con seedIds + nivel + minutos.
3. `buildPathFromSeeds`: prereqs locales + OS taxonomy (sugerencias) + validadores.
4. Opcional: generar currículum por paso (reutiliza `LearningCurriculum`).
5. Export Markdown al vault; enrollment con `resumeStepOrder=1`.
6. Job de generación: `status=generating` → `ready|error`; timeout limpia eternos.

### 4.2 Semanario

1. POST `/api/digest` con `weekKey` (ISO week) o defaults.
2. Selección por relevancia/novedad/diversidad (no solo `updatedAt`).
3. Artículos con claims ligados a `bookmarkId`s; checksum SHA-256 del payload.
4. Write atómico al vault; upsert SQLite por `(weekKey, version)`.

### 4.3 MCP

- Transporte stdio, `MIDOR_DB_PATH` + `MIDOR_VAULT_PATH`.
- Tools `midor_*` con SQL parametrizado y path allowlist.
- Alias de migración: binario legacy `siftly` no es nombre de producto.

### 4.4 X OAuth + import

1. `GET /api/import/x-oauth/start` → redirect authorize con PKCE S256 + state.
2. Callback intercambia code; guarda tokens en secrets store.
3. Import: `GET /2/users/:id/bookmarks` paginado; corte por fecha; rate limit 429 con backoff.
4. Idempotencia por `sourceId` (tweet id) + URL canónica.
5. Deprecar UI de cookies; endpoints legacy responden 410 con replacement.

## 5. Errores y resiliencia

| Caso | Comportamiento |
|------|----------------|
| JSON IA inválido | `status=error`, no borrar progreso, mensaje accionable |
| Timeout generación | job expira; no `generating` eterno (>15 min → error) |
| Ciclo en ruta | validador rechaza antes de persistir |
| Ruta vacía | 400 |
| 429 X | reintento con `Retry-After` / backoff; job reanudable |
| Token vencido | refresh; si falla → estado `error` + re-auth |
| Path traversal vault | deny + log sin secretos |

## 6. Seguridad

- Route handlers dinámicos; sin cache de datos de usuario.
- Tokens X nunca al navegador ni a Markdown.
- CSRF state en OAuth; callback exacto.
- MCP: solo lectura por defecto; sin concatenación SQL de input.
- Vault allowlist (`resolveAllowedVaultPath`).

## 7. Costos

| Recurso | Notas |
|---------|-------|
| LLM (rutas, semanario, cards) | Modelo activo (preferir Grok/xAI); tokens por generación |
| X Bookmarks API | ~US$0,001 / Owned Read (estimación UI; enlazar docs oficiales) |
| Rate limit X | 180 req / 15 min / user |

## 8. Decisiones

| ID | Decisión |
|----|----------|
| D1 | Reutilizar `LearningCurriculum*` por unidad; no duplicar lecciones en path steps |
| D2 | `LearningPath` versionada; regeneración crea v+1, no pisa avance de enrollment |
| D3 | OS taxonomy como adaptador externo RO; snapshot opcional con provenance |
| D4 | Digest legacy JSON se mantiene legible; nuevas ediciones usan `WeeklyEdition` |
| D5 | MCP renombrado a `midor`; entrypoint legacy puede reexportar con warning |
| D6 | Cookies X deprecadas; import manual JSON/archivo como fallback sin scraping |

## 9. Next.js 16

Docs locales consultadas: route handlers, cookies, data-security, caching.  
Handlers de aprendizaje/digest/X usan `dynamic = 'force-dynamic'` y `runtime = 'nodejs'` cuando tocan FS/DB/IA.
