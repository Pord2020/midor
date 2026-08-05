# Auditoría multiagente — Midor Studio

**Fecha:** 2026-07-09  
**Proyecto:** `/Users/witi/Documents/Midor/studio`  
**Vault SSOT:** `/Users/witi/Documents/Midor/Second Brain`  
**Agentes usados:** copias adaptadas de `/Users/witi/Agentes -` → `.claude/agents/` (sin reescribir el rol; solo contexto de stack Midor).

| Rol | Archivo de rol |
|-----|----------------|
| Product Owner | `.claude/agents/product-owner.md` |
| Tech Lead | `.claude/agents/tech-lead.md` |
| Software Architect | `.claude/agents/software-architect.md` |
| Architecture integrity | `.claude/agents/hexagonal-architect-reviewer.md` (adaptado: no forzar hexagonal) |
| Product Designer | `.claude/agents/product-designer.md` |

**Anclas de contexto:** `docs/agents/STACK.md`, `CLAUDE.md`, `README.md`.

---

## 1. Veredicto ejecutivo (síntesis)

Midor Studio tiene el **producto correcto a medias**: el esqueleto Capturar → Sync → Preguntar → Feed → Rutas → Grafo → Semanario está en código y alineado al Second Brain. El valor se diluye por:

1. **Identidad dual** (copy/datos/APIs aún Siftly).
2. **Loop de captura incompleto** (stub en `raw/` sin reindex ni “pendientes” en UI).
3. **Índice SQLite no reconciliado** (upsert sin purga de huérfanos; rename/delete en vault dejan basura).
4. **Handlers gordos y god-files** (`ask`, `ingest/url`, `vault-indexer`, `learning`).
5. **Perímetro de seguridad opt-in** (auth Basic apagada; path de vault desde body; keys en SQLite).

**Listo para:** uso personal en localhost con precaución.  
**No listo para:** LAN/VPS sin auth, ni tratar el índice como fuente confiable sin sync controlado.

**Puntuación integridad de capas (hex-reviewer adaptado):** **6.4/10**.

---

## 2. Cómo se instalaron los agentes (sin reescribirlos)

```
/Users/witi/Agentes -/*.md
        │ copy
        ▼
.claude/agents/<name>.md   + bloque "Contexto Midor Studio"
        │
        ▼
docs/agents/STACK.md       ancla de stack
docs/agents/README.md      playbook de invocación
```

Los cuerpos de rol (postura, formatos, marcos) se **mantienen**. Solo se inyecta contexto de host y la regla: *no exigir hexagonal de carpetas*.

---

## 3. Hallazgos por severidad (consolidado)

### Crítico

| ID | Hallazgo | Roles que lo marcan | Acción |
|----|----------|---------------------|--------|
| C1 | Loop capturar → conocimiento usable roto (stub sin reindex / sin UI de pendientes) | PO, TL, PD | UI pendientes + reindex post-ingest o flag `needsSync` + CTA |
| C2 | Producto dual Midor/Siftly (Bookmark, likes, media, categorize, mindmap, CLI siftly) | PO, SA, PD | Contener legacy; no invertir; nav/home honestos |
| C3 | Superficie API sin auth por defecto + escritura al vault | TL | Auth en no-local; allowlist `vaultPath`; rate limit write/AI |

### Alto

| ID | Hallazgo | Roles | Acción |
|----|----------|-------|--------|
| A1 | Índice sin purge (delete/rename en vault → nodos fantasma) | TL, SA | Reconciliación completa en `indexVault` |
| A2 | Vocabulario UI roto (“bookmarks”, Cards→/learn, stats Siftly en home) | PO, PD | Copy purge + SourceCard “Estudiar” |
| A3 | Home = dashboard Siftly, no cockpit del cerebro | PO, PD | Home hub: Preguntar / Feed / Capturar |
| A4 | Sin ficha de nodo (lectura profunda) | PO | Página o panel nodo mínimo |
| A5 | `POST /api/ask` god-handler + bypasea `AIClient` / bug dbKey xAI | Hex, TL | Extraer `lib/ask.ts`; fix keys por provider |
| A6 | Migraciones Prisma ≠ schema real (`db push`) | SA | Baseline migration o documentar solo push |
| A7 | Coste IA sin rate limit en learn/infer/sync | TL | Rate limits + tope batch |

### Medio

| ID | Hallazgo | Acción |
|----|----------|--------|
| M1 | God files: `vault-indexer`, `learning` | Partir por responsabilidad |
| M2 | `ingest/url` lógica en route | → `lib/url-ingest.ts` |
| M3 | WikiLink sin FK; wipe total en sync | Cleanup en deletes; opcional FK |
| M4 | RAG = FTS/keywords; `embeddingVec` muerto | Spike embeddings o borrar campo |
| M5 | Feed sin persistencia de “profundizar” | Cola de estudio |
| M6 | Nav 11 ítems + sin responsive | Primario/secundario + drawer móvil |
| M7 | Share público de colecciones = riesgo privacidad | Deshabilitar o solo abstracts |
| M8 | Parser YAML casero frágil | `gray-matter` / `yaml` + fixtures |

### Bajo

| ID | Hallazgo | Acción |
|----|----------|--------|
| B1 | `lang="en"` en layout | `lang="es"` |
| B2 | package/CLI nombres Siftly | Renombrar cuando toque tooling |
| B3 | Docs/CONTRIBUTING residuales | Actualizar o archivar |

---

## 4. Modelo de dominio (arquitecto)

```mermaid
flowchart LR
  Vault[Second Brain Markdown SSOT] -->|indexVault upsert| DB[(SQLite Bookmark/nodo)]
  DB --> Ask[Ask FTS+Grok]
  DB --> Feed[Feed / Paths / Graph]
  DB --> Cards[LearningCard SRS]
  Cards -.->|no exporta| Vault
  Edges[PrerequisiteEdge] -->|taxonomy.json| Vault
  Ingest[ingest URL] --> Vault
```

**Invariante roto:** borrar/renombrar en vault no purga el índice.  
**Invariante OK:** upsert por `sourceId` = path; vault no se borra desde la app (sí se escribe en paths controlados).

---

## 5. Pipeline de valor (PO + PD)

```
Capturar URL → raw/ (por procesar) → [pipeline vault] → Sync → índice
     → Preguntar (aha) → Estudiar (Feed) → Profundizar (Paths/Graph)
     → Semanario (ritual)
```

**Fugas:** entre capturar e indexado; entre Ask y “Cards” rotas; home no empuja Feed/Ask cuando hay datos.

---

## 6. Plan de trabajo priorizado (multi-rol)

### Sprint A — Endurecimiento + loop (P0)

1. Auth/path allowlist/rate-limit write+AI (TL C3, A7)  
2. Purge + lock en `indexVault` (SA ADR-001, TL A1)  
3. Ingest → needsSync / reindex encolado + UI pendientes (PO C1, PD)  
4. Home cockpit + copy nodos + SourceCard “Estudiar” (PO A2–A3, PD P0)  
5. Extraer `lib/ask.ts` + fix provider keys (Hex A5)  

### Sprint B — Estudio y grafo (P1)

6. Ficha de nodo mínima (PO A4)  
7. Feed: persistir profundizar/pasar (PD)  
8. Nav 2 capas + móvil (PD)  
9. Partir vault-indexer / learning (Hex M1)  
10. Baseline Prisma o doc formal `db push` (SA A6)  
11. Contener legacy Siftly (ADR-003)  

### Sprint C — Calidad opcional (P2)

12. Embeddings o retirar campo  
13. gray-matter + tests mini-vault  
14. SRS: confirmar solo SQLite (ADR-002)  
15. Deprecar mindmap/queue/categorize de superficie  

---

## 7. ADRs propuestos (no redactados aún en `docs/adr/`)

| ADR | Título | Recomendación |
|-----|--------|----------------|
| 001 | Identidad de nodo y reconciliación vault↔SQLite | Upsert + purge; precedencia edges vault > manual > ai |
| 002 | Learning: currículum en vault, SRS en SQLite | taxonomy.json sí; ease/dueAt no |
| 003 | Legacy Siftly acotado | Feature flag / no invertir en copy X |

---

## 8. Preguntas abiertas al humano (unión de roles)

1. ¿Solo localhost o también LAN/VPS? (define auth obligatoria)  
2. ¿La app puede escribir en el vault (ingest, taxonomy) o solo indexar?  
3. ¿Legacy X (import, categorize, mindmap) se archiva o se mantiene?  
4. ¿Learn/flashcards se matan de producto o vuelven con hipótesis?  
5. ¿Rename de nota debe preservar SRS?  
6. ¿RAG semántico es MVP o basta FTS bueno?  
7. ¿Share de colecciones tiene sentido en un brain personal?  

---

## 9. Qué proteger (consenso)

- Empty state de Ask + ejemplos en jobs reales  
- NoteCard (Ruta / Estudiar / Preguntar)  
- Feed anti-flashcard  
- Capturar = sync + URL (no volver a bookmark dump)  
- Semanario editorial  
- Redirects `/learn` → `/feed`, `/ai-search` → `/ask`  
- Puerto `AIClient` multi-provider  
- Thin routes tipo `sync/vault` y `digest` como patrón a copiar  

---

## 10. Artefactos generados en esta corrida

| Path | Contenido |
|------|-----------|
| `.claude/agents/*.md` | 8 roles copiados + adaptación stack Midor |
| `docs/agents/STACK.md` | Ancla de stack y arquitectura |
| `docs/agents/README.md` | Cómo invocar |
| `CLAUDE.md` | Actualizado a Midor (ya no Siftly-centric) |
| `docs/audits/2026-07-09-auditoria-multiagente.md` | Este informe |

---

## 11. Siguiente paso de implementación sugerido

Ejecutar **Sprint A ítems 2–5** (purge, loop captura, home/copy, lib/ask) — máximo apalancamiento de valor + integridad sin reescribir el monorepo.
