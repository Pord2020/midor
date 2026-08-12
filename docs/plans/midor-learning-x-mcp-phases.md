# Plan reanudable: Midor Learning + Semanario + MCP + X

**Rama:** `grok/midor-learning-x-mcp-20260811`  
**Base:** `origin/main` @ `2e083df` (0.1.7)  
**Checkout:** `/Users/witi/.codex/worktrees/midor-grok-20260811`  
**No push / no deploy / no vault real.**

## Cómo reanudar

1. `cd /Users/witi/.codex/worktrees/midor-grok-20260811`
2. `git status` y leer esta sección “Estado”
3. Continuar la primera fase no marcada DONE
4. Cada fase: implementar → tests sintéticos → commit local pequeño

### Estado

| Fase | Estado | Commit esperado |
|------|--------|-----------------|
| 0 Auditoría + docs | DONE | docs + plan |
| 1 Centro aprendizaje | DONE | schema + /learn + APIs |
| 2 Semanario | DONE | weekly + /digest archivo |
| 3 MCP | DONE | midor stdio + ops |
| 4 X OAuth | DONE (fixtures; real pendiente humano) | oauth + 410 cookies |
| 5 QA + release notes | DONE (gates locales) | validation docs |

---

## Fase 0 — DONE cuando

- [x] Spec en `docs/specs/midor-learning-system-v1.md`
- [x] Arquitectura en `docs/architecture/midor-learning-x-mcp.md`
- [x] Este plan
- [ ] Commit local (tras resto de fase 0 si aplica)

## Fase 1 — Centro de aprendizaje

### Entregables

- Schema aditivo: Goal, Path, PathStep, Enrollment, StepProgress, Attempt, Event
- Extensión provenance en PrerequisiteEdge (campos opcionales)
- `lib/learning/goal.ts`, `path-builder.ts`, `progress.ts`, `validators.ts`, `today.ts`
- `lib/os-taxonomy/` adaptador SHA-256 + snapshot
- UI `/learn` hub + `/learn/paths/[pathId]`
- APIs `/api/learn/goals`, `/api/learn/paths`, `/api/learn/progress`, `/api/learn/today`
- Conservar `/learn/[bookmarkId]` y Feed/Paths
- Tests unitarios + recorrido sintético

### Pruebas de cierre

- Prisma migrate/push sobre DB temporal
- Crear meta → ruta ≥3 pasos → lección → quiz → cards → review → restart → resume
- Ciclo / JSON inválido / timeout no corrompen

## Fase 2 — Semanario

### Entregables

- `WeeklyEdition`, `WeeklyArticle`, `WeeklyReadingState`
- `lib/weekly/` generación, selección, vault write, checksum
- UI archivo + detalle de edición
- API list/get/generate/reading-state
- Vault path `wiki/semanario/YYYY/YYYY-Www.md`

### Pruebas

- Vault sintético ≥30 fuentes / 5 dominios
- Afirmaciones con fuentes; reindex no pierde Markdown
- Dos ediciones + estado de lectura

## Fase 3 — MCP

### Entregables

- `lib/mcp/server.ts` + entry `scripts/mcp/midor-mcp.ts`
- Tools `midor_*` listados en la misión
- Docs `docs/ops/MCP.md` con sintaxis real de `codex mcp` / `claude mcp`
- Health/self-test
- Compat warning legacy siftly

### Pruebas

- Protocolo tools/list + search + read
- Cliente local disponible (Codex y/o Claude)

## Fase 4 — X

### Entregables

- OAuth PKCE start/callback/disconnect/status
- Client API bookmarks oficial
- Jobs 7d / 60d, estimación, cancelación
- Deprecar cookies en UI (410 en live sync o banner)
- Import manual archivo
- Fixtures contractuales
- `docs/ops/X-INTEGRATION.md`

### Pruebas

- Fixtures paginados, 429, refresh simulado
- UI con OAuth mock
- Real: solo con auth interactiva humana

## Fase 5 — Cierre

- `docs/qa/midor-learning-x-mcp-validation.md`
- `docs/ops/WEEKLY.md`, `docs/ops/MCP.md`, `docs/ops/X-INTEGRATION.md`
- `docs/releases/midor-learning-system-candidate.md`
- `npm run test:unit`, tsc, build, playwright acotado
- Verificar git no trackea secretos/db/vault synth
