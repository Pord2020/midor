# Goal 2026-07-09 — E2E · Tendencias · DAG · Cleanup

## g1 — E2E Playwright
- `tests/midor-flow.spec.ts` — páginas core, redirects legacy, APIs (pending/stats/trending/bookmarks/nodes/feed/paths/metrics/ask), UI feed+nodo
- `npm run test:e2e`
- **Resultado:** 20/20 passed

## g2 — Tendencias + instrumentación
- Dominios en `/trending` → `/feed?area=` + Explorar `/bookmarks?q=`
- Feed lee `?area=` de URL
- `lib/metrics.ts` + `/api/metrics` + hooks ask/sync/ingest/feed/paths/universe
- Home: bloque “Actividad del cerebro”

## g3 — Universo 3D DAG height
- `computeDagLevels` en `paths-universe-3d.tsx`
- `fy` = nivel × 48 (prereqs abajo, avanzados arriba)
- Hint UI + cámara lateral

## g4 — Siftly APIs + Prisma baseline
- 410 + `Deprecation` en `/api/mindmap`, `/queue`, `/duplicates`, `/categorize`
- `lib/legacy-api.ts`
- `scripts/prisma-baseline.sh` · `npm run db:baseline`
- `docs/ops/DATABASE.md` actualizado
- Marker `prisma/migrations/0_midor_baseline/`
