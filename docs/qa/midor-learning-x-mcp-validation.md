# Validación: Midor Learning + Semanario + MCP + X

**Fecha:** 2026-08-11  
**Rama:** `grok/midor-learning-x-mcp-20260811`  
**Base:** 0.1.7 `2e083df`  
**Checkout:** `/Users/witi/.codex/worktrees/midor-grok-20260811`

## 1. Qué quedó implementado

| Área | Entrega |
|------|---------|
| Centro `/learn` | Hub con meta, rutas, Para hoy, repaso SRS, OS taxonomy status |
| Rutas versionadas | `LearningGoal/Path/Step/Enrollment/Progress/Attempt/Event` |
| Validadores | ciclos, refs, vacío, stale generating |
| Export vault | `wiki/learning/paths/{family}-v{n}.md` |
| OS Taxonomy | adaptador RO + SHA-256 + hints `pending_review` |
| Semanario | `WeeklyEdition/Article/ReadingState` + vault `wiki/semanario/…` + archivo UI |
| MCP midor | stdio, tools `midor_*`, scripts install, deprecación Siftly |
| X OAuth PKCE | start/callback/status/disconnect + import 7d/60d + manual JSON + 410 cookies |
| Docs | specs, architecture, plan, ops (MCP/X/WEEKLY), release candidate |

## 2. Recorridos realmente probados

| Prueba | Resultado |
|--------|-----------|
| `npm run test:unit` (25 tests) | PASS |
| `npx tsx --test scripts/synth/learning-flow.test.ts` | PASS — 32 nodos, 5 dominios, ruta ≥3, lección+quiz, card review, resume step, 2 ediciones + reading state, markdown vault |
| `lib/x/bookmarks-api.test.ts` — paginación, cutoff, 429 resume, refresh merge | PASS |
| `lib/mcp/safe-path.test.ts` + `mcp:self-test` + `mcp:smoke` (search+read vault) | PASS |
| `npx tsc --noEmit` | PASS |
| ESLint acotado (learn/digest/x/mcp/weekly) | PASS |
| `npm run build` | PASS — rutas `/learn`, `/learn/paths/[pathId]`, APIs x-oauth |
| `codex mcp list` / `claude mcp list` | Clientes disponibles; midor **no** instalado globalmente (instalación documentada y reversible). Codex aún lista legacy `siftly`. |
| Playwright `/learn` + `/digest` | Script `tests/learn-weekly.spec.ts` añadido; ejecución E2E depende de servidor local + DB dev (no forzada aquí sin dev.db). |
| OAuth X cuenta real | **No ejecutado** — requiere app Developer + auth interactiva |
| Backfill real 7d/60d | **No ejecutado** — sin tokens |

### Evidencia separada

| Categoría | Items |
|-----------|--------|
| **Implementado y probado** | Schema aditivo + libs + UI + unit/integration sintéticos + build + tsc + lint + MCP path safety + X fixtures API |
| **Preparado, no probado con cuenta real** | OAuth connect, import 7d/60d live, cost real |
| **Bloqueado por credenciales/autorización** | X Developer App, créditos API, OAuth interactivo usuario |
| **Pendiente humano** | Aprobar app X, Client ID, créditos, `codex mcp add midor`, `claude mcp add midor`, QA visual Axe en browser |

## 3. Requiere configuración humana

1. Portal X → app OAuth 2.0, callback, scopes.
2. Settings → Client ID/secret → Conectar X.
3. Créditos API X si el plan lo exige.
4. Instalar MCP midor en Codex/Claude (docs/ops/MCP.md).
5. `MIDOR_OS_TAXONOMY_PATH` si Currículo Chile no está en la ruta default.

## 4. Conteos backfill real

**N/A** — no hubo import real de la cuenta del usuario.

## 5. Limitaciones y riesgos

- `prisma db push` schema-engine falla en este entorno; se usa `prisma/schema.full.sql` + migration aditiva SQL para bootstrap de tests.
- Generación de currículum/artículos con IA sigue dependiendo del proveedor configurado; fallbacks deterministas cubren fixtures.
- MCP no se añadió al config global del usuario (evita mutar entorno compartido sin pedirlo).
- Axe completo y Playwright E2E con servidor no se ejecutaron de punta a punta en esta sesión.
- Compat SQLite compound `createMany skipDuplicates` no soportado → omitido.

## 6. Commits y status

Ver `git log` / `git status` al cierre de la misión en la rama aislada. **Sin push.**

## 7. Cómo reanudar si se acaba la cuota

```bash
cd /Users/witi/.codex/worktrees/midor-grok-20260811
git status
# Leer docs/plans/midor-learning-x-mcp-phases.md
npm run test:unit
npx tsx --test scripts/synth/learning-flow.test.ts
npx tsc --noEmit
npm run build
# Pendiente: OAuth real, playwright con dev server, mcp add
```
