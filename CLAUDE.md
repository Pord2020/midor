# Midor Studio — CLAUDE.md

Interfaz web del **Second Brain** (Obsidian). El vault Markdown es la SSOT; SQLite es índice.

## Paths

- App: `/Users/witi/Documents/Midor/studio`
- Vault: `/Users/witi/Documents/Midor/Second Brain`
- Stack agents: `docs/agents/STACK.md`
- Roles: `.claude/agents/*.md` (copias adaptadas del kit `/Users/witi/Agentes -`)
- Auditorías: `docs/audits/`

## Stack

Next.js 16 App Router · React 19 · TypeScript · Prisma 7 + SQLite · Tailwind v4 · @xyflow/react · proveedor IA configurable

## Arquitectura

- `app/` — UI pages + `app/api/*` route handlers
- `components/` — UI
- `lib/` — lógica (vault-indexer, ask, learning, digest, ai-client…)
- `prisma/` — schema (Bookmark genérico = nodo del vault)

**No es hexagonal estricta.** Separación esperada: UI ↔ API ↔ lib ↔ (DB | vault FS | APIs).

## Vocabulario

nodos · fuentes · conceptos · entidades · dominios — no “bookmarks” en copy de producto.

## Comandos

```bash
npm run dev
npx prisma db push
npx tsx scripts/index-vault.ts   # reindex vault → SQLite
```

## Principios

1. Vault = SSOT; no borrar notas del vault desde la app.
2. No commitear `.env.local` ni `*.db`.
3. Preferir Grok (xAI) para Ask / cards / prereqs / digest.
4. Idioma de producto y de auditorías: español.

<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
