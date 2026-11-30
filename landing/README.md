# Midor — landing

Sitio público de Midor para explicar el producto y descargar la aplicación de
macOS. Está construido con React, vinext y el runtime de Cloudflare Sites.

## Prerequisites

- Node.js `>=22.13.0`

## Desarrollo

```bash
npm install
npm run dev
npm run build
npm test
npm run lint
```

La landing no usa base de datos, cookies ni autenticación. Las capturas de
`public/product/` provienen de una instancia local de Midor cargada sólo con
datos sintéticos.

## Verificación visual

Con el servidor local en `http://localhost:3000`, desde el checkout padre de
Midor se puede ejecutar:

```bash
node landing/scripts/qa-site.mjs
```

El journey comprueba escritorio y móvil, accesibilidad Axe, enlaces de descarga,
desbordes y la preferencia de movimiento reducido.
