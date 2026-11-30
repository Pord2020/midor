//! Midor Desktop (Tauri 2)
//!
//! Dev: espera a `next dev` (beforeDevCommand) en :3456.
//! Release: arranca Next standalone con el **Node sidecar** embebido
//! (`bundle.externalBin = binaries/node`) y la WebView en http://127.0.0.1:3456.

use std::net::TcpStream;
use std::io::{BufRead, BufReader, Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::Duration;

use tauri::{AppHandle, Manager, RunEvent};
use rand::{RngCore, rngs::OsRng};
use sha2::{Digest, Sha256};

const PORT: u16 = 3456;
const HOST: &str = "127.0.0.1";

struct ServerProcess(Mutex<Option<Child>>);

const MAX_LOG_BYTES: u64 = 5 * 1024 * 1024;
const LOG_RETENTION: usize = 5;

fn port_open(port: u16) -> bool {
  TcpStream::connect((HOST, port)).is_ok()
}

fn wait_for_port(port: u16, attempts: u32, sleep_ms: u64) -> bool {
  for _ in 0..attempts {
    if port_open(port) {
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

fn rotate_log(path: &Path) -> Result<(), String> {
  let size = std::fs::metadata(path).map(|m| m.len()).unwrap_or(0);
  if size < MAX_LOG_BYTES { return Ok(()); }
  for index in (1..LOG_RETENTION).rev() {
    let from = path.with_extension(format!("log.{index}"));
    let to = path.with_extension(format!("log.{}", index + 1));
    if from.exists() { let _ = std::fs::rename(from, to); }
  }
  std::fs::rename(path, path.with_extension("log.1"))
    .map_err(|e| format!("no se pudo rotar server.log: {e}"))
}

fn redact_log_line(input: &str, redactions: &[String]) -> String {
  let mut safe = input.to_string();
  for secret in redactions {
    if !secret.is_empty() { safe = safe.replace(secret, "[REDACTED]"); }
  }

  // Defense in depth for diagnostics produced by framework/dependencies. The
  // known secret values above remain the primary boundary; these markers stop
  // common credentials that were not part of secrets.env from reaching disk.
  for marker in ["bearer ", "api_key=", "apikey=", "token=", "password=", "secret="] {
    let mut scan_from = 0;
    loop {
      let lowercase = safe[scan_from..].to_ascii_lowercase();
      let Some(relative_start) = lowercase.find(marker) else { break };
      let start = scan_from + relative_start;
      let value_start = start + marker.len();
      let value_end = safe[value_start..]
        .find(|ch: char| ch.is_whitespace() || [',', ';', '"', '\''].contains(&ch))
        .map(|offset| value_start + offset)
        .unwrap_or(safe.len());
      if value_end == value_start { break; }
      safe.replace_range(value_start..value_end, "[REDACTED]");
      scan_from = value_start + "[REDACTED]".len();
      if scan_from >= safe.len() { break; }
    }
  }
  safe
}

fn append_log_line(path: &Path, safe: &str) -> Result<(), String> {
  let current = std::fs::metadata(path).map(|m| m.len()).unwrap_or(0);
  if current.saturating_add(safe.len() as u64 + 1) > MAX_LOG_BYTES {
    rotate_log(path)?;
  }
  let mut file = std::fs::OpenOptions::new().create(true).append(true).open(path)
    .map_err(|e| format!("no se pudo abrir server.log: {e}"))?;
  #[cfg(unix)]
  {
    use std::os::unix::fs::PermissionsExt;
    std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o600))
      .map_err(|e| format!("no se pudo proteger server.log: {e}"))?;
  }
  writeln!(file, "{safe}").map_err(|e| format!("no se pudo escribir server.log: {e}"))
}

fn truncate_log_line(mut safe: String) -> String {
  const MAX_LINE_BYTES: usize = 16 * 1024;
  if safe.len() <= MAX_LINE_BYTES { return safe; }
  let mut end = MAX_LINE_BYTES;
  while !safe.is_char_boundary(end) { end -= 1; }
  safe.truncate(end);
  safe.push_str(" [TRUNCATED]");
  safe
}

fn spawn_redacted_log<R: Read + Send + 'static>(
  reader: R,
  path: PathBuf,
  redactions: Vec<String>,
  writer_lock: Arc<Mutex<()>>,
) {
  thread::spawn(move || {
    for line in BufReader::new(reader).lines().map_while(Result::ok) {
      let safe = truncate_log_line(redact_log_line(&line, &redactions));
      let Ok(_guard) = writer_lock.lock() else { return };
      let _ = append_log_line(&path, &safe);
    }
  });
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
fn ensure_server(app: &AppHandle, session_token: Option<&str>) -> Result<u16, String> {
  // En debug, beforeDevCommand (`npm run dev`) levanta Next — solo esperamos.
  if cfg!(debug_assertions) {
    if port_open(PORT) {
      log::info!("Next dev disponible en {HOST}:{PORT}");
      return Ok(PORT);
    }
    log::info!("Esperando next dev en {HOST}:{PORT}…");
    if wait_for_port(PORT, 180, 250) {
      return Ok(PORT);
    }
    return Err(format!(
      "Next.js no respondió en http://{HOST}:{PORT}. ¿Falló `npm run dev`?"
    ));
  }

  let session_token = session_token.ok_or("Falta nonce de sesión desktop")?;
  // X OAuth requires the redirect URI (including port) to exactly match the
  // registered callback. Keep 3456 stable and fail closed if another process
  // already owns it; the nonce proof below also closes a bind race.
  if port_open(PORT) {
    return Err(format!(
      "El puerto local {PORT} ya está ocupado. Cierra el otro proceso antes de abrir Midor."
    ));
  }

  // Release: servidor standalone + Node sidecar
  let server_dir = resolve_server_dir(app)?;

  let data_dir = if let Ok(override_dir) = std::env::var("MIDOR_APP_DATA") {
    PathBuf::from(override_dir)
  } else {
    app
      .path()
      .app_data_dir()
      .map_err(|e| format!("app_data_dir: {e}"))?
  };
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
    } else {
      None
    };
    if let Some(src) = source {
      match std::fs::copy(&src, &db_path) {
        Ok(n) => log::info!("DB inicial desde {} ({} bytes)", src.display(), n),
        Err(e) => log::warn!("No se pudo copiar DB plantilla: {e}"),
      }
    } else {
      return Err("El bundle no contiene prisma/empty.db; se cancela el arranque para no usar una DB de desarrollo.".into());
    }
  }
  let log_path = data_dir.join("server.log");
  let vault = default_vault_path();

  let node = resolve_node_bin(app)?;
  log::info!("Arrancando sidecar Midor con datos locales aislados");
  rotate_log(&log_path)?;

  // secrets.env in app-data contains only user-supplied configuration. Release
  // bundles never seed reusable provider credentials.
  let secrets_path = data_dir.join("secrets.env");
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
    .env("MIDOR_DESKTOP", "1")
    .env("MIDOR_DESKTOP_SESSION_TOKEN", session_token)
    .env("MIDOR_ALLOWED_ORIGINS", format!("http://{HOST}:{PORT}"))
    // Evitar que el sidecar herede un NODE_OPTIONS raro del sistema
    .env_remove("NODE_OPTIONS")
    .stdout(Stdio::piped())
    .stderr(Stdio::piped());

  for (k, v) in &secret_pairs {
    cmd.env(k, v);
  }

  let mut child = cmd
    .spawn()
    .map_err(|e| {
      format!(
        "No se pudo lanzar el Node sidecar ({}): {e}",
        node.display()
      )
    })?;

  let mut redactions = secret_pairs.iter().map(|(_, value)| value.clone()).collect::<Vec<_>>();
  redactions.extend([
    session_token.to_string(),
    data_dir.to_string_lossy().to_string(),
    server_dir.to_string_lossy().to_string(),
    db_path.to_string_lossy().to_string(),
    vault.to_string_lossy().to_string(),
  ]);
  let log_writer_lock = Arc::new(Mutex::new(()));
  if let Some(stdout) = child.stdout.take() {
    spawn_redacted_log(stdout, log_path.clone(), redactions.clone(), log_writer_lock.clone());
  }
  if let Some(stderr) = child.stderr.take() {
    spawn_redacted_log(stderr, log_path.clone(), redactions, log_writer_lock);
  }

  if let Some(state) = app.try_state::<ServerProcess>() {
    *state.0.lock().map_err(|e| e.to_string())? = Some(child);
  }

  if wait_for_verified_server(PORT, session_token, 120, 150) {
    return Ok(PORT);
  }
  Err(format!(
    "El servidor Midor no abrió el puerto local 3456 o no demostró la sesión.\n\
     Revisá better-sqlite3 (rebuild con el sidecar en build:desktop).\n\
     Log: {}",
    log_path.display()
  ))
}

fn random_session_token() -> String {
  let mut bytes = [0u8; 32];
  OsRng.fill_bytes(&mut bytes);
  bytes.iter().map(|b| format!("{b:02x}")).collect()
}

fn expected_session_proof(token: &str) -> String {
  let digest = Sha256::digest(token.as_bytes());
  digest.iter().map(|b| format!("{b:02x}")).collect()
}

fn health_request(port: u16) -> String {
  format!("GET /api/desktop/health HTTP/1.1\r\nHost: {HOST}:{port}\r\nConnection: close\r\n\r\n")
}

fn server_proves_session(port: u16, token: &str) -> bool {
  let Ok(mut stream) = TcpStream::connect((HOST, port)) else { return false };
  let _ = stream.set_read_timeout(Some(Duration::from_secs(2)));
  let request = health_request(port);
  if stream.write_all(request.as_bytes()).is_err() { return false; }
  let mut response = String::new();
  if stream.read_to_string(&mut response).is_err() { return false; }
  let proof = expected_session_proof(token);
  response.starts_with("HTTP/1.1 200") && response
    .lines()
    .any(|line| line.trim().eq_ignore_ascii_case(&format!("x-midor-session-proof: {proof}")))
}

fn wait_for_verified_server(port: u16, token: &str, attempts: u32, sleep_ms: u64) -> bool {
  for _ in 0..attempts {
    if server_proves_session(port, token) { return true; }
    thread::sleep(Duration::from_millis(sleep_ms));
  }
  false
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

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn desktop_session_proof_is_stable_sha256_without_echoing_nonce() {
    let nonce = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
    let proof = expected_session_proof(nonce);
    assert_eq!(proof.len(), 64);
    assert_eq!(proof, "a8ae6e6ee929abea3afcfc5258c8ccd6f85273e0d4626d26c7279f3250f77c8e");
    assert!(!proof.contains(nonce));
  }

  #[test]
  fn health_probe_never_discloses_the_session_nonce() {
    let token = random_session_token();
    let request = health_request(49152);
    assert!(!request.contains(&token));
    assert!(!request.to_ascii_lowercase().contains("authorization"));
  }

  #[test]
  fn release_nonce_has_256_bits_of_hex_material() {
    let first = random_session_token();
    let second = random_session_token();
    assert_eq!(first.len(), 64);
    assert!(first.chars().all(|ch| ch.is_ascii_hexdigit()));
    assert_ne!(first, second);
  }

  #[test]
  fn log_redaction_covers_known_values_and_common_credential_markers() {
    let line = "path=/Users/alice token=abc Bearer xyz API_KEY=key password=hunter2";
    let safe = redact_log_line(line, &["/Users/alice".into()]);
    assert_eq!(safe.contains("/Users/alice"), false);
    for secret in ["abc", "xyz", "key", "hunter2"] {
      assert_eq!(safe.contains(secret), false);
    }
    assert!(safe.matches("[REDACTED]").count() >= 5);
  }

  #[test]
  fn log_rotation_is_enforced_while_writing() {
    let dir = std::env::temp_dir().join(format!("midor-log-test-{}", random_session_token()));
    std::fs::create_dir_all(&dir).unwrap();
    let path = dir.join("server.log");
    let file = std::fs::File::create(&path).unwrap();
    file.set_len(MAX_LOG_BYTES).unwrap();
    append_log_line(&path, "next line").unwrap();
    assert!(path.with_extension("log.1").is_file());
    assert_eq!(std::fs::read_to_string(&path).unwrap(), "next line\n");
    let _ = std::fs::remove_dir_all(dir);
  }

  #[test]
  fn log_truncation_preserves_utf8_boundaries() {
    let safe = truncate_log_line("é".repeat(9_000));
    assert!(safe.ends_with(" [TRUNCATED]"));
    assert!(safe.is_char_boundary(safe.len()));
    assert!(safe.len() <= 16 * 1024 + " [TRUNCATED]".len());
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
      let session_token = (!cfg!(debug_assertions)).then(random_session_token);
      let port = match ensure_server(&handle, session_token.as_deref()) {
        Ok(port) => port,
        Err(e) => {
          log::error!("{e}");
          if !cfg!(debug_assertions) { return Err(e.into()); }
          PORT
        }
      };

      if let Some(window) = app.get_webview_window("main") {
        if let Some(token) = session_token {
          let bootstrap = format!("http://{HOST}:{port}/?midor_session={token}");
          window.navigate(bootstrap.parse().map_err(|e| format!("URL desktop inválida: {e}"))?)?;
        } else {
          let dev_url = format!("http://{HOST}:{PORT}");
          window.navigate(dev_url.parse().map_err(|e| format!("URL dev inválida: {e}"))?)?;
        }
        window.show()?;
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
