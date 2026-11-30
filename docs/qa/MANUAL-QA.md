# QA manual y funcional — Midor Studio 0.1.7

## Preparación

1. Crear una copia del SQLite y usar un vault de prueba o snapshot; no ejecutar acciones destructivas sobre `Second Brain` sin backup.
2. Configurar `MIDOR_VAULT_PATH`, proveedor y modelo. Confirmar en Settings que el proveedor efectivo no sea una fila legacy.
3. Tener una nota sintética con wikilink resuelto, otra con wikilink roto, una captura URL, un PDF pequeño y una colección temporal.
4. Ejecutar primero:

```bash
npm run test:unit
npx tsc --noEmit
npx eslint app components hooks lib scripts proxy.ts instrumentation.ts next.config.ts prisma.config.ts --no-error-on-unmatched-pattern
npx playwright test tests --reporter=list
```

## Matriz funcional

| Área | Pasos manuales | Resultado esperado |
| --- | --- | --- |
| Onboarding | Abrir `/`; ir a Settings; verificar proveedor/modelo; usar Probar | No se muestra key; prueba real informa 200 o error de canal/modelo accionable |
| Sync | Capturar nota nueva; sincronizar; provocar un archivo ilegible en copia; sincronizar de nuevo | Upsert correcto; sync parcial no purga nodos previos; `needsSync` queda pendiente |
| Captura URL | Capturar YouTube, X, GitHub y web; repetir la misma URL | Ruta segura, estado visible, no se duplica silenciosamente, `needsSync` informado |
| Documento | Subir PDF/TXT/DOCX pequeño; subir dos archivos con mismo título el mismo día | Markdown válido, sin sobrescritura, texto y metadatos visibles |
| Explorar | Buscar, paginar, filtrar por área/origen/media y cambiar sort | Conteo, estados vacíos y navegación conservan filtros |
| Ask | Pregunta corta y una compleja; observar status, fuentes, recursos y heartbeat | SSE fluye; citas navegan al nodo; timeout muestra acción y no rompe la página |
| Feed | Abrir Feed; pasar y profundizar un nodo; recargar | Estado persiste sin duplicar métricas; el nodo cambia de cola |
| Grafo | Abrir Grafo; seleccionar nodo; abrir detalle y volver | Links, nodos sin destino y estados vacíos se distinguen |
| Rutas/3D | Abrir `/paths`, `/paths/universe`; reducir movimiento; rotar/seleccionar nodo | Fallback usable sin WebGL, teclado y reduced-motion no bloquean |
| Aprendizaje | Generar tarjeta/currículo en copia; revisar JSON/estado | Errores parciales no borran currículo; timeout visible |
| Colecciones | Crear, editar, eliminar, agregar/quitar bookmark, compartir y revocar share | Conteos consistentes; share no expone más de lo esperado |
| Exportación | CSV/JSON/ZIP y exportación a vault permitido; intentar ruta fuera | Archivos válidos; path fuera devuelve 400 y no crea archivos |
| Media/preview | Abrir preview externo, imagen, video y descarga; probar redirect no permitido | Host allowlist; range 206 funciona; no hay proxy a red privada |
| X/YouTube | Consultar estado de OAuth/import/live sync en ausencia de keys | Error guiado, sin reintentos infinitos ni tokens en UI |
| Seguridad | Acceder desde host no loopback sin Basic Auth; probar headers falsos; rate-limit AI | 503/401 según configuración; forwarded spoofing no evade límite |
| Desktop | Build standalone, abrir DMG en usuario limpio, configurar key en Settings, reiniciar | No se requiere key embebida; secrets.env queda solo en Application Support; updater verifica firma |

## QA de estrés y resiliencia

```bash
npm run test:stress
```

Las pruebas reales de proveedor se ejecutan exclusivamente desde **Ajustes →
Probar conexión**, donde aplican presupuesto durable y rate limit. El comando
histórico `npm run llm:probe` falla cerrado y no realiza llamadas pagables.

Escenarios adicionales:

- 20–50 lecturas concurrentes de `/api/stats`, `/api/bookmarks`, `/api/trending`.
- Dos POST simultáneos a `/api/sync/vault`: uno debe recibir 409.
- Dos capturas del mismo URL: no deben corromper `_cola.md`.
- Pregunta Ask con modelo sin canal: debe activar fallback o cerrar en el timeout configurado.
- Cortar la conexión del navegador durante Ask: el servidor no debe registrar `Controller is already closed`.
- Ingesta de archivo de 25 MB exactos y uno mayor: 200/422 según contenido o 400 por límite; nunca 500 inesperado.

## Gate manual pendiente

La cobertura automatizada de DOM/API no sustituye la revisión visual en un navegador real ni la prueba del DMG instalado. Registrar para cada caso: build SHA/versión, proveedor/modelo, datos usados, resultado, captura y severidad.
