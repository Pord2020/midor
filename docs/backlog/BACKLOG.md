# Backlog Midor Studio

Última actualización: 2026-07-09

## Hecho

### Sprint A
- [x] Lock + purge indexVault
- [x] vaultPath allowlist + rate limits
- [x] Captura URL + needsSync + pendientes UI
- [x] lib/ask + fix keys xAI
- [x] Home cockpit + copy nodos

### Sprint B
- [x] Ficha de nodo `/nodes/[id]`
- [x] Feed: persistir pasar/profundizar (`/api/feed/state`)
- [x] Nav 2 capas (Principal / Más) + drawer móvil
- [x] Modularizar `lib/learning/*`
- [x] Doc DB push + ADR legacy Siftly
- [x] Backlog rutas 3D Marble

### Sprint C
- [x] gray-matter + `lib/vault/parse-note` + tests unitarios
- [x] ADR-002 SRS solo SQLite
- [x] Legacy redirects: mindmap→graph, queue→feed, categorize→explore, duplicates→home
- [x] Command palette → ficha nodo + Preguntar + Explorar
- [x] Paths copy humano + CTA “Estudiar esta ruta”
- [x] embeddingVec marcado legacy (sin pipeline)

---

## Ahora / siguiente

### P0 residual
- [x] Tests E2E: sync → ask, feed state, node detail (`tests/midor-flow.spec.ts`, `npm run test:e2e`)
- [x] Command palette → `/nodes/[id]` y “Preguntar”

### P1 — Universo de rutas 3D
**Referencia:** https://withmarble.com/curriculum/ · **Ruta:** `/paths/universe`

- [x] **U1** Scaffold `/paths/universe`
- [x] **U2** Escena 3D (3d-force-graph / Three.js)
- [x] **U3** Controles + panel al click
- [x] **U4** Links Ficha / Feed / Ask / Ruta 2D
- [x] **U5** Filtro dominio + cap 400 nodos
- [x] **U6** README
- [x] U+ layout por profundidad DAG (eje Y / “altura = nivel”)
- [x] U+ screenshot / export imagen (botón PNG en Universo 3D)

Ver ADR: `docs/adr/004-paths-3d-marble.md`

### P1 — Producto
- [x] Paths copy humano + CTA “Estudiar esta ruta”
- [x] Dominios clicables en Tendencias → Feed/Explorar
- [x] Instrumentación mínima (métricas Setting + home pulse + `/api/metrics`)

### P2 — Calidad
- [x] gray-matter para YAML del vault
- [x] Baseline Prisma formal (`scripts/prisma-baseline.sh`, `docs/ops/DATABASE.md`)
- [x] Deprecar/archivar mindmap, categorize, queue, duplicates APIs (410)
- [x] Retirar `embeddingVec` (ADR-005; search = FTS5)
- [x] Unificar acentos de color (design tokens Midor)

---

## Después (ideas)

- [ ] Embeddings / RAG semántico solo si FTS no basta (tabla aparte, no reintroducir blob en Bookmark)
- [ ] LOD avanzado en Universo 3D
- [ ] Migraciones Prisma “clean history” multi-entorno

---

## Principios de priorización

1. Loop dueño: capturar → índice → preguntar/estudiar  
2. Vault = SSOT  
3. Vocabulario nodos/dominios  
4. Visualizaciones avanzadas (3D) **después** de datos y ficha de nodo estables  
