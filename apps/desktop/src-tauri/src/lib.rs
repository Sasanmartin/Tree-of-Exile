use serde::{Deserialize, Serialize};
use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::time::Duration;
use tauri::{AppHandle, Manager};
use tauri_plugin_clipboard_manager::ClipboardExt;
use tauri_plugin_opener::OpenerExt;

const SHARE_LINK_MAX_BYTES: u64 = 2 * 1024 * 1024;
const SHARE_LINK_TIMEOUT_SECS: u64 = 10;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SavedBuildSummary {
    pub id: String,
    pub name: String,
    pub class_id: i64,
    pub ascendancy_id: String,
    pub level: i64,
    pub updated_at: String,
}

fn sanitize_build_id(id: &str) -> Result<String, String> {
    if id.is_empty() || id.len() > 128 {
        return Err("Invalid build ID length.".to_string());
    }
    if !id
        .bytes()
        .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
    {
        return Err("Build ID contains unsupported characters.".to_string());
    }
    Ok(id.to_string())
}

fn builds_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let base = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("Failed to resolve app data directory: {e}"))?;
    let dir = base.join("builds");
    fs::create_dir_all(&dir).map_err(|e| format!("Failed to create builds directory: {e}"))?;
    Ok(dir)
}

fn build_file_path(dir: &Path, id: &str) -> Result<PathBuf, String> {
    let safe_id = sanitize_build_id(id)?;
    Ok(dir.join(format!("{safe_id}.json")))
}

fn index_file_path(dir: &Path) -> PathBuf {
    dir.join("index.json")
}

/// Writes `content` to a sibling `.tmp` file, rotates any existing `dest`
/// to `.bak`, and replaces `dest` safely across POSIX and Windows.
fn atomic_write_with_backup(dest: &Path, content: &[u8]) -> Result<(), String> {
    if let Some(parent) = dest.parent() {
        fs::create_dir_all(parent)
            .map_err(|e| format!("Failed to create parent directory: {e}"))?;
    }

    let file_name = dest
        .file_name()
        .and_then(|n| n.to_str())
        .ok_or_else(|| "Invalid destination path.".to_string())?;
    let tmp_path = dest.with_file_name(format!("{file_name}.tmp"));
    let bak_path = dest.with_file_name(format!("{file_name}.bak"));

    {
        use std::io::Write;
        let mut tmp_file = fs::File::create(&tmp_path)
            .map_err(|e| format!("Failed to create staging file: {e}"))?;
        tmp_file
            .write_all(content)
            .map_err(|e| format!("Failed to write staging file: {e}"))?;
        tmp_file
            .sync_all()
            .map_err(|e| format!("Failed to flush staging file: {e}"))?;
    }

    if dest.exists() {
        let _ = fs::copy(dest, &bak_path);
    }

    if let Err(_first_err) = fs::rename(&tmp_path, dest) {
        if dest.exists() {
            fs::remove_file(dest)
                .map_err(|e| format!("Failed to replace existing file: {e}"))?;
        }
        fs::rename(&tmp_path, dest)
            .map_err(|e| format!("Failed to finalize atomic file write: {e}"))?;
    }

    Ok(())
}

fn read_index(dir: &Path) -> Vec<SavedBuildSummary> {
    let path = index_file_path(dir);
    let Ok(raw) = fs::read_to_string(path) else {
        return Vec::new();
    };
    serde_json::from_str::<Vec<SavedBuildSummary>>(&raw).unwrap_or_default()
}

fn validate_http_url(raw_url: &str) -> Result<String, String> {
    let trimmed = raw_url.trim();
    if !(trimmed.starts_with("https://") || trimmed.starts_with("http://")) {
        return Err("Only http:// and https:// URLs are supported.".to_string());
    }
    Ok(trimmed.to_string())
}

#[tauri::command]
fn list_builds(app: AppHandle) -> Result<Vec<SavedBuildSummary>, String> {
    let dir = builds_dir(&app)?;
    let mut entries = read_index(&dir);
    entries.sort_by(|a, b| b.updated_at.cmp(&a.updated_at));
    Ok(entries)
}

#[tauri::command]
fn load_build(app: AppHandle, id: String) -> Result<Option<String>, String> {
    let dir = builds_dir(&app)?;
    let path = build_file_path(&dir, &id)?;
    if !path.exists() {
        return Ok(None);
    }
    let raw = fs::read_to_string(path).map_err(|e| format!("Failed to read build: {e}"))?;
    Ok(Some(raw))
}

#[tauri::command]
fn save_build(
    app: AppHandle,
    id: String,
    build_json: String,
    summary: SavedBuildSummary,
) -> Result<SavedBuildSummary, String> {
    let dir = builds_dir(&app)?;
    let path = build_file_path(&dir, &id)?;

    atomic_write_with_backup(&path, build_json.as_bytes())?;

    let mut entries = read_index(&dir);
    entries.retain(|entry| entry.id != id);
    entries.push(summary.clone());
    entries.sort_by(|a, b| b.updated_at.cmp(&a.updated_at));

    let index_json = serde_json::to_vec_pretty(&entries)
        .map_err(|e| format!("Failed to serialize build index: {e}"))?;
    atomic_write_with_backup(&index_file_path(&dir), &index_json)?;

    Ok(summary)
}

#[tauri::command]
fn remove_build(app: AppHandle, id: String) -> Result<(), String> {
    let dir = builds_dir(&app)?;
    let path = build_file_path(&dir, &id)?;

    if path.exists() {
        fs::remove_file(&path).map_err(|e| format!("Failed to remove build file: {e}"))?;
    }
    let bak_path = path.with_file_name(format!(
        "{}.bak",
        path.file_name().and_then(|n| n.to_str()).unwrap_or("")
    ));
    if bak_path.exists() {
        let _ = fs::remove_file(bak_path);
    }

    let mut entries = read_index(&dir);
    entries.retain(|entry| entry.id != id);
    let index_json = serde_json::to_vec_pretty(&entries)
        .map_err(|e| format!("Failed to serialize build index: {e}"))?;
    atomic_write_with_backup(&index_file_path(&dir), &index_json)?;

    Ok(())
}

#[tauri::command]
fn read_clipboard(app: AppHandle) -> Result<String, String> {
    app.clipboard()
        .read_text()
        .map_err(|e| format!("Clipboard read failed: {e}"))
}

#[tauri::command]
fn write_clipboard(app: AppHandle, text: String) -> Result<(), String> {
    app.clipboard()
        .write_text(text)
        .map_err(|e| format!("Clipboard write failed: {e}"))
}

#[tauri::command]
fn open_external(app: AppHandle, url: String) -> Result<(), String> {
    let safe_url = validate_http_url(&url)?;
    app.opener()
        .open_url(safe_url, None::<&str>)
        .map_err(|e| format!("Failed to open external URL: {e}"))
}

#[tauri::command]
fn fetch_share_link(url: String) -> Result<String, String> {
    let safe_url = validate_http_url(&url)?;
    let agent = ureq::AgentBuilder::new()
        .timeout(Duration::from_secs(SHARE_LINK_TIMEOUT_SECS))
        .build();

    let response = agent
        .get(&safe_url)
        .set("User-Agent", "PoE2-Build-Planner/0.1.0")
        .call()
        .map_err(|e| format!("Share link request failed: {e}"))?;

    let mut reader = response.into_reader().take(SHARE_LINK_MAX_BYTES + 1);
    let mut buf = Vec::new();
    reader
        .read_to_end(&mut buf)
        .map_err(|e| format!("Failed reading share link body: {e}"))?;
    if buf.len() as u64 > SHARE_LINK_MAX_BYTES {
        return Err("Share link response exceeded 2 MiB size limit.".to_string());
    }

    String::from_utf8(buf).map_err(|e| format!("Share link response is not valid UTF-8: {e}"))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.set_focus();
            }
        }))
        .plugin(tauri_plugin_window_state::Builder::default().build())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![
            list_builds,
            load_build,
            save_build,
            remove_build,
            read_clipboard,
            write_clipboard,
            open_external,
            fetch_share_link,
        ])
        .run(tauri::generate_context!())
        .expect("error while running PoE 2 Build Planner desktop shell");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sanitize_build_id_rejects_traversal_and_accepts_safe_ids() {
        assert!(sanitize_build_id("default-build").is_ok());
        assert!(sanitize_build_id("build_123_abc").is_ok());
        assert!(sanitize_build_id("../secret").is_err());
        assert!(sanitize_build_id("a/b").is_err());
        assert!(sanitize_build_id("").is_err());
    }

    #[test]
    fn atomic_write_creates_rolling_backup() {
        let mut temp_dir = std::env::temp_dir();
        temp_dir.push(format!("poe2-tauri-test-{}", std::process::id()));
        let _ = fs::remove_dir_all(&temp_dir);
        fs::create_dir_all(&temp_dir).unwrap();

        let target = temp_dir.join("build.json");
        atomic_write_with_backup(&target, br#"{"v":1}"#).unwrap();
        assert_eq!(fs::read_to_string(&target).unwrap(), r#"{"v":1}"#);

        atomic_write_with_backup(&target, br#"{"v":2}"#).unwrap();
        assert_eq!(fs::read_to_string(&target).unwrap(), r#"{"v":2}"#);
        let bak = temp_dir.join("build.json.bak");
        assert_eq!(fs::read_to_string(&bak).unwrap(), r#"{"v":1}"#);

        let _ = fs::remove_dir_all(&temp_dir);
    }
}
