# ADR-004: Visualización 3D de rutas de aprendizaje (estilo Marble)

## Contexto

Las rutas de aprendizaje de Midor ya tienen:
- Grafo de prerequisitos en SQLite (`PrerequisiteEdge`)
- Export `wiki/learning/taxonomy.json` (schema tipo Marble os-taxonomy)
- UI 2D con React Flow (`/paths`, `/graph`)

El usuario quiere una experiencia como **[withmarble.com/curriculum](https://withmarble.com/curriculum/)**:
- Puntos (conceptos) en un **espacio 3D**
- Enlaces de prerequisito visibles
- Interacción: **drag** para rotar, **pan**, **scroll** zoom, **tap** un punto → ver prerequisitos y “unlocks”
- Referencia de datos: [os-taxonomy](https://github.com/withmarbleapp/os-taxonomy)

La viz de Marble suele basarse en **Three.js** / WebGL (grafo de fuerza o layout por dominio/edad).

## Decisión (backlog, no implementar en Sprint B)

| Fase | Entrega |
|------|---------|
| **B-done** | Datos listos: taxonomy.json + API `/api/learn/paths?graph=1` + paths 2D |
| **C1** | Prototipo 3D en `/paths/universe` (o tab “Universo”) con Three.js o `3d-force-graph` |
| **C2** | Layout: dominio = color; prereq edge = arista; centrality opcional; height = profundidad en el DAG |
| **C3** | Click nodo → panel lateral (ficha Midor: prereqs, unlocks, Estudiar, Preguntar) |
| **C4** | Performance: LOD / cap nodos / filter por dominio |

### Stack recomendado

- **Opción A (rápida):** [`3d-force-graph`](https://github.com/vasturiano/3d-force-graph) (Three.js por debajo)
- **Opción B (control total):** `three` + `react-three-fiber` (ya hay cultura R3F en el vault de conocimiento)

Datos de entrada: reutilizar `exportLearningGraphToVault` / `GET /api/learn/paths?graph=1`.

### No hacer

- No reimplementar taxonomía escolar de Marble; usamos **conceptos del Second Brain**.
- No bloquear Sprint B en 3D.

## Estado

**Implementado (U1–U4 base):** `/paths/universe` con `3d-force-graph` + Three.js.

| Item | Estado |
|------|--------|
| U1 Scaffold | ✅ `/paths/universe` |
| U2 Escena 3D nodos/aristas | ✅ colores por dominio, hard/soft |
| U3 Controles + click panel | ✅ orbit/pan/zoom + panel lateral |
| U4 Ficha Midor links | ✅ Ficha / Ruta 2D / Feed / Ask |
| U5 Filtro dominio + cap 400 | ✅ |
| U6 README | ✅ |

| U+ DAG height (fy) | ✅ |
| U+ Export PNG | ✅ botón en overlay |

Mejoras futuras: LOD avanzado.

