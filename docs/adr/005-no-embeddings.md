# ADR-005: Sin embeddings vectoriales (retirar `embeddingVec`)

## Contexto

Siftly dejó un campo `Bookmark.embeddingVec` (JSON/string) sin pipeline activo.
Ask y búsqueda de Midor usan **FTS5 + keywords** (`lib/fts.ts`, `lib/ask.ts`).

## Decisión

1. **No** implementar RAG por embeddings en el horizonte actual monousuario.
2. **Retirar** la columna `embeddingVec` del schema Prisma (2026-07-09).
3. Retrieval: FTS5 sobre `text`/`title`/`content`; citas a nodos vault.
4. Si más adelante se quiere semántica: modelo local o xAI embeddings + tabla aparte `NodeEmbedding`, no reintroducir un blob opaco en `Bookmark`.

## Consecuencias

- Schema más limpio; `db push` puede avisar de data loss al dropear la columna (esperado, campo vacío/muerto).
- FTS se reconstruye en runtime si hace falta.
