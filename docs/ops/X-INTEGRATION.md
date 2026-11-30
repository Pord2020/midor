# Integración oficial con X

## Contrato

- OAuth 2.0 Authorization Code + **PKCE S256**
- Scopes mínimos: `bookmark.read` `tweet.read` `users.read` `offline.access`
- Endpoints: `GET /2/users/me`, `GET /2/users/{id}/bookmarks`, `GET /2/tweets/{id}` y una página de `GET /2/tweets/search/recent` con `conversation_id:` al capturar un post.
- Rate limit documentado: **180 req / 15 min / usuario**
- Costo: la API de X es de pago. Owned Reads se cobran actualmente a **US$0,001 por recurso devuelto**, no por request; la UI muestra solicitudes orientativas y el precio unitario, no un total inventado. Ver [docs.x.com](https://docs.x.com/x-api/getting-started/pricing).
- La lectura de un post público y su conversación no es Owned Read: el precio publicado es **US$0,005 por Post Read**. Midor limita cada captura a un lookup + una página reciente (máximo 26 recursos / US$0,130 bruto antes de deduplicación diaria) y registra el consumo estimado en la nota. El valor efectivo se confirma en X Developer Console.

## Configuración

1. Crear app en el [Portal de Desarrolladores](https://developer.x.com/en/portal/dashboard).
2. En la app desktop, callback exacto:
   `http://127.0.0.1:3456/api/import/x-oauth/callback`. No lo reemplaces por
   `localhost`: X compara el URI completo y Midor navega explícitamente al IP
   loopback. En desarrollo web, copia el origin exacto que muestra Ajustes.
3. En **Configuración → X OAuth 2.0**:
   - Guardar Client ID (y secret si aplica; nunca al navegador en runtime de authorize).
   - **Conectar X** → flujo PKCE.
4. Tokens access/refresh van a `secrets.env` del app data desktop (o env), **no** a SQLite en claro ni al vault.

## Acciones de producto

| Acción | Dónde |
|--------|--------|
| Conectar / Desconectar | Settings |
| Procesar bookmarks 7 días | Capturar / API `POST /api/import/x-oauth/sync` `{ action:"start", windowDays:7, confirm:true }`; responde 202 y se consulta por `jobId` |
| Backfill 60 días | mismo endpoint `windowDays:60` |
| Estimación | `{ action:"estimate", windowDays:7 }` |
| Cancelar job | `{ action:"cancel", jobId }` |
| Import manual JSON | `{ action:"manual_json", payloadJson, confirm:true }` |
| Capturar link de un post | `/api/ingest/url`: lookup oficial, detección de posts del mismo autor dentro de `conversation_id` y selección IA de hasta 5 respuestas que agreguen valor |

## Links, hilos y respuestas

- Sólo se aceptan URLs `x.com`/`twitter.com` con un ID de post; parámetros de tracking se eliminan de la URL canónica.
- Se solicita el post enlazado y como máximo 25 posts de una página de búsqueda reciente de la misma conversación.
- Un hilo se marca sólo cuando X devuelve al menos dos posts visibles del autor original en esa conversación.
- La IA recibe texto acotado y trata los posts como contenido no confiable. Sólo puede seleccionar IDs realmente devueltos por X; no puede inventar comentarios ni autores.
- La misma captura enriquecida se reutiliza localmente. Repetir el enlace no vuelve a consumir X ni IA ni pisa observaciones escritas por el usuario.
- Cancelar la petición HTTP aborta tanto X como el proveedor IA.
- La búsqueda reciente no garantiza respuestas antiguas, privadas, eliminadas o no visibles para la cuenta. La nota lo declara de forma explícita.

## Seguridad

- CSRF `state` + PKCE verifier con TTL 10 min en Setting temporal (no son tokens de usuario de larga vida).
- Callback exacto del origin actual; un `redirect_uri` distinto se rechaza.
- Refresh automático antes de expirar.
- Revocación best-effort al desconectar.
- **Retirado:** cookies `auth_token`/`ct0` y GraphQL interno → HTTP **410** en `/api/import/live`, `/api/import/live/sync` y `/api/import/twitter`. `DELETE /api/import/live` limpia solo credenciales/schedule legacy y conserva bookmarks.
- Bookmarks ya importados no se borran.

## Jobs, cancelación y reanudación

- El start devuelve de inmediato un job `pending/running`; la UI consulta su estado y permite cancelar mientras está activo.
- Cancelar marca el job y aborta fetch/backoff en curso dentro del proceso desktop.
- `rate_limit_exhausted` y `max_pages` quedan `paused`, nunca `done`; una nueva confirmación reanuda el mismo job desde su cursor.
- Solo `end` o `cutoff` actualizan `x_last_sync` y permiten mostrar sincronización completa.

## Fallback

Si no hay app aprobada o créditos:

1. Código y fixtures contractuales (`tests/fixtures/x/*`).
2. Importación manual de archivo JSON estilo API v2.
3. **No** scrapear con sesión del navegador.

Para un link individual, sin OAuth la URL igual queda capturada como fuente, pero no se atribuyen texto, hilo ni comentarios. Si el lookup funciona y la búsqueda de conversación no, se conserva sólo el post verificado. Si la IA falla, se muestran los posts recuperados y una heurística de interacción claramente marcada como pendiente de evaluación semántica.

## Verificación real

Solo se declara “import real verificado” tras OAuth interactivo del usuario y lectura observable de su cuenta. Esta misión deja la integración **code-complete + fixtures**.
