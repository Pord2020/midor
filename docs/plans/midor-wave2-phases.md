# Plan reanudable — Midor oleada 2

**Rama:** `grok/midor-learning-x-mcp-20260811`  
**HEAD baseline:** `68e5106` (6 commits oleada 1)  
**Checkout:** `/Users/witi/.codex/worktrees/midor-grok-20260811`  
**Fecha:** 2026-08-11  
**Límites:** sin push, sin deploy, sin secrets, solo datos sintéticos.

## Cómo reanudar

1. `cd /Users/witi/.codex/worktrees/midor-grok-20260811 && git status`
2. Leer sección **Estado**
3. Continuar primera fase no DONE
4. Por fase: implementar → tests sintéticos → commit local

## Clasificación post-auditoría (baseline oleada 1)

| Capacidad | Estado | Notas |
|-----------|--------|-------|
| Centro `/learn` hub | **Parcial** | Meta básica + rutas; falta onboarding rico, edición de pasos, propósito/horizonte |
| Rutas versionadas | **Implementada** | familyKey + supersede; concurrent lock débil |
| Validadores | **Implementada** | empty/missing/cycle; falta prereq-break en edits |
| Progreso evidencia | **Parcial** | lesson/quiz; falta reflexión, difficulty, SRS integrado en unidad |
| Para hoy | **Parcial** | due cards + continue; no carga por minutos |
| OS Taxonomy | **Parcial** | adapter light; sin layers completos ni fixtures locales |
| Semanario | **Parcial** | ediciones + vault; falta periódico editorial completo + 3 semanas synth |
| MCP midor | **Parcial** | tools core; falta taxonomy provenance tool + paginación uniforme |
| X OAuth PKCE | **Parcial / no verificada real** | fixtures OK; OAuth interactivo bloqueado |
| X backfill/sync | **Parcial** | jobs + 429; falta contract HTTP server exhaustivo + UI honesta |
| E2E browser + Axe | **No verificada** | scripts existen; sin DB temporal + server |
| Bookmarks X cuenta real | **N/A** | sin autorización |

## Estado oleada 2

| Fase | Estado | Evidencia |
|------|--------|-----------|
| 0 Auditoría + lint + plan | DONE | plan, ADR-006, lint require, ignore generated |
| 1 Onboarding y meta | DONE | goal fields, create_goal_and_path, UI |
| 2 Experiencia diaria | DONE | today budget, unit, progress reflect/quiz |
| 3 OS Taxonomy profunda | DONE | layers, fixtures, contract tests |
| 4 Semanario periódico | DONE | secciones editoriales, 3 semanas synth |
| 5 X operable sin creds | DONE | 401/403/5xx/resume, UI honesta, manual JSON |
| 6 MCP útil | DONE | list paths, taxonomy provenance, health safe |
| 7 E2E/a11y/seguridad | PARTIAL | wave2 synth + playwright smoke script; axe opcional |
| 8 Cierre docs + commits | DONE | QA wave2 + release candidate |

## Baseline ejecutado (pre-edición)

```
npm run test:unit        → 25 pass
npm run test:learning    → 7 pass
npm run mcp:self-test    → ok
npm run mcp:smoke        → ok
eslint scripts/synth/learning-flow.test.ts → 1 error require()
```

## Commits planeados

1. `chore/docs: wave2 plan, decisions, lint fix`
2. `feat(learn): onboarding, path edit, concurrent build, daily depth`
3. `feat(taxonomy): layers adapter, fixtures, contract tests`
4. `feat(weekly): newspaper sections, 3-week archive, versioning`
5. `feat(x): contract HTTP server, resume, honest UI status`
6. `feat(mcp): tools paths/reviews/taxonomy/health hardening`
7. `test(e2e): temp DB flows + axe gates`
8. `docs: wave2 QA + release candidate`
