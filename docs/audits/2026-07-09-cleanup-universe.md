# Limpieza Siftly + Universo 3D

**Fecha:** 2026-07-09

## Limpieza

- Copy settings/categories/stats/README sin branding Siftly/XVault
- Stats: `totalNodes`, `vaultCount`, `pendingCount` (aliases legacy)
- Shared collection footer → Midor Studio
- package.json: descripción Midor, sin script `siftly`
- Legacy pages siguen como redirects (Sprint C)

## Universo 3D

- Deps: `three`, `3d-force-graph`, `@types/three`
- `components/paths-universe-3d.tsx`
- `app/paths/universe/page.tsx`
- Nav: **Universo 3D** en Principal
- Paths 2D: botón a Universo 3D

## Uso

1. Sync vault
2. Rutas → **Sugerir dependencias (IA)** (si no hay edges)
3. **Universo 3D** — arrastrar, click en puntos, panel lateral
