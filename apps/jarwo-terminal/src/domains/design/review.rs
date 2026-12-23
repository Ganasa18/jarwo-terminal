//! `tampilkan_desain`: the agent shows the owner what it designs, as PNGs,
//! before building it (rancangan) and after (hasil). Each screen is a
//! workspace .html page Buddy renders (domains/design/capture.rs) or a .png the
//! agent made. The set is kept in the project, `.jarwo/design/<id>/` with a
//! `design.json`, indexed per session, and sent to the phone as a `design`
//! event (infra/ws_server.rs + routes/ws), which shows it in the chat as a card.
//!
//! Showing is all it does: approving or asking for changes is the owner's
//! own message to the agent, typed and sent from the phone.

use std::path::{Path, PathBuf};
use std::sync::Mutex;

use base64::Engine;
use serde_json::{json, Value};

use super::capture as design_capture;
use super::server;
use crate::domains::session::sessions;
use crate::infra::events;

const MAX_SCREENS: usize = 8;
/// Renders per call: each takes a second or two, and the agent's call
/// waits at most 60 s (jarwo-terminal-hook mcp.rs CALL_BUDGET).
const MAX_RENDERS: usize = 12;
const MAX_PNG: u64 = 10 * 1024 * 1024;
const KEEP_INDEX: usize = 300;

static INDEX: Mutex<()> = Mutex::new(());

fn index_path() -> PathBuf {
    crate::infra::platform::state_dir().join("design-index.json")
}

/// The call → the reply text for the agent (no picture: it has kanvas_lihat).
pub async fn show(session: &str, root: &Path, args: &Value) -> Result<String, String> {
    if !sessions::get(session).is_some_and(|s| s.alive) {
        return Err("Desain belum dikirim. Sesi chat tidak aktif.".into());
    }
    let title = clean(args["judul"].as_str().unwrap_or_default(), 80);
    if title.is_empty() {
        return Err("judul wajib diisi, mis. \"Kartu approval\"".into());
    }
    let kind = if args["jenis"].as_str() == Some("hasil") { "hasil" } else { "rancangan" };
    let screens = args["layar"].as_array().map(Vec::as_slice).unwrap_or_default();
    if screens.is_empty() || screens.len() > MAX_SCREENS {
        return Err(format!("layar harus berisi 1–{MAX_SCREENS} layar"));
    }
    let renders: usize = screens.iter().map(|s| themes(s).len()).sum();
    if renders > MAX_RENDERS {
        return Err(format!("terlalu banyak gambar sekaligus ({renders}, maks {MAX_RENDERS}); bagi ke beberapa panggilan"));
    }

    let at = crate::helpers::time::now_ms();
    let id = format!("{at}-{}", slug(&title));
    let dir = root.join(".jarwo").join("design").join(&id);
    std::fs::create_dir_all(&dir).map_err(|e| format!("folder desain: {e}"))?;
    let mut shown = Vec::new();
    for (n, screen) in screens.iter().enumerate() {
        let name = clean(screen["nama"].as_str().unwrap_or_default(), 60);
        let name = if name.is_empty() { format!("Layar {}", n + 1) } else { name };
        let file = screen["file"].as_str().unwrap_or_default();
        let mut images = Vec::new();
        for theme in themes(screen) {
            let out = dir.join(format!("{:02}-{}-{theme}.png", n + 1, slug(&name)));
            let (width, height) = if file.to_lowercase().ends_with(".png") {
                copy_png(root, file, &out)?
            } else {
                render(root, file, screen["lebar"].as_u64().unwrap_or(390), theme == "gelap", &out).await?
            };
            images.push(json!({ "theme": theme, "path": out.display().to_string(), "width": width, "height": height }));
        }
        shown.push(json!({ "name": name, "images": images }));
    }

    let version = remember(session, root, &title, kind, &dir)?;
    let design = json!({
        "id": id,
        "session": session,
        "title": title,
        "kind": kind,
        "version": version,
        "note": clean(args["catatan"].as_str().unwrap_or_default(), 400),
        "at": at,
        "screens": shown,
    });
    std::fs::write(dir.join("design.json"), serde_json::to_vec_pretty(&design).unwrap_or_default())
        .map_err(|e| format!("design.json: {e}"))?;
    events::emit(json!({ "type": "design", "design": design }));

    let count = shown.len();
    if kind == "rancangan" {
        // A notification when the app is in the background: the agent waits.
        sessions::activity(session, "question", &format!("Rancangan \"{title}\" v{version} siap ditinjau ({count} layar)."));
    }
    Ok(if kind == "rancangan" {
        format!(
            "Rancangan \"{title}\" v{version} ({count} layar) tersimpan di sesi {session} [design:{id}]. Tampilan di HP belum terkonfirmasi. \
             Jangan implementasikan dulu: tunggu owner menyetujui atau meminta revisi lewat pesan berikutnya."
        )
    } else {
        format!("Hasil \"{title}\" v{version} ({count} layar) tersimpan di sesi {session} [design:{id}]. Tampilan di HP belum terkonfirmasi.")
    })
}

/// The designs shown in one session, oldest first (newest 30). An old set
/// saved without a session belongs to no chat: shown by folder, it turned up
/// in every new session of the project, waiting for an answer.
pub fn list(session: &str) -> Vec<Value> {
    let _guard = INDEX.lock().unwrap();
    let mut out: Vec<Value> = read_index()
        .into_iter()
        .filter(|e| belongs(e, session))
        .filter_map(|e| {
            let path = PathBuf::from(e["dir"].as_str()?).join("design.json");
            serde_json::from_slice(&std::fs::read(path).ok()?).ok()
        })
        .collect();
    let skip = out.len().saturating_sub(30);
    out.drain(..skip);
    out
}

fn belongs(entry: &Value, session: &str) -> bool {
    !session.is_empty() && entry["session"] == session
}

/// "gelap", "terang", or both: what to capture for one screen.
fn themes(screen: &Value) -> Vec<&'static str> {
    match screen["tema"].as_str() {
        Some("terang") => vec!["terang"],
        Some("keduanya") => vec!["gelap", "terang"],
        _ => vec!["gelap"],
    }
}

async fn render(root: &Path, file: &str, width: u64, dark: bool, out: &Path) -> Result<(u32, u32), String> {
    let file = inside(root, file, &["html", "htm"])?;
    let url = server::url(root, &file)?;
    let width = width.clamp(320, 2560) as u32;
    let shot = design_capture::screenshot(&url, width, dark, 0).await?;
    let bytes = base64::engine::general_purpose::STANDARD.decode(&shot.png).map_err(|e| e.to_string())?;
    std::fs::write(out, bytes).map_err(|e| e.to_string())?;
    Ok((width, shot.height))
}

fn copy_png(root: &Path, file: &str, out: &Path) -> Result<(u32, u32), String> {
    let file = inside(root, file, &["png"])?;
    let from = root.join(&file);
    if std::fs::metadata(&from).map(|m| m.len()).unwrap_or(0) > MAX_PNG {
        return Err(format!("{file} lebih dari 10 MB"));
    }
    std::fs::copy(&from, out).map_err(|e| format!("{file}: {e}"))?;
    Ok(png_size(out).unwrap_or((0, 0)))
}

/// A workspace-relative path with one of `ext`, that exists inside `root`.
fn inside(root: &Path, file: &str, ext: &[&str]) -> Result<String, String> {
    let file = file.trim().trim_start_matches(['/', '\\']).replace('\\', "/");
    let ok_ext = Path::new(&file)
        .extension()
        .and_then(|e| e.to_str())
        .is_some_and(|e| ext.contains(&e.to_lowercase().as_str()));
    if file.is_empty() || file.split('/').any(|s| s == "..") || !ok_ext {
        return Err(format!("file layar harus .html atau .png di dalam workspace, bukan \"{file}\""));
    }
    let full = root.join(&file).canonicalize().map_err(|_| format!("{file} tidak ada di workspace"))?;
    let root = root.canonicalize().map_err(|e| e.to_string())?;
    if !full.starts_with(&root) {
        return Err("di luar workspace".into());
    }
    Ok(file)
}

/// Width and height from the PNG header (IHDR).
fn png_size(path: &Path) -> Option<(u32, u32)> {
    let head = std::fs::read(path).ok()?;
    if head.len() < 24 || &head[1..4] != b"PNG" {
        return None;
    }
    let num = |at: usize| u32::from_be_bytes([head[at], head[at + 1], head[at + 2], head[at + 3]]);
    Some((num(16), num(20)))
}

/// Adds the set to the index; returns its version (sets of the same title
/// and kind in this workspace so far, plus one).
fn remember(session: &str, root: &Path, title: &str, kind: &str, dir: &Path) -> Result<usize, String> {
    let _guard = INDEX.lock().unwrap();
    let mut index = read_index();
    let root = root.display().to_string();
    let version = 1 + index
        .iter()
        .filter(|e| e["root"].as_str() == Some(&root) && e["title"].as_str() == Some(title) && e["kind"].as_str() == Some(kind))
        .count();
    index.push(json!({ "session": session, "root": root, "title": title, "kind": kind, "dir": dir.display().to_string() }));
    let skip = index.len().saturating_sub(KEEP_INDEX);
    index.drain(..skip);
    let path = index_path();
    if let Some(parent) = path.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    std::fs::write(&path, serde_json::to_vec(&index).unwrap_or_default()).map_err(|e| e.to_string())?;
    Ok(version)
}

fn read_index() -> Vec<Value> {
    std::fs::read(index_path())
        .ok()
        .and_then(|b| serde_json::from_slice(&b).ok())
        .unwrap_or_default()
}

/// A path to compare: no `\\?\` prefix, backslashes, no trailing one, lower case.
pub(crate) fn norm(path: &str) -> String {
    path.trim_start_matches(r"\\?\").replace('/', "\\").trim_end_matches('\\').to_lowercase()
}

fn clean(text: &str, max: usize) -> String {
    text.split_whitespace().collect::<Vec<_>>().join(" ").chars().take(max).collect()
}

fn slug(text: &str) -> String {
    let mut out = String::new();
    for c in text.to_lowercase().chars() {
        if c.is_ascii_alphanumeric() {
            out.push(c);
        } else if !out.ends_with('-') && !out.is_empty() {
            out.push('-');
        }
    }
    out.trim_end_matches('-').chars().take(40).collect::<String>().trim_end_matches('-').to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn slugs_are_short_and_plain() {
        assert_eq!(slug("Kartu approval — HP!"), "kartu-approval-hp");
        assert_eq!(themes(&json!({ "tema": "keduanya" })), vec!["gelap", "terang"]);
        assert_eq!(themes(&json!({})), vec!["gelap"]);
    }

    #[test]
    fn a_design_shows_only_in_the_session_that_made_it() {
        assert!(belongs(&json!({ "session": "t1", "root": "D:\\p" }), "t1"));
        assert!(!belongs(&json!({ "session": "t1", "root": "D:\\p" }), "t2"));
        assert!(!belongs(&json!({ "session": "", "root": "D:\\p" }), "t2"));
        assert!(!belongs(&json!({ "root": "D:\\p" }), ""));
    }

    #[test]
    fn paths_compare_without_prefix_or_case() {
        assert_eq!(norm(r"\\?\D:\Dev\Rea\"), norm("d:/dev/rea"));
    }

    #[test]
    fn screens_stay_inside_the_workspace() {
        let root = std::env::temp_dir();
        assert!(inside(&root, "../x.png", &["png"]).is_err());
        assert!(inside(&root, "a.exe", &["png"]).is_err());
    }
}
