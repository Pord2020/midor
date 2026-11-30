# Gates externos de la hotfix 0.1.9

Este documento separa controles reproducibles del repositorio de pruebas que
requieren una cuenta, hardware o identidad del usuario. Ningún gate puede
marcarse verde por un mock, un HTTP 200 o una captura.

## Evidencia ejecutada el 2026-09-01

| Gate | Estado | Evidencia |
|---|---|---|
| MCP protocolo stdio | PASS | Cliente SDK contra SQLite sintético: 12 tools, `midor_health` con `ok=true` y `writeTools=false` |
| MCP desde Codex CLI | PASS | Codex 0.151 invocó realmente `midor_health` en configuración efímera y respondió `MCP_MIDOR_OK` |
| MCP transporte Claude Code | PASS | Claude Code 2.1.226, con config-dir temporal, mostró `midor … Connected` |
| MCP tool call desde Claude | BLOQUEADO EXTERNO | La sesión OAuth local de Claude expiró y no pudo renovarse; no se modificó la configuración global |
| OAuth X e import 7/60 días | BLOQUEADO HUMANO | Requiere app X Developer, consentimiento interactivo y una cuenta autorizada |
| OpenAI, Anthropic, xAI y Gemini reales | BLOQUEADO HUMANO | Requiere una key/cuota deliberadamente suministrada por el usuario; no se leen credenciales existentes ni se cobra consumo sin ese acto |
| Mac limpio + update/rollback | BLOQUEADO HARDWARE | Requiere otro Mac o VM limpia y el artefacto candidato exacto |
| VoiceOver físico | BLOQUEADO HUMANO | Requiere recorrido auditivo/teclado por una persona sobre el DMG candidato |
| Firma y notarización Apple | BLOQUEADO IDENTIDAD | Requiere certificado Developer ID, credenciales notariales y verificación del ticket |

## Recetas sin persistir configuración

Las pruebas MCP deben apuntar a una DB sintética creada con `npm run db:empty`.
Codex se ejecuta con `--ephemeral --ignore-user-config` y overrides
`mcp_servers.midor.*`. Para Claude se usa un `CLAUDE_CONFIG_DIR` temporal,
`mcp add --scope user`, `mcp list` y luego se elimina todo el directorio.
Nunca se apunta a la DB o vault de la persona durante un smoke de release.

## Evidencia exigida para proveedores y X

Por cada proveedor IA: key creada para QA, techo de gasto bajo, modelo de texto y
multimodal habilitado, una llamada mínima, una imagen sintética, cancelación,
rechazo de key inválida, comprobación del contador diario y eliminación de la
key desde Midor. El recibo registra proveedor/modelo, hora, códigos HTTP y
conteo, nunca la key ni el cuerpo privado.

Para X: callback exacto, PKCE/state, scopes visibles, importaciones 7 y 60 días,
segunda ejecución idempotente, cancelación, 429, desconexión/revocación y link
de un hilo con respuestas. El usuario debe ver recursos/costo máximo antes de
confirmar. No se usan cookies internas ni GraphQL privado.

## Instalación candidata

El artefacto solo puede promoverse si `codesign --verify --deep --strict`,
`spctl --assess --type execute` y `xcrun stapler validate` pasan sobre el mismo
hash publicado. En un Mac limpio se prueba: instalación, onboarding completo,
reinicio, migración de copia sintética 0.1.8, port-squat, update, restore y
forward-fix. Cualquier pérdida de datos, secreto en logs o bypass de sesión
detiene la promoción.
