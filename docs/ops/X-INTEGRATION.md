# Integración oficial con X

## Contrato

- OAuth 2.0 Authorization Code + **PKCE S256**
- Scopes mínimos: `bookmark.read` `tweet.read` `users.read` `offline.access`
- Endpoints: `GET /2/users/me`, `GET /2/users/{id}/bookmarks`
- Rate limit documentado: **180 req / 15 min / usuario**
- Costo: la API de X es de pago; **estimación UI ~US$0,001 / Owned Read** — no es tarifa contractual; ver [developer.x.com](https://developer.x.com/en/docs/x-api)

## Configuración

1. Crear app en el [Portal de Desarrolladores](https://developer.x.com/en/portal/dashboard).
2. Callback exacto: `http://localhost:3456/api/import/x-oauth/callback` (o el origin de Midor).
3. En **Configuración → X OAuth 2.0**:
   - Guardar Client ID (y secret si aplica; nunca al navegador en runtime de authorize).
   - **Conectar X** → flujo PKCE.
4. Tokens access/refresh van a `secrets.env` del app data desktop (o env), **no** a SQLite en claro ni al vault.

## Acciones de producto

| Acción | Dónde |
|--------|--------|
| Conectar / Desconectar | Settings |
| Procesar bookmarks 7 días | Capturar / API `POST /api/import/x-oauth/sync` `{ action:"start", windowDays:7, confirm:true }` |
| Backfill 60 días | mismo endpoint `windowDays:60` |
| Estimación | `{ action:"estimate", windowDays:7 }` |
| Cancelar job | `{ action:"cancel", jobId }` |
| Import manual JSON | `{ action:"manual_json", payloadJson, confirm:true }` |

## Seguridad

- CSRF `state` + PKCE verifier con TTL 10 min en Setting temporal (no son tokens de usuario de larga vida).
- Refresh automático antes de expirar.
- Revocación best-effort al desconectar.
- **Deprecado:** cookies `auth_token`/`ct0` y GraphQL interno → HTTP **410** en `/api/import/live/sync`.
- Bookmarks ya importados no se borran.

## Fallback

Si no hay app aprobada o créditos:

1. Código y fixtures contractuales (`tests/fixtures/x/*`).
2. Importación manual de archivo JSON estilo API v2.
3. **No** scrapear con sesión del navegador.

## Verificación real

Solo se declara “import real verificado” tras OAuth interactivo del usuario y lectura observable de su cuenta. Esta misión deja la integración **code-complete + fixtures**.
