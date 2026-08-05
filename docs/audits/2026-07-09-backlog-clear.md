# Backlog residual cerrado — 2026-07-09/10

## U+ Export PNG Universo 3D
- Botón **Exportar PNG** en `paths-universe-3d.tsx` (canvas WebGL → download)
- Nombre: `midor-universo[-dominio]-{timestamp}.png`

## Design tokens
- `app/globals.css` — `--midor-*` roles (ask/study/capture/radar) + domain palette
- `lib/design-tokens.ts` — `MIDOR`, `midorClasses`, `colorForDomain`
- `docs/agents/DESIGN-TOKENS.md`
- Universo reusa `colorForDomain`
- Brand Siftly eliminado de CSS

## embeddingVec retirado
- Columna drop en SQLite + schema
- ADR-005
- Search = FTS5 (sin RAG vectorial)
- Requiere restart del dev server tras `prisma generate`
