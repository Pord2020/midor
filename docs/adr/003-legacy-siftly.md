# ADR-003: Legacy Siftly acotado

## Contexto

Midor Studio nace de un fork de Siftly. Quedan rutas, APIs y copy orientados a bookmarks de X.

## Decisión

1. **Producto Midor** = vault Second Brain (Ask, Feed, Paths, Graph, Capturar, Digest, ficha de nodo).
2. Rutas legacy (`/mindmap`, `/categorize`, `/queue`, `/duplicates`, import twitter) **no** se promocionan en nav.
3. No se invierte en features X-only salvo petición explícita.
4. Env: preferir `MIDOR_*`; alias `SIFTLY_*` solo para auth legacy.

## Consecuencias

- Menos ruido en UX.
- Deuda de código permanece hasta Sprint C de limpieza.
