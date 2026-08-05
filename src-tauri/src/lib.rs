//! Midor Desktop (Tauri 2)
//!
//! Dev: espera a `next dev` (beforeDevCommand) en :3456.
//! Release: arranca Next standalone con el **Node sidecar** embebido
//! (`bundle.externalBin = binaries/node`) y la WebView en http://127.0.0.1:3456.

use std::net::TcpStream;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;
use std::thread;
use std::time::Duration;

use tauri::{AppHandle, Manager, RunEvent};

const PORT: u16 = 3456;
const HOST: &str = "127.0.0.1";

struct ServerProcess(Mutex<Option<Child>>);

fn port_open() -> bool {
  TcpStream::connect((HOST, PORT)).is_ok()
}

fn wait_for_port(attempts: u32, sleep_ms: u64) -> bool {
  for _ in 0..attempts {
    if port_open() {
      return true;
    }
    thread::sleep(Duration::from_millis(sleep_ms));
  }
  false
}

fn default_vault_path() -> PathBuf {
  if let Ok(p) = std::env::var("MIDOR_VAULT_PATH") {
    return PathBuf::from(p);
  }
  if let Some(home) = dirs_next::home_dir() {
    return home.join("Documents/Midor/Second Brain");
  }
  PathBuf::from("Second Brain")
}

/// Localiza el Node embebido (sidecar Tauri) o un override de entorno.
///
/// En el .app de macOS, `externalBin` deja el binario como `Contents/MacOS/node`
/// junto al ejecutable principal (sin sufijo de triple).
fn resolve_node_bin(app: &AppHandle) -> Result<PathBuf, String> {
  if let Ok(p) = std::env::var("MIDOR_NODE_PATH") {
    let pb = PathBuf::from(&p);
    if pb.is_file() {
      return Ok(pb);
    }
    return Err(format!("MIDOR_NODE_PATH no es un archivo: {p}"));
  }

  // 1) Junto al ejecutable (layout normal de externalBin)
  if let Ok(exe) = std::env::current_exe() {
    if let Some(dir) = exe.parent() {
      for name in ["node", "node.exe"] {
        let candidate = dir.join(name);
        if candidate.is_file() {
          log::info!("Node sidecar (exe dir): {}", candidate.display());
          return Ok(candidate);
        }
      }
    }
  }

  // 2) macOS: Contents/Resources → Contents/MacOS/node
  if let Ok(resource_dir) = app.path().resource_dir() {
    if let Some(contents) = resource_dir.parent() {
      let macos_node = contents.join("MacOS").join("node");
      if macos_node.is_file() {
        log::info!("Node sidecar (MacOS): {}", macos_node.display());
        return Ok(macos_node);
      }
    }
    // 3) Algunas configs copian externalBin bajo Resources
    for rel in ["node", "binaries/node", "../MacOS/node"] {
      let candidate = resource_dir.join(rel);
      if candidate.is_file() {
        log::info!("Node sidecar (resource): {}", candidate.display());
        return Ok(candidate);
      }
    }
  }

  // 4) Dev / fallback: binaries/ en el proyecto (tauri dev no empaqueta sidecar)
  if cfg!(debug_assertions) {
    if let Ok(resource) = app.path().resource_dir() {
      // try walk up to src-tauri/binaries
      let mut dir = resource.as_path();
      for _ in 0..6 {
        let bins = dir.join("binaries");
        if bins.is_dir() {
          if let Some(p) = find_dev_sidecar(&bins) {
            log::info!("Node sidecar (dev binaries): {}", p.display());
            return Ok(p);
          }
        }
        if let Some(parent) = dir.parent() {
          dir = parent;
        } else {
          break;
        }
      }
    }
    // cwd-relative when running from src-tauri
    for triple in [
      "aarch64-apple-darwin",
      "x86_64-apple-darwin",
      "x86_64-unknown-linux-gnu",
      "aarch64-unknown-linux-gnu",
    ] {
      let p = PathBuf::from(format!("binaries/node-{triple}"));
      if p.is_file() {
        return Ok(p.canonicalize().unwrap_or(p));
      }
      let p2 = PathBuf::from(format!("src-tauri/binaries/node-{triple}"));
      if p2.is_file() {
        return Ok(p2.canonicalize().unwrap_or(p2));
      }
    }
  }

  Err(
    "No se encontró el Node sidecar embebido.\n\
     Ejecutá `npm run build:desktop` (descarga binaries/node-*) y volvé a `tauri build`.\n\
     Override temporal: MIDOR_NODE_PATH=/ruta/a/node"
      .into(),
  )
}

fn find_dev_sidecar(bins: &Path) -> Option<PathBuf> {
  for triple in [
    "aarch64-apple-darwin",
    "x86_64-apple-darwin",
    "x86_64-unknown-linux-gnu",
    "aarch64-unknown-linux-gnu",
  ] {
    let p = bins.join(format!("node-{triple}"));
    if p.is_file() {
      return Some(p);
    }
  }
  let plain = bins.join("node");
  if plain.is_file() {
    return Some(plain);
  }
  None
}

/// First-run: copy bundled gift seed → app-data secrets.env (if missing).
///
/// Look order:
/// 1. `$RESOURCE/server/seed-secrets.env` (next to server.js)
/// 2. `$RESOURCE/seed-secrets.env`
/// 3. `$RESOURCE/resources/seed-secrets.env` (legacy layout)
fn seed_secrets_if_needed(secrets_path: &Path, server_dir: &Path, app: &AppHandle) {
  if secrets_path.is_file() {
    return;
  }

  let mut candidates: Vec<PathBuf> = vec![
    server_dir.join("seed-secrets.env"),
    server_dir.join("resources").join("seed-secrets.env"),
  ];

  if let Ok(resource_dir) = app.path().resource_dir() {
    candidates.push(resource_dir.join("seed-secrets.env"));
    candidates.push(resource_dir.join("server").join("seed-secrets.env"));
    candidates.push(resource_dir.join("resources").join("seed-secrets.env"));
  }

  for src in candidates {
    if !src.is_file() {
      continue;
    }
    match std::fs::copy(&src, secrets_path) {
      Ok(n) => {
        #[cfg(unix)]
        {
          use std::os::unix::fs::PermissionsExt;
          let _ = std::fs::set_permissions(secrets_path, std::fs::Permissions::from_mode(0o600));
        }
        log::info!(
          "Gift seed → secrets.env ({} bytes from {})",
          n,
          src.display()
        );
        return;
      }
      Err(e) => log::warn!("No se pudo copiar seed {}: {e}", src.display()),
    }
  }
}

/// Parse simple KEY=VALUE secrets.env (quotes optional).
fn load_secrets_env(path: &Path) -> Vec<(String, String)> {
  let Ok(raw) = std::fs::read_to_string(path) else {
    return Vec::new();
  };
  let mut out = Vec::new();
  for line in raw.lines() {
    let line = line.trim();
    if line.is_empty() || line.starts_with('#') {
      continue;
    }
    let Some((k, v)) = line.split_once('=') else {
      continue;
    };
    let key = k.trim().to_string();
    let mut val = v.trim().to_string();
    if (val.starts_with('"') && val.ends_with('"'))
      || (val.starts_with('\'') && val.ends_with('\''))
    {
      val = val[1..val.len().saturating_sub(1)].to_string();
    }
    if !key.is_empty() && !val.is_empty() {
      out.push((key, val));
    }
  }
  out
}

/// Localiza el directorio del servidor Next empaquetado.
///
/// Tauri con `"resources": ["resources/server"]` preserva la ruta relativa
/// → `$RESOURCE/resources/server`. Con un map (`"resources/server" → "server"`)
/// queda en `$RESOURCE/server`. Probamos ambos (y un override de entorno).
fn resolve_server_dir(app: &AppHandle) -> Result<PathBuf, String> {
  if let Ok(p) = std::env::var("MIDOR_SERVER_DIR") {
    let pb = PathBuf::from(&p);
    if pb.join("server.js").is_file() {
      return Ok(pb);
    }
    return Err(format!("MIDOR_SERVER_DIR no contiene server.js: {p}"));
  }

  let resource_dir = app
    .path()
    .resource_dir()
    .map_err(|e| format!("resource_dir: {e}"))?;

  // Orden: layout deseado primero, luego el que genera el conf actual.
  for rel in ["server", "resources/server"] {
    let dir = resource_dir.join(rel);
    if dir.join("server.js").is_file() {
      log::info!("Server dir: {}", dir.display());
      return Ok(dir);
    }
  }

  Err(format!(
    "No se encontró el servidor empaquetado bajo {}.\n\
     Busqué server/server.js y resources/server/server.js.\n\
     Ejecutá `npm run build:desktop` antes de `tauri build`.",
    resource_dir.display()
  ))
}

/// Arranca (o espera) el servidor Next de Midor.
fn ensure_server(app: &AppHandle) -> Result<(), String> {
  if port_open() {
    log::info!("Midor server ya está en {HOST}:{PORT}");
    return Ok(());
  }

  // En debug, beforeDevCommand (`npm run dev`) levanta Next — solo esperamos.
  if cfg!(debug_assertions) {
    log::info!("Esperando next dev en {HOST}:{PORT}…");
    if wait_for_port(180, 250) {
      return Ok(());
    }
    return Err(format!(
      "Next.js no respondió en http://{HOST}:{PORT}. ¿Falló `npm run dev`?"
    ));
  }

  // Release: servidor standalone + Node sidecar
  let server_dir = resolve_server_dir(app)?;

  let data_dir = app
    .path()
    .app_data_dir()
    .map_err(|e| format!("app_data_dir: {e}"))?;
  std::fs::create_dir_all(&data_dir).map_err(|e| format!("mkdir data: {e}"))?;
  let db_path = data_dir.join("midor.db");
  // Primer arranque: DB limpia (sin taxonomía ni claves del desarrollador).
  // Preferimos empty.db (solo schema). Nunca copiar dev.db con datos ajenos
  // en distribución — cada usuario indexa su propio vault Obsidian.
  // Override dev: MIDOR_SEED_DEV_DB=1 copia prisma/dev.db empaquetado.
  if !db_path.is_file() {
    let seed_dev = std::env::var("MIDOR_SEED_DEV_DB").ok().as_deref() == Some("1");
    let empty = server_dir.join("prisma").join("empty.db");
    let bundled_dev = server_dir.join("prisma").join("dev.db");
    let source = if seed_dev && bundled_dev.is_file() {
      Some(bundled_dev)
    } else if empty.is_file() {
      Some(empty)
    } else if bundled_dev.is_file() {
      // Fallback legacy: better empty tables than crash; user can wipe.
      log::warn!("empty.db ausente — usando dev.db empaquetado (solo dev).");
      Some(bundled_dev)
    } else {
      None
    };
    if let Some(src) = source {
      match std::fs::copy(&src, &db_path) {
        Ok(n) => log::info!("DB inicial desde {} ({} bytes)", src.display(), n),
        Err(e) => log::warn!("No se pudo copiar DB plantilla: {e}"),
      }
    } else {
      log::warn!("Sin plantilla de DB — el schema puede faltar hasta db push.");
    }
  }
  let log_path = data_dir.join("server.log");
  let vault = default_vault_path();

  let node = resolve_node_bin(app)?;
  log::info!(
    "Arrancando Midor server\n  node={}\n  cwd={}\n  db={}\n  vault={}\n  log={}",
    node.display(),
    server_dir.display(),
    db_path.display(),
    vault.display(),
    log_path.display()
  );

  let log_file = std::fs::OpenOptions::new()
    .create(true)
    .append(true)
    .open(&log_path)
    .map_err(|e| format!("no se pudo abrir {}: {e}", log_path.display()))?;
  let log_err = log_file
    .try_clone()
    .map_err(|e| format!("clone log fd: {e}"))?;

  // secrets.env en app-data. Gift builds ship seed-secrets.env inside the
  // server bundle; first launch copies it so she never pastes an API key.
  // Never overwrite an existing secrets.env (user/custom keys win).
  let secrets_path = data_dir.join("secrets.env");
  seed_secrets_if_needed(&secrets_path, &server_dir, app);
  let secret_pairs = load_secrets_env(&secrets_path);

  let mut cmd = Command::new(&node);
  cmd
    .arg("server.js")
    .current_dir(&server_dir)
    .env("PORT", PORT.to_string())
    .env("HOSTNAME", HOST)
    .env("NODE_ENV", "production")
    .env(
      "DATABASE_URL",
      format!("file:{}", db_path.to_string_lossy()),
    )
    .env("MIDOR_VAULT_PATH", vault.as_os_str())
    .env("MIDOR_APP_DATA", data_dir.as_os_str())
    // Evitar que el sidecar herede un NODE_OPTIONS raro del sistema
    .env_remove("NODE_OPTIONS")
    .stdout(Stdio::from(log_file))
    .stderr(Stdio::from(log_err));

  for (k, v) in &secret_pairs {
    cmd.env(k, v);
  }

  let child = cmd
    .spawn()
    .map_err(|e| {
      format!(
        "No se pudo lanzar el Node sidecar ({}): {e}",
        node.display()
      )
    })?;

  if let Some(state) = app.try_state::<ServerProcess>() {
    *state.0.lock().map_err(|e| e.to_string())? = Some(child);
  }

  if wait_for_port(120, 150) {
    return Ok(());
  }
  Err(format!(
    "El servidor Midor no abrió el puerto {PORT}.\n\
     Revisá better-sqlite3 (rebuild con el sidecar en build:desktop).\n\
     Log: {}",
    log_path.display()
  ))
}

fn kill_server(app: &AppHandle) {
  if let Some(state) = app.try_state::<ServerProcess>() {
    if let Ok(mut guard) = state.0.lock() {
      if let Some(mut child) = guard.take() {
        let _ = child.kill();
        let _ = child.wait();
        log::info!("Midor server detenido");
      }
    }
  }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  tauri::Builder::default()
    .plugin(tauri_plugin_opener::init())
    .plugin(tauri_plugin_process::init())
    .plugin(tauri_plugin_updater::Builder::new().build())
    .manage(ServerProcess(Mutex::new(None)))
    .setup(|app| {
      if cfg!(debug_assertions) {
        app.handle().plugin(
          tauri_plugin_log::Builder::default()
            .level(log::LevelFilter::Info)
            .build(),
        )?;
      }

      let handle = app.handle().clone();
      if let Err(e) = ensure_server(&handle) {
        log::error!("{e}");
        if !cfg!(debug_assertions) {
          return Err(e.into());
        }
      }

      Ok(())
    })
    .build(tauri::generate_context!())
    .expect("error while building Midor Tauri app")
    .run(|app_handle, event| {
      if let RunEvent::Exit = event {
        kill_server(app_handle);
      }
    });
}
