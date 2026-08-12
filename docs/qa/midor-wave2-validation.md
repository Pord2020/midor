# Validación oleada 2 — Midor Learning profundo + X + MCP

**Fecha:** 2026-08-11  
**Rama:** `grok/midor-learning-x-mcp-20260811`  
**Checkout:** `/Users/witi/.codex/worktrees/midor-grok-20260811`  
**Base oleada 1:** `68e5106`

## 1. Recorridos realmente ejecutados

| Prueba | Resultado |
|--------|-----------|
| `npm run test:unit` | PASS (incl. taxonomy fixtures + X 401/403/5xx/resume) |
| `npm run test:learning` | PASS (validators + learning-flow + wave2-flow) |
| `npm run test:wave2` | PASS — meta→ruta→edit lock→quiz/reflect→regenerate vN+1; 3 ediciones Semanario; taxonomy |
| `npm run mcp:self-test` | PASS |
| `npm run mcp:smoke` | PASS (initialize/tools/search/read) |
| `npx tsc --noEmit` | PASS |
| ESLint fuentes wave2 | 0 errors (warnings preexistentes/vendor fuera de alcance) |
| `npm run build` | (ver cierre de sesión) |
| Playwright `/learn` + axe package | Script `tests/wave2-e2e.spec.ts`; requiere dev server local |
| OAuth X cuenta real | **No ejecutado** |
| Backfill real 7d/60d | **No ejecutado** |
| Bookmarks importados cuenta usuario | **N/A** |

## 2. Evidencia por capacidad

| Capacidad | Estado | Evidencia |
|----------|--------|-----------|
| Onboarding meta (nivel, minutos, horizonte, propósito, free text/bookmarks/taxonomy) | Implementada (sintético) | UI `/learn` + `create_goal_and_path` + wave2 test |
| Edición de pasos pre-evidencia | Implementada | `applyPathEdits` + UI path detail |
| Concurrent build idempotente | Implementada | `stableFamilyKey` + wave2 Promise.all |
| Regenerar versión sin borrar progreso | Implementada | regenerate → superseded + enrollments v1 |
| Para hoy con presupuesto minutos | Implementada | `getTodayQueue` |
| Unidad (explicación/fuente/recuperación/aplicación/reflexión/quiz) | Implementada | `getUnitView` + UI path |
| Reforzamiento por error streak | Implementada | progress quiz feedback |
| OS Taxonomy layers + fixtures | Implementada | `tests/fixtures/os-taxonomy` + adapter tests |
| Assessment ≠ prereq | Implementada | policy + explainFoundation |
| Semanario periódico + 3 semanas | Implementada | fallback determinista + wave2 W30–W32 |
| X contract errors + resume | Implementada | bookmarks-api tests |
| UI X honesta | Implementada | no “sincronizado” si job falló/parcial |
| MCP list paths + taxonomy provenance | Implementada | server tools |
| E2E browser punta a punta con DB temp | **Parcial** | synth integration sí; browser depende de server |
| Axe zero critical/serious | **Parcial** | checks estructurales + axe opcional si paquete instalado |

## 3. Defectos encontrados y corregidos

1. Lint `require()` en `learning-flow.test.ts` → `createRequire`.
2. ESLint recorría Prisma generado → ignore estrecho `app/generated/**`.
3. Layer fixture assessment-mappings duplicada → solo `derived-alignment`.
4. TS `degraded` en draft AI weekly → tipo de retorno alineado.
5. Navegación `window.location` en `/learn` → `router.push`.

## 4. Defectos abiertos

1. OAuth X real / créditos API — bloqueado por humano.
2. Playwright E2E con servidor + DB temporal unificado — script listo, no forzado en CI sin server.
3. `@axe-core/playwright` no es dependencia fija — axe opcional.
4. `prisma db push` schema-engine sigue flaky; bootstrap SQL + migraciones aditivas.
5. Hebra Taxonomy no mapea automáticamente OA→bookmarks del vault (requiere material propio).

## 5. Seguridad (revisión estática)

| Tema | Estado |
|------|--------|
| OAuth state/PKCE | Implementado oleada 1; sin cambio destructivo |
| Tokens X | desktop secrets / no vault |
| SSRF import X | baseUrl inyectable solo en tests; prod api.x.com |
| Path traversal MCP/vault | safeVaultRead + tests |
| Health MCP | no expone rutas absolutas por defecto |

## 6. Sin push / deploy / config global

Confirmado en informe final de cierre.
