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

## Migrador de arranque 0.1.7 → 0.1.8 (P0.7)

Desde 0.1.8 la app aplica un **migrador propio** al boot Node (`instrumentation.ts` → `lib/db/migrator.ts`):

| Propiedad | Detalle |
|-----------|---------|
| Idempotente | Segunda ejecución = no-op si `schema_version=0.1.8` |
| Registro | Tabla `midor_schema_meta` (key `schema_version`) |
| Backup | snapshot SQLite autocontenido `{db}.pre-0.1.8.{ts}.bak` (`VACUUM INTO`) + `integrity_check` antes de mutar |
| Recovery | Marker `{db}.migrate-in-progress.json` → restore + reintento |
| SQL | Aditivo (CREATE TABLE IF NOT EXISTS / ADD COLUMN if missing) |
| **No** | `prisma migrate deploy` (historial Siftly ≠ Midor) |

```bash
npm run db:migrate                 # usa DATABASE_URL o prisma/dev.db
npm run test:migrate               # suite sintética 0.1.7→0.1.8
npm run db:empty                   # genera prisma/empty.db limpio 0.1.8
```

### Recovery de una migración interrumpida

1. Detener la app.
2. Restaurar el `.bak` verificado sobre el archivo live.
3. Borrar `-wal`/`-shm` y el marker `.migrate-in-progress.json` si existen.
4. Arrancar 0.1.8 para reintentar la migración.

### Rollback real a 0.1.7

1. Detener por completo Midor 0.1.8.
2. Restaurar el snapshot `*.pre-0.1.8.*.bak` con la app detenida y retirar los
   sidecars `-wal`/`-shm` del archivo reemplazado.
3. Reinstalar/arrancar el binario 0.1.7. Arrancar 0.1.8 volvería a migrar la DB,
   por lo que eso es recovery/reintento, no rollback.

### Plantilla limpia desktop

`scripts/build-desktop.mjs` genera una `empty.db` temporal aislada (sin filas de
usuario), elimina cualquier `*.db*` copiado desde `prisma/` y empaqueta solo la
plantilla limpia. `npm run db:empty` sigue disponible para generar
`prisma/empty.db` manualmente. Ver `docs/releases/0.1.8.md`.

## Baseline formal (2026-07-09)

| Concepto | Estado |
|----------|--------|
| Source of truth | `prisma/schema.prisma` (vault-first: nodos, áreas, `PrerequisiteEdge`) |
| Aplicación diaria | `prisma db push` **o** migrador de arranque aditivo |
| Migraciones en `prisma/migrations/20260307*` y `20260308*` | **Legacy Siftly** (tweet-centric). **No** `migrate deploy` sobre DB Midor |
| Migraciones aditivas 0.1.8 | `20260811000000_learning_weekly_x`, `20260811000001_wave2_learning_depth` (referencia SQL; el migrador las reimplementa idempotente) |
| Marker | `prisma/migrations/0_midor_baseline/README.md` (creado por el script) |
| Schema full SQL | `prisma/schema.full.sql` (bootstrap DB vacía / empty.db) |

### Cuándo usar migraciones de verdad

Solo si pasas a multi-entorno con CI que aplica schema formal Prisma:

1. Backup de `prisma/dev.db`
2. Empezar historial limpio (ver script / marker README)
3. `prisma migrate dev --name midor_init` en DB vacía o alineada

Hasta entonces, **no** mezclar `migrate deploy` de Siftly con un índice creado por `db push`. El migrador Midor es el camino soportado 0.1.7→0.1.8.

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
