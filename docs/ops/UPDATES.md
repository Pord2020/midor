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

### Clave de firma del updater

| Archivo | Uso |
|---------|-----|
| `~/.tauri/midor.key` | **PRIVADA** — nunca la subas a git ni se la pases a nadie |
| `~/.tauri/midor.key.pub` | Pública — debe corresponder al `pubkey` de `tauri.conf.json` |

Si perdés la privada, **no podés firmar updates** para apps ya instaladas (habría que re-instalar desde cero con nueva key).

Guardá backup de `midor.key` en un password manager.

---

## 2. Publicar una versión nueva (vos)

### Único camino — tag + GitHub Actions

```bash
# version bump commit
git tag v0.2.0
git push origin main --tags
```

El workflow `.github/workflows/release-desktop.yml` buildea y publica el Release.
Falla cerrado si falta cualquiera de estos secrets: firma del updater,
certificado Developer ID, identidad de firma y credenciales de notarización
Apple (`APPLE_ID`, password específico y Team ID).

También exige CI y Canary verdes para el SHA exacto, reconstruye Intel y Apple
Silicon, rechaza tags movidos/releases existentes y genera un `latest.json` con
ambas plataformas. `desktop:release` y `desktop:release-manifest` se conservan
solo como avisos fail-closed: no construyen ni publican.

Al abrir Midor, el banner / Configuración → Actualizaciones puede instalar sola.

---

## 3. Qué ve tu polola

1. Abre Midor (ya instalado).
2. Si hay release más nuevo: **banner abajo a la derecha** “Midor vX disponible”.
3. O en **Configuración → Actualizaciones → Buscar actualizaciones**.
4. **Instalar** → descarga firmada → reinicia sola.

Su vault, API key y `midor.db` **no se borran** (viven en Application Support).

---

## 4. Primera instalación (ella)

### Instalación desde Releases (BYOK)

1. Le pasás el link del **Release** (o del repo → Releases).
2. Descarga el **.dmg**, arrastra a Applications.
3. macOS debe abrirlo sin excepciones manuales porque el release público tiene
   que estar firmado y notarizado.
4. El onboarding obligatorio conecta su vault y su propia API key.

El comando histórico `desktop:gift` falla de forma deliberada. Una clave
reutilizable dentro de un DMG puede extraerse y vaciar la cuota del dueño. Midor
solo distribuye builds sin credenciales; una futura activación cero-fricción
deberá emitir credenciales individuales, limitadas y revocables.

---

## 5. Checklist de cada release

- [ ] Subir versión en `package.json` y `src-tauri/tauri.conf.json`
- [ ] Commit de cambios
- [ ] Canary del SHA candidato verde y restore sintético verificado
- [ ] `npm audit`, tests, build y journeys verdes
- [ ] `TAURI_SIGNING_PRIVATE_KEY` presente al buildear
- [ ] Developer ID + notarización + stapling verificados sobre el hash candidato
- [ ] Subir a GitHub Release: `dmg`, `app.tar.gz`, `app.tar.gz.sig`, `latest.json`
- [ ] Probar instalación/update/rollback en Mac limpio antes de promover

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
| `scripts/publish-release-manifest.mjs` | Retirado: falla cerrado para impedir manifests incompletos |
| `.github/workflows/release-desktop.yml` | Único publicador; arma y valida `latest.json` |
