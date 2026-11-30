# Midor Studio 0.1.9

Interfaz web del **Second Brain** (vault Obsidian). El Markdown es la fuente de verdad; SQLite es solo índice.

## Changelog breve (0.1.8)

- Onboarding guiado, Novedades y ayuda contextual por sección.
- Learning Center, Semanario, importación oficial de X y MCP (ver `docs/releases/0.1.8.md`).
- BYOK verificable con OpenAI, Anthropic/Claude, xAI/Grok o Google Gemini.
- Migrador de arranque SQLite 0.1.7→0.1.8 con backup/recovery (`npm run db:migrate`).
- CI de PR (`.github/workflows/pr-ci.yml`) y hygiene de release desktop (`SOURCE_SHA`, empty.db limpio).

## Módulos

| Ruta | Función |
|------|---------|
| `/` | Cockpit (Preguntar · Feed · Capturar) |
| `/ask` | Preguntas con citas a nodos (OpenAI, Anthropic, xAI o Gemini) |
| `/feed` | Feed de estudio (pasar / profundizar) |
| `/paths` | Rutas de aprendizaje 2D |
| `/paths/universe` | **Universo 3D** de prerequisitos (Three.js) |
| `/graph` | Grafo wikilinks |
| `/nodes/[id]` | Ficha de nodo |
| `/import` | Capturar URLs + sync vault |
| `/digest` | Semanario |
| `/trending` | Tendencias por dominio |
| `/novedades` | Cambios de la versión explicados para usuarios |
| `/onboarding` | Configuración inicial verificable |

## Arranque

```bash
cd /ruta/al/repositorio/midor
cp .env.example .env.local   # MIDOR_VAULT_PATH + proveedor elegido
npm install
npx prisma generate && npx prisma db push
# o, desde 0.1.8: npm run db:migrate   # aditivo + meta schema_version
npx tsx scripts/index-vault.ts
npm run dev
```

Para un gateway OpenAI-compatible configura `MIDOR_LLM_PROVIDER`,
`MIDOR_LLM_BASE_URL`, `MIDOR_LLM_API_KEY` y `MIDOR_LLM_MODEL`. Una configuración
de entorno explícita tiene prioridad sobre una fila antigua de SQLite. Puedes
prueba la conexión desde **Ajustes → Probar conexión**. La prueba por CLI queda
deshabilitada porque no puede garantizar el presupuesto durable de la app.

Abre **https://midor.localhost** (Portless; a veces `:1355` si el proxy no usa 443) → **Capturar → Sincronizar vault**.

### Portless (URL estable sin :3000)

```bash
npm run dev                 # https://midor.localhost  (o :1355)
# Primera vez en una terminal con sudo (URL limpia sin puerto):
#   sudo npx portless proxy start --https
# Alternativa sin sudo (proxy en 1355):
#   npx portless proxy start --port 1355 --https
# Safari: npx portless hosts sync
# Persistente al login: npx portless service install
```

- Sin proxy (Playwright / debug): `npm run dev:direct` → `http://localhost:3000`
- Config del nombre: `portless.json` + `"portless": "midor"` en package.json

## Tests

```bash
npm run test:unit
npm run test:migrate
npx tsc --noEmit
npx eslint app components hooks lib scripts proxy.ts instrumentation.ts next.config.ts prisma.config.ts --no-error-on-unmatched-pattern
npx playwright test tests --reporter=list
npm run test:stress
```

## Arquitectura

```
Second Brain (Markdown SSOT)
        │ index (purge + FTS)
        ▼
   SQLite cache
        │
        ▼
   Midor Studio (Next.js 16) + proveedor AI configurable
```

## Docs

- `docs/agents/` — roles y stack
- `docs/backlog/BACKLOG.md` — backlog
- `docs/adr/` — decisiones
- `docs/ops/DATABASE.md` — Prisma / migrador 0.1.7→0.1.8 / db push
- `docs/ops/AI-PROVIDERS.md` — BYOK, facturación real y paridad de formatos
- `docs/audits/2026-08-04-auditoria-integral-v0.1.6.md` — auditoría base, evidencia y backlog
- `docs/audits/v0.1.8-agent-migrate.md` — evidencia migrador / CI / release hygiene
- `docs/releases/0.1.8.md` — notas de release 0.1.8
- `docs/releases/0.1.7.md` — cambios de seguridad, pruebas y procedimiento de publicación
- `docs/qa/MANUAL-QA.md` — matriz manual, funcional, resiliencia y release gate

## Legacy

Código heredado de Siftly (import X, categorize, mindmap, extension) **no se promociona**.
Rutas legacy redirigen a equivalentes Midor. Ver `docs/adr/003-legacy-siftly.md`.
