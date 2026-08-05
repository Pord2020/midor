# Midor baseline marker

This folder marks the point where Midor schema (vault-first `Bookmark` + prereqs)
is the source of truth.

**Do not** run `prisma migrate deploy` against the old Siftly migrations
(`20260307*`, `20260308*`) on a Midor database created with `db push`.

FTS5 (`bookmark_fts*`) is created in runtime (`lib/fts.ts`), not by Prisma.

Day-to-day:

```bash
npx prisma generate
npx prisma db push   # only when schema.prisma changes
npm run db:baseline  # docs + generate + this marker
```

To start a clean migrate history later (disposable DB or after backup):

```bash
rm -rf prisma/migrations
npx prisma migrate dev --name midor_init
```
