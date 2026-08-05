# ADR-002: Learning — currículum en vault, SRS en SQLite

## Contexto

Midor genera:
- Grafo de prerequisitos (`PrerequisiteEdge`) exportable a `wiki/learning/taxonomy.json`
- Tarjetas SRS (`LearningCard` con ease/interval/dueAt) en SQLite

## Decisión

| Artefacto | Dónde vive | Razón |
|-----------|------------|--------|
| Grafo prereqs / taxonomy | Vault (compilado) + SQLite | Conocimiento del brain; portable en Obsidian |
| Estado SRS (ease, due, reps) | **Solo SQLite** | Efímero; regenerar cards es barato |
| Feed passed/deepen | SQLite (`feedStudyState`) | Preferencia de estudio local |

**No** se exporta progreso SRS al vault en este ciclo.

## Consecuencias

- Wipe de índice = se pierde SRS y cola de feed (aceptable monousuario).
- `taxonomy.json` sí se reexporta con “Guardar grafo en vault”.
- Producto principal de estudio = **Feed + Paths**, no flashcards (API cards legacy permanece inactiva en UI).
