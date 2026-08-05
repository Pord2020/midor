#!/usr/bin/env bash
# Formal Prisma baseline for Midor Studio (SQLite).
# Use when you want migrate-based workflow docs + client generate.
#
# Note: FTS5 tables (bookmark_fts*) live outside Prisma. `db push` may warn
# about dropping them — they are rebuilt at runtime by lib/fts.ts.
set -euo pipefail
cd "$(dirname "$0")/.."

echo "==> Midor Prisma baseline"
echo "    schema: prisma/schema.prisma"
echo ""

echo "→ prisma generate"
npx prisma generate

if [[ "${PRISMA_PUSH:-0}" == "1" ]]; then
  echo "→ prisma db push (PRISMA_PUSH=1)"
  if [[ "${ACCEPT_DATA_LOSS:-0}" == "1" ]]; then
    npx prisma db push --accept-data-loss
    echo "  (rebuild FTS on next search/sync via lib/fts.ts)"
  else
    npx prisma db push || {
      echo ""
      echo "WARN: db push blocked (often FTS tables Prisma does not manage)."
      echo "  Day-to-day schema is already applied if Studio works."
      echo "  Force: ACCEPT_DATA_LOSS=1 PRISMA_PUSH=1 bash scripts/prisma-baseline.sh"
      echo "  Then re-sync vault or hit an endpoint that rebuilds FTS."
    }
  fi
else
  echo "→ skip db push (schema already applied via prior push)."
  echo "  Force push: PRISMA_PUSH=1 bash scripts/prisma-baseline.sh"
fi

BASELINE_DIR="prisma/migrations/0_midor_baseline"
if [[ ! -d "$BASELINE_DIR" ]]; then
  echo "→ writing marker $BASELINE_DIR"
  mkdir -p "$BASELINE_DIR"
  cat > "$BASELINE_DIR/README.md" <<'EOF'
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
EOF
else
  echo "→ baseline marker already present"
fi

echo ""
echo "OK. See docs/ops/DATABASE.md"
