# Semanario (Weekly)

## Qué es

Edición editorial semanal del Second Brain: portada, artículos completos, fuentes ligadas, archivo y copia Markdown durable en el vault.

## Almacenamiento

| Capa | Contenido |
|------|-----------|
| SQLite `WeeklyEdition` / `WeeklyArticle` / `WeeklyReadingState` | Índice, lectura, checksum |
| Vault `wiki/semanario/YYYY/YYYY-Www.md` | SSOT durable (versiones `…-vN.md`) |

Regenerar con `forceNewVersion` crea `version+1` y marca la anterior `superseded` — no pisa el archivo previo sin sufijo de versión.

## API

- `GET /api/digest` — última edición ready
- `GET /api/digest?list=1` — archivo
- `GET /api/digest?id=` — detalle
- `POST /api/digest` — generar (idempotente por weekKey salvo force)
- `POST /api/digest` `{ reading: { editionId, read, savedForLater } }`

## Calidad editorial

- Selección por novedad, diversidad de dominio y sustancia (no solo `updatedAt`).
- Claims con `bookmarkId`; interpretación marcada.
- Checksum SHA-256 del payload de edición.
- Evita títulos repetidos de ~3 semanas.

## Operación

```bash
# Generar vía UI /digest o:
curl -X POST http://localhost:3456/api/digest -H 'content-type: application/json' -d '{}'
```

Tras reindexar SQLite, el Markdown del vault sigue siendo la copia durable.
