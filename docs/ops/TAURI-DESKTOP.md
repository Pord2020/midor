# Midor Desktop (Tauri 2)

App nativa de macOS (`.app` / `.dmg`) que envuelve Midor Studio: misma UI y APIs, vault Obsidian local.

## Requisitos (solo para *buildear*)

| Tool | Uso |
|------|-----|
| **Node.js 20+** | Build de Next + descarga del sidecar |
| **Rust** (`rustup`) | Compilar Tauri |
| **Xcode CLT** | `xcode-select --install` |
| **tar** | Extraer el tarball oficial de Node |

**Los usuarios del .dmg no necesitan Node instalado:** va embebido como sidecar Tauri.

```bash
# Rust (una vez)
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh
source "$HOME/.cargo/env"
```

## Desarrollo (ventana nativa + hot reload)

Desde `studio/`:

```bash
npm run tauri:dev
```

Eso:

1. Arranca `next dev -p 3456`
2. Compila el shell Rust
3. Abre **Midor Studio** apuntando a `http://localhost:3456`

El vault por defecto sigue siendo `MIDOR_VAULT_PATH` o `~/Documents/Midor/Second Brain`.

## Build del instalador (.app + .dmg)

```bash
npm run tauri:build
```

Pipeline:

1. `build:desktop`:
   - descarga **Node oficial** → `src-tauri/binaries/node-<triple>` (sidecar)
   - `next build` standalone → `src-tauri/resources/server`
   - rebuild de `better-sqlite3` con ese Node (ABI alineado)
2. `tauri build` empaqueta `externalBin: binaries/node` + resources → artefactos:

```
src-tauri/target/release/bundle/macos/Midor.app
src-tauri/target/release/bundle/dmg/Midor_0.1.0_*.dmg
```

### Runtime en release

Al abrir el `.app`:

1. Tauri resuelve el **Node sidecar** en `Contents/MacOS/node`
2. Ejecuta `node server.js` del bundle en `Contents/Resources/server`
3. SQLite en `~/Library/Application Support/studio.midor.app/midor.db`
4. Vault: `MIDOR_VAULT_PATH` o `~/Documents/Midor/Second Brain`
5. WebView → `http://127.0.0.1:3456`

Solo para debug: `MIDOR_NODE_PATH=/otra/ruta/node` fuerza otro binario.

### Sidecar Node

```bash
# Solo descargar (sin full build)
npm run desktop:fetch-node

# Ambas archs Mac (arm64 + x64)
MIDOR_FETCH_ALL_NODE=1 npm run desktop:fetch-node

# Fijar versión (debe coincidir con la del build si podés)
MIDOR_EMBED_NODE_VERSION=22.14.0 npm run build:desktop
```

Por defecto se usa `process.version` del Node con el que corrés el build.

## Variables de entorno útiles

| Variable | Efecto |
|----------|--------|
| `MIDOR_VAULT_PATH` | Ruta absoluta del vault Obsidian |
| `MIDOR_NODE_PATH` | Binario `node` a usar en release |
| `DATABASE_URL` | (solo web) en desktop lo setea Tauri al app data dir |
| `MIDOR_DESKTOP=1` | Activa `output: 'standalone'` en `next build` |

## Estructura

```
studio/
  src-tauri/           # shell Rust + iconos + tauri.conf.json
    resources/server/  # generado por build:desktop (no editar a mano)
  scripts/build-desktop.mjs
  next.config.ts       # standalone si MIDOR_DESKTOP=1
```

## Actualizaciones (vos + tu polola)

Ver guía completa: **[UPDATES.md](./UPDATES.md)**.

Resumen: GitHub Releases + `latest.json` firmado. La app muestra un banner y puede instalar sola.

La publicación local está retirada. `npm run tauri:build` sirve únicamente para
un smoke local y no autoriza subir sus artefactos. Los comandos históricos
`desktop:release` y `desktop:release-manifest` fallan cerrado.

El único publicador es `.github/workflows/release-desktop.yml`: exige CI y
Canary verdes para el SHA exacto de `main`, construye Intel y Apple Silicon y
verifica firma Developer ID, Gatekeeper, notarización, stapling y firma del
updater antes de crear un release inmutable. Las credenciales Apple se cargan
solo en ese workflow protegido.

## Limitaciones actuales

- Un build local no es distribuible: carece de los gates remotos y puede ser de una sola arquitectura.
- Un release público falla si no puede firmarse y notarizarse; no existe bypass “Abrir de todos modos”.
- Universo 3D usa WebView del sistema (funciona; probar en macOS 12+).
- Auto-update requiere repo con Releases públicos (o al menos assets descargables) y la clave privada al buildear.

## Troubleshooting

| Síntoma | Qué mirar |
|---------|-----------|
| Crash al abrir (SIGABRT en `did_finish_launching`) | El shell no encuentra `server.js`. Con el conf map, va en `$RESOURCE/server`. Sin map (builds viejos): `$RESOURCE/resources/server`. Override: `MIDOR_SERVER_DIR=…` |
| Ventana en blanco | ¿Puerto 3456 ocupado? ¿`npm run dev` falló? Log: `~/Library/Application Support/studio.midor.desktop/server.log` |
| Release: “Node sidecar no encontrado” | `npm run desktop:fetch-node` y rebuild |
| Release: server no abre :3456 | better-sqlite3 ABI → re-run `build:desktop` con el mismo Node major |
| `Cannot find module 'better-sqlite3-<hash>'` | Symlinks de Turbopack rotos en el bundle. `build:desktop` re-crea aliases relativos en `.next/node_modules` |
| Vault vacío | ¿Existe `~/Documents/Midor/Second Brain`? ¿Sync desde Capturar? |

### Layout runtime (release)

```
Midor.app/Contents/
  MacOS/midor          # shell Tauri
  MacOS/node           # sidecar
  Resources/
    server/            # Next standalone (map de resources/server → server)
      server.js
      .next/node_modules/better-sqlite3-<hash>  → ../../node_modules/better-sqlite3
```
