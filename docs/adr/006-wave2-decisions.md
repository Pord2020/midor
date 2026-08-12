# ADR-006 — Decisiones oleada 2 (Learning / Taxonomy / Weekly / X / MCP)

**Estado:** aceptado  
**Fecha:** 2026-08-11  
**Contexto:** Completar experiencia de aprendizaje coherente sin rediseñar desde cero.

## Decisiones

### D1 — Meta de aprendizaje extendida (sin romper schema 1)

Campos nuevos aditivos en `LearningGoal`: `purpose`, `horizonDays`, `sourceMode`, `freeTextQuery`.  
Se conservan `seedIdsJson` / `level` / `minutesPerDay`. Migración aditiva SQL + `schema.full.sql`.

### D2 — Edición de ruta pre-inicio

- `draft` / `ready` sin actividad de evidencia → se pueden reordenar / quitar / reemplazar pasos en la misma versión.
- Si hay intentos o `evidenceScore > 0` → regenerar crea **nueva versión** (familyKey) y no toca progreso vN.
- Validar prerequisitos: no permitir que un paso con arista `hard` quede antes que su fundamento cuando ambos están en la ruta.

### D3 — Idempotencia concurrente de build

`familyKey` estable = hash de `sorted(seedIds) + level + goalId`.  
Si existe path `generating` o `ready` con misma familyKey y no `force`, se reutiliza.  
No se crean dos v1 idénticos en carrera (SQLite unique + re-check).

### D4 — Capas OS Taxonomy

Se respetan capas del manifest BNC:

| Layer | Uso en Midor |
|-------|----------------|
| official-curriculum | orden estructural permitido |
| official-assessment | **nunca** como prerequisito de ruta |
| derived-progression | hints `pending_review` |
| derived-alignment | solo explicación, no DAG |
| pedagogical-design | sugerencias pedagógicas |
| human-review | estado visible |

Fixtures locales en `tests/fixtures/os-taxonomy/` — las pruebas no dependen del worktree externo.

### D5 — Semanario como periódico

Secciones fijas: `portada`, `panorama`, `ideas_conectadas`, `explicacion_profunda`, `debate`, `que_practicar`, `archivo`.  
Provenance: `source` | `synthesis` | `recommendation`. Sin IA → fallback determinista + flag `degraded: true`.

### D6 — X sin credenciales reales

Contract tests con servidor HTTP en proceso. UI: estados `connected` / `partial` / `error` / `cancelled`; nunca “sincronizado” si job ≠ `done` con errors=0 o si status es error/paused.

### D7 — MCP read-only

Sin tools de escritura destructiva. Health no expone rutas absolutas de usuario en modo `safe` (solo basename + flags).

### D8 — ESLint

- Fix `require()` en synth test vía `createRequire` o dynamic import.
- Ignore **estrecho** solo de `app/generated/**` (Prisma client generado). No desactivar reglas en `lib/` ni `app/` fuente.

## Consecuencias

- Schema aditivo: aplicar `prisma/migrations/20260811000001_wave2/*` o re-bootstrap con `schema.full.sql`.
- Producto sigue siendo candidate; no “listo para producción” sin OAuth real + E2E browser + migración sobre copia de DB real.
