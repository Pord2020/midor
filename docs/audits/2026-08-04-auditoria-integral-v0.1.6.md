# Auditoría integral de Midor Studio 0.1.6

Fecha: 2026-08-04  
Alcance: código de `studio`, API local, SQLite de auditoría, integración OpenAI-compatible, empaquetado Tauri, E2E/API/estrés y plan de QA.

## Dictamen ejecutivo

Midor Studio está funcional como aplicación local y sus flujos principales cargan. La versión fuente es 0.1.6, pero el índice de dependencias todavía reportaba 0.1.4 y la aplicación instalada en `/Applications` era un artefacto independiente más antiguo; por eso la validación debe hacerse sobre el build generado desde este directorio, no sobre una instalación previa.

El principal fallo operativo era de configuración: `.env.local` definía un gateway OpenAI-compatible, pero `aiProvider=xai` en SQLite ganaba y el modelo usado por la aplicación no era el definido por `MIDOR_LLM_*`. Eso quedó corregido. La comprobación real del gateway devolvió 21 modelos: GLM-5.1 y DeepSeek-V4-Pro/Flash responden; GLM-5.2 agotó 90 segundos; MiniMax-M2.7 y GLM-4.7 no tienen canal disponible; MiniMax-M3 responde pero tardó aproximadamente 65 segundos en una prueba mínima.

El sistema ahora mantiene GLM-5.1 como principal y `DeepSeek-V4-Flash` como fallback explícito ante error de disponibilidad. El fallback queda en configuración local y no se aplica silenciosamente a otros despliegues.

## Arquitectura y conexiones auditadas

```text
Second Brain (Markdown)
        │ indexVault / parseNote / FTS5 / WikiLink / prerequisites
        ▼
SQLite + Prisma + BetterSQLite3 ──► API Next.js ──► UI App Router
        │                                  │
        ├─ capture URL / file ─────────────┘
        ├─ learning / digest / search ──► AI client
        └─ collections / exports / media

AI client ──► Anthropic CLI/SDK | OpenAI/Codex | xAI | gateway HCNSEC
Tauri ──► Next standalone + Node sidecar + SQLite + app-data secrets.env
```

Se revisaron rutas de captura, sync, bookmarks/nodos, búsqueda/Ask, feed, grafo, rutas/Universo, aprendizaje, colecciones/share, exportaciones, media/link-preview, X/YouTube/GitHub, settings y updater.

## Evidencia ejecutada

| Control | Resultado |
| --- | --- |
| TypeScript (`npx tsc --noEmit`) | PASS |
| Build producción (`npx next build`) | PASS; Next reconoce `ƒ Proxy (Middleware)` |
| Unitarias (`npm run test:unit`) | 11/11 PASS |
| Lint scoped | 0 errores; 0 warnings |
| E2E/API/estrés Playwright con copia temporal de SQLite | 45 PASS / 3 SKIP justificados por vault de prueba vacío (48 casos) |
| Stress smoke | 20 lecturas concurrentes, 0 respuestas 4xx/5xx |
| `ytvault` (`.venv/bin/pytest -q`) | 16/16 PASS; 4 warnings de Python 3.9/LibreSSL/deprecación |
| Catálogo HCNSEC | HTTP 200, 21 IDs |
| Contrato GLM-5.1 / DeepSeek-V4-Pro | HTTP 200, `choices[0].message.content` presente |
| SSE Ask | HTTP 200, status + heartbeat cada 10 s + cierre controlado al timeout |
| `npm audit --omit=dev` | 0 vulnerabilidades después del upgrade controlado |

El navegador integrado de Codex no tenía una ruta disponible en esta sesión. La validación de navegación se hizo con Playwright Chromium; la inspección visual/manual en navegador real queda como gate pendiente.

### Prueba real del gateway HCNSEC

| Modelo | Resultado observado |
| --- | --- |
| `glm-5.1` | HTTP 200; contrato OpenAI validado; latencia observada ~4–24 s en probes cortos |
| `DeepSeek-V4-Pro` | HTTP 200; contrato OpenAI válido; ~1,6 s en probe corto |
| `DeepSeek-V4-Flash` | HTTP 200; latencia observada ~4–11 s en probes cortos |
| `MiniMax-M3` | HTTP 200, pero ~65 s; no recomendado para Ask interactivo |
| `MiniMax-M2.7` | HTTP 503 `model_not_found` / sin canal disponible |
| `glm-5.2` | listado, pero agotó 90 s en el probe; no se considera operativo para producción |

El catálogo consultado expuso 21 IDs. Esto confirma que “aparece listado” y “tiene canal operativo” son estados distintos. El script reproducible es `npm run llm:probe` y nunca imprime la API key ni el cuerpo de las respuestas.

La latencia del gateway no es un SLA: en una repetición con límite de 32 tokens, GLM-5.1 respondió HTTP 200 pero consumió el presupuesto en razonamiento y dejó `content` vacío. La aplicación debe tratar como inválida una completion 200 sin contenido útil y ofrecer fallback/error accionable.

## Reparaciones aplicadas

- `MIDOR_LLM_PROVIDER`, `MIDOR_LLM_BASE_URL`, `MIDOR_LLM_API_KEY` y `MIDOR_LLM_MODEL` pasan a tener precedencia explícita sobre una fila SQLite antigua de proveedor.
- `MIDOR_LLM_FALLBACK_MODEL` permite recuperación controlada ante `model_not_found`/“no available channel”.
- Una respuesta HTTP 200 sin `message.content` útil ya no se presenta como éxito vacío: el cliente intenta el fallback una vez y Ask muestra una instrucción accionable.
- El cliente OpenAI-compatible usa timeout y un retry limitado; Ask añade timeout, `AbortSignal`, heartbeat SSE, cierre tolerante a desconexiones y mensaje funcional al usuario.
- El Ask reduce el corpus y el límite de salida por defecto para no enviar una carga innecesariamente grande al modelo.
- El sync no purga nodos ni reconstruye wikilinks si la lectura del vault fue parcial; conserva `needsSync=1` y el último sync válido.
- Los contadores de métricas usan incremento SQL atómico para evitar pérdida por concurrencia.
- Exportación a Obsidian valida el vault permitido y convierte `sourceId` en slug antes de construir rutas.
- Link preview y media proxy validan DNS/hosts y siguen redirects manualmente; se bloquean destinos privados/no permitidos.
- La autenticación Basic es obligatoria para hosts no locales, salvo opt-in explícito; los forwarded headers no evaden rate limits sin `MIDOR_TRUST_PROXY=1`.
- Importación de documentos evita sobrescrituras del mismo día y sanea títulos/nombres de archivo.
- Ingesta legacy usa `getActiveModel()` en vez de un modelo Claude hardcodeado incompatible con HCNSEC.
- Rutas de resumen, búsqueda e imágenes usan la key del proveedor activo, incluyendo xAI.
- Tests antiguos de `topTags/topTools`, Queue y Duplicates se alinearon con el contrato actual: tendencias usan `topDomains/hotConcepts`; APIs legacy devuelven 410 con replacement.
- El build de escritorio ya no encapsula automáticamente una key encontrada en `.env.local`; el seed requiere `MIDOR_BUNDLE_XAI_KEY` explícita. Se eliminaron los dos `seed-secrets.env` generados localmente.

## Hallazgos pendientes y prioridad

### P0 — credencial expuesta

La key compartida en la conversación y cualquier key que haya estado dentro de un DMG/`seed-secrets.env` debe revocarse y regenerarse. El código ya no empaqueta automáticamente credenciales locales, pero no puede invalidar una key que el proveedor ya haya visto.

### P1 — latencia del gateway/Ask

Los probes mínimos de HCNSEC son buenos para GLM-5.1 y DeepSeek-V4-Flash, pero el prompt completo de Ask puede superar 90 s. La UX ya no queda colgada y muestra un mensaje accionable, pero para producción conviene añadir un modo “rápido” que use menos nodos/tokens o un modelo de baja latencia. MiniMax-M3 no es adecuado para el camino interactivo medido.

### P1 — dependencias

Resuelto para 0.1.7 en una rama controlada: Next/eslint-config-next quedaron en 16.3.0, el SDK MCP en 1.30.0, las dependencias transitivas fueron actualizadas y se eliminó `xlsx`/ExcelJS del runtime. La captura XLSX usa ahora un parser OOXML acotado sobre JSZip, que solo lee partes `xl/*`, ignora relaciones externas y no incorpora el advisory sin fix de `xlsx` ni la cadena vulnerable de ExcelJS. La regresión de TypeScript, lint, unitarias, E2E, estrés, build y Tauri sigue siendo gate obligatorio antes de publicar.

### P1 — calidad del índice

En la copia de auditoría había 2.080 nodos, 10.583 wikilinks y 6.601 enlaces sin resolver. También aparecían variantes no canónicas de áreas. No se modificó el vault automáticamente: se necesita una migración dry-run que agrupe slugs, proponga aliases y solo escriba después de aprobación.

### P2 — mantenimiento

- Convención `proxy.ts` ya aplicada para Next 16; mantenerla alineada con futuras actualizaciones.
- Migrar la base desde `prisma db push` a migraciones versionadas para releases multiusuario.
- Separar métricas de producto de endpoints públicos y añadir retención/observabilidad.
- Añadir health check que muestre proveedor efectivo, modelo, latencia, timeout y último error sin mostrar secrets.

## Mejoras de producto/UX propuestas

1. **Onboarding de conexión**: prueba real de una completion corta, modelo efectivo, endpoint y latencia; distinguir “catalogado”, “con canal” y “respuesta válida”.
2. **Ask rápido/profundo**: selector visible de coste/latencia, botón Cancelar, progreso por fase y fallback informado.
3. **Sync seguro**: dry-run con archivos nuevos/modificados/eliminados, errores por archivo y botón “reintentar solo fallidos”.
4. **Salud del conocimiento**: panel de wikilinks rotos, áreas fuera de taxonomía, nodos huérfanos y duplicados con acciones reversibles.
5. **Captura confiable**: idempotencia por URL/hash, historial de jobs, reintento y estado de proveedor para YouTube/X/documentos.
6. **Exportaciones**: vista previa, conteo, destino validado, confirmación y registro de último export.
7. **Accesibilidad/uso diario**: foco de teclado, labels consistentes, estados vacíos guiados, error recovery y feedback visual de latencia.

## Criterio de salida recomendado

Para publicar 0.1.7: revocar cualquier key expuesta fuera del repositorio, completar QA manual visual, probar el DMG recién generado en un Mac limpio, validar un sync parcial controlado, confirmar una completion real desde Settings y repetir E2E sobre la build instalada.
