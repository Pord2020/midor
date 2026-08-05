# Design tokens Midor

## Roles de producto

| Rol | Color | Uso UI |
|-----|--------|--------|
| **ask** | violet | Preguntar, rutas, universo |
| **study** | emerald | Feed, estudiar, Midor brand nav |
| **capture** | indigo | Sync, capturar, CTAs genéricos |
| **radar** | amber | Tendencias, alertas, digest |

## Fuentes

- CSS: `app/globals.css` (`--midor-*`)
- TS: `lib/design-tokens.ts` (`MIDOR`, `midorClasses`, `colorForDomain`)

## Reglas

1. No reintroducir brand Siftly (`--brand-blue` / navy/orange).
2. Preferir clases Tailwind del rol (`violet-*` ask, `emerald-*` study, `indigo-*` capture, `amber-*` radar).
3. Paleta de dominios: `colorForDomain(area)` — misma en Universo 3D y tags.
4. Superficies: zinc-950/900/800; no grises azules custom.
