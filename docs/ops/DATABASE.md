# Base de datos Midor Studio

## Cómo se aplica el schema (recomendado)

En desarrollo monousuario:

```bash
npx prisma generate
npx prisma db push
# o:
bash scripts/prisma-baseline.sh
```

**`db push`** sincroniza `prisma/schema.prisma` con SQLite sin requerir historial de migraciones alineado.

## Baseline formal (2026-07-09)

| Concepto | Estado |
|----------|--------|
| Source of truth | `prisma/schema.prisma` (vault-first: nodos, áreas, `PrerequisiteEdge`) |
| Aplicación diaria | `prisma db push` |
| Migraciones en `prisma/migrations/20260307*` y `20260308*` | **Legacy Siftly** (tweet-centric). **No** `migrate deploy` sobre DB Midor |
| Marker | `prisma/migrations/0_midor_baseline/README.md` (creado por el script) |

### Cuándo usar migraciones de verdad

Solo si pasas a multi-entorno con CI que aplica schema:

1. Backup de `prisma/dev.db`
2. Empezar historial limpio (ver script / marker README)
3. `prisma migrate dev --name midor_init` en DB vacía o alineada

Hasta entonces, **no** mezclar `migrate deploy` de Siftly con un índice creado por `db push`.

## FTS5

La tabla virtual `bookmark_fts` se crea en runtime (`lib/fts.ts`), fuera de Prisma.

## Wipe de índice

Settings → “Vaciar índice local” borra SQLite (caché). **No** borra el vault Markdown.

## Columnas retiradas

| Campo | Fecha | Nota |
|-------|-------|------|
| `Bookmark.embeddingVec` | 2026-07-09 | ADR-005; sin pipeline vectorial; búsqueda = FTS5 |

Si `prisma db push` se queja de tablas FTS, alinear columnas con SQL manual (`ALTER TABLE … DROP COLUMN`) y dejar FTS a `lib/fts.ts`.

## APIs legacy Siftly (archivadas)

Las siguientes rutas responden **410 Gone** con header `Deprecation: true`:

| Ruta | Sustituto Midor |
|------|-----------------|
| `/api/mindmap` | `/api/graph` + UI `/graph` |
| `/api/queue` | `/feed` + `/api/feed/state` |
| `/api/duplicates` | (sin equivalente vault) |
| `/api/categorize` | sync vault / frontmatter áreas |

Páginas UI ya redirigen: mindmap→graph, queue→feed, categorize→explore, duplicates→home.
