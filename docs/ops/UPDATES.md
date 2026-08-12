# Actualizaciones de Midor Desktop

Cómo vos y tu polola reciben updates cuando cambiás la app.

## Idea en 30 segundos

```
Vos hacés cambios → subís a GitHub → creás un tag v0.2.0
  → se genera DMG + latest.json firmado
  → al abrir Midor, aparece “hay update” → Instalar → reinicia
```

No hace falta que ella clone el repo. Solo usa el **.app / DMG**.

---

## 1. Una sola vez: repo + claves

### Repo GitHub

1. Repo público: **`Pord2020/midor`** (ya configurado).
2. En `src-tauri/tauri.conf.json` → `plugins.updater.endpoints`:

```json
"endpoints": [
  "https://github.com/Pord2020/midor/releases/latest/download/latest.json"
]
```

3. En `lib/desktop-updater.ts`: `MIDOR_GITHUB_REPO` default = `Pord2020/midor`.

### Clave de firma de updates (ya generada en tu Mac)

| Archivo | Uso |
|---------|-----|
| `~/.tauri/midor.key` | **PRIVADA** — nunca la subas a git ni se la pases a nadie |
| `~/.tauri/midor.key.pub` | Pública — ya está en `tauri.conf.json` como `pubkey` |

Si perdés la privada, **no podés firmar updates** para apps ya instaladas (habría que re-instalar desde cero con nueva key).

Guardá backup de `midor.key` en un password manager.

---

## 2. Publicar una versión nueva (vos)

### Opción A — Un comando (recomendado)

```bash
cd studio
export TAURI_SIGNING_PRIVATE_KEY_PATH="$HOME/.tauri/midor.key"
# reutiliza resources/server (rápido). Full next rebuild: sin MIDOR_SKIP…
MIDOR_SKIP_DESKTOP_BUILD=1 npm run desktop:release -- 0.1.4
```

Eso buildea arm64 firmado, genera `latest.json`, sube a GitHub Releases:
`dmg` + `Midor.app.tar.gz` + `.sig` + `latest.json`.

Al abrir Midor, el banner / Configuración → Actualizaciones puede instalar sola.

### Opción B — Tag + GitHub Actions

```bash
# version bump commit
git tag v0.2.0
git push origin main --tags
```

El workflow `.github/workflows/release-desktop.yml` buildea y publica el Release
(necesitás secrets de GitHub: `TAURI_SIGNING_PRIVATE_KEY`).

---

## 3. Qué ve tu polola

1. Abre Midor (ya instalado).
2. Si hay release más nuevo: **banner abajo a la derecha** “Midor vX disponible”.
3. O en **Configuración → Actualizaciones → Buscar actualizaciones**.
4. **Instalar** → descarga firmada → reinicia sola.

Su vault, API key y `midor.db` **no se borran** (viven en Application Support).

---

## 4. Primera instalación (ella)

### Opción recomendada — gift build (llegar y usar)

```bash
cd studio
MIDOR_BUNDLE_XAI_KEY='…' npm run desktop:gift   # opt-in explícito; arma dist/*.dmg
```

1. Le pasás el **.dmg** de `studio/dist/` (AirDrop / Drive).
2. Arrastra Midor a Aplicaciones.
3. Primera vez: clic derecho → **Abrir** (Gatekeeper, si no está notarizado).
4. **No pega API key** — el build gift siembra Grok al primer arranque.
5. (Opcional) Settings → ruta de su vault Obsidian.

### Opción Releases (sin key embebida)

1. Le pasás el link del **Release** (o del repo → Releases).
2. Descarga el **.dmg**, arrastra a Applications.
3. Primera vez: clic derecho → Abrir (Gatekeeper, si no está notarizado).
4. Settings → su vault + su API key (solo si el DMG no es gift).

---

## 5. Checklist de cada release

- [ ] Subir versión en `package.json` y `src-tauri/tauri.conf.json`
- [ ] Commit de cambios
- [ ] `TAURI_SIGNING_PRIVATE_KEY` presente al buildear
- [ ] Subir a GitHub Release: `dmg`, `app.tar.gz`, `app.tar.gz.sig`, `latest.json`
- [ ] Probar en tu Mac: Configuración → Buscar actualizaciones

---

## 6. Fallbacks

| Situación | Qué hacer |
|-----------|-----------|
| Auto-update falla | Descargar DMG nuevo de Releases a mano |
| Repo privado | El updater no puede bajar sin auth; usá repo **público** o releases públicos |
| Sin red | No chequea; al reconectar sí |
| Cambiaste la pubkey | Builds viejos no aceptan updates nuevos → re-instalar DMG |

---

## 7. Archivos tocados

| Archivo | Rol |
|---------|-----|
| `src-tauri/tauri.conf.json` | `createUpdaterArtifacts`, `pubkey`, `endpoints` |
| `tauri-plugin-updater` + `process` | Check / install / relaunch |
| `components/app-updater.tsx` | UI banner + Settings |
| `scripts/publish-release-manifest.mjs` | Arma `latest.json` |
| `.github/workflows/release-desktop.yml` | CI opcional |
