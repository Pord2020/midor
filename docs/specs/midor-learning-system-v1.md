# Spec: Midor Learning System v1

**Versión:** 1.0
**Fecha:** 2026-08-11
**Rama:** `grok/midor-learning-x-mcp-20260811`
**Base:** 0.1.7 (`2e083df`)

## 1. Problema

Midor acumula conocimiento del Second Brain (vault Markdown + índice SQLite) pero el aprendizaje activo está fragmentado:

| Capacidad | Estado auditado (0.1.7) |
|-----------|-------------------------|
| Feed de estudio | Funcional — tarjetas/cola de estudio |
| Paths 2D / Universo 3D | Funcional — grafo de prereqs, panel de ruta |
| `/learn` | **Inaccesible** — redirige a `/feed` |
| `/learn/[bookmarkId]` | Parcial — currículum por nodo (lecciones/ejercicios/quiz/tutor) |
| Digest `/digest` | Parcial — solo última edición, portada breve, sin archivo |
| MCP `mcp-server.ts` | Legacy 0.1.7 — solo bookmarks; reemplazado en 0.1.8 |
| Sync X | **Inseguro/frágil** — cookies `auth_token`/`ct0` + GraphQL interno |
| Currículo Chile | Externo, solo lectura — no integrado |

El producto se percibe como “guardar y consultar notas”, no como sistema de aprendizaje vivo.

## 2. Objetivos

1. **Centro de Aprendizaje** en `/learn`: meta → ruta → unidades → evidencia de avance → repaso → tutor.
2. **Semanario durable**: ediciones semanales con artículos completos, archivo y copia Markdown en vault.
3. **MCP Midor**: servidor stdio de lectura para Codex/Claude sobre vault + índice + aprendizaje + semanario.
4. **X oficial**: OAuth 2.0 PKCE + API bookmarks; deprecar cookies; fallback de importación manual.

## 3. No objetivos (v1)

- Multi-usuario / cuentas compartidas.
- Embeddings / búsqueda vectorial (ADR-005).
- Borrar o reescribir notas del vault real del usuario.
- Scraping autenticado de X o uso de cookies del navegador.
- Copiar el dataset completo de Currículo Chile al repo.
- Publicar release, push o deploy.

## 4. Historias de usuario (P0)

### Aprendizaje

1. Como aprendiz, elijo meta, nivel y tiempo disponible y obtengo una ruta con ≥3 unidades ordenadas.
2. Abro una unidad con objetivos, lecciones, ejercicios, quiz y fuentes originales.
3. Completo una lección, respondo un quiz y veo explicación; el progreso se mide por evidencia, no por “página vista”.
4. Veo “Para hoy” con repaso SRS + continuación de rutas y reanudo tras reiniciar el servidor.
5. Pregunto al tutor de la ruta; cita nodos disponibles y admite falta de evidencia.

### Semanario

6. Genero una edición semanal con secciones y artículos completos ligados a fuentes.
7. Navego el archivo, abro dos ediciones, marco leído/guardar para después.
8. La edición sobrevive a reindexar SQLite porque su Markdown está en el vault.

### MCP

9. Desde Codex/Claude listo herramientas `midor_*` y ejecuto búsqueda + lectura contra vault sintético.

### X

10. Conecto X vía OAuth PKCE (simulado en tests); importo ventana 7/60 días con fixtures; desconecto sin dejar tokens en SQLite.

## 5. Prioridades

### P0 (esta misión)

- `/learn` como hub cohesionado (sin eliminar Feed/Paths).
- Modelos aditivos de ruta/progreso/intentos/eventos.
- Export de estructura de ruta al vault; progreso en SQLite (ADR-002).
- Generación idempotente/versionada; validadores de ciclos y rutas vacías.
- Aristas IA con provenance + `pending_review`.
- Adaptador OS Taxonomy (Currículo Chile) versionado, SHA-256, solo lectura.
- Semanario con artículos, archivo, vault `wiki/semanario/YYYY/YYYY-Www.md`.
- MCP midor read-only + docs/scripts de instalación.
- OAuth X PKCE + import oficial + fixtures; deprecar cookies en UI.

### P1

- Coincidencias semánticas nodo↔OA con confianza y revisión.
- Enriquecimiento IA por lotes post-import X.
- Ask del tutor con streaming SSE.
- Métricas de dominio por concepto.

### P2

- Colaboración multi-dispositivo de progreso.
- Ediciones colaborativas del Semanario.
- Tools MCP de escritura con opt-in.

## 6. Métricas de éxito

| Métrica | Umbral v1 |
|---------|-----------|
| Ruta generada con ≥3 pasos válidos | 100% en fixtures sintéticos |
| Progreso reanudable post-restart | PASS |
| Edición Semanario con fuentes ligadas | ≥1 afirmación → ≥1 nodo existente |
| MCP search + read | PASS en vault sintético |
| Import X fixtures 7d/60d + dedupe + 429 resume | PASS |
| Secretos trackeados en git | 0 |
| Axe críticos/serios en `/learn` | 0 |

## 7. Criterios de aceptación (resumen)

Ver `docs/qa/midor-learning-x-mcp-validation.md`. No se declara éxito por build/HTTP 200 solo.

## 8. Mapa de capacidades (auditoría código 0.1.7)

| Ruta / API | Capacidad | Clasificación |
|------------|-----------|---------------|
| `/feed` | Cola de estudio | Funcional |
| `/paths`, `/paths/universe` | Grafo + Universo 3D | Funcional |
| `/learn` | Redirect a feed | Legacy / inaccesible |
| `/learn/[bookmarkId]` | Currículum por nodo | Parcial |
| `LearningCard` + SM-2 | SRS | Funcional (API; UI débil) |
| `PrerequisiteEdge` | Prereqs | Funcional |
| `/digest` | Última edición | Parcial |
| `mcp-server.ts` | Alias al servidor Midor actual | Compatibilidad sin tools legacy |
| `/api/import/live` | Sync cookies X | Deprecar |
| Settings X OAuth fields | Solo client id/secret | Preparado, sin flujo |

## 9. Evidencia separada

| Categoría | Contenido |
|-----------|-----------|
| Implementado y probado | Ver informe QA |
| Preparado no probado con cuenta real | OAuth X real, créditos API X |
| Bloqueado por credenciales | App X Developer, OAuth interactivo |
| Pendiente humano | Aprobar app X, configurar Client ID, créditos |
