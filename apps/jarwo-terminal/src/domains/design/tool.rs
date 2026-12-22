//! `tampilkan_desain` from the agent's tools (`jarwo-terminal-hook mcp-design`,
//! arriving on the hook pipe as `JarwoDesign`), and what the tools share:
//! which session is calling, in which registered workspace. Captures from
//! before the canvas stay readable, so old chats still show them.

use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use base64::Engine;
use serde_json::{json, Value};

use crate::domains::session::sessions;
use crate::domains::workspace::{files, projects};

/// At most one render every two seconds; a faster agent waits.
const MIN_GAP: Duration = Duration::from_secs(2);

static LAST: Mutex<Option<Instant>> = Mutex::new(None);

pub fn shots_dir() -> PathBuf {
    crate::infra::platform::state_dir().join("design-shots")
}

/// One request from the relay → one reply line (JSON, no newline).
pub async fn handle(payload: &Value) -> String {
    let reply = match run(payload).await {
        Ok((text, image)) => json!({ "ok": true, "text": text, "image": image }),
        Err(error) => json!({ "ok": false, "error": error }),
    };
    reply.to_string()
}

/// The calling session and the registered workspace it works in (also for domains/spec).
pub fn session_root(p: &Value) -> Result<(String, PathBuf), String> {
    let mut session = p["jarwo_terminal"].as_str().unwrap_or_default().to_string();
    if session.is_empty() {
        // Codex hands MCP servers a trimmed environment, without
        // JARWO_TERMINAL_SESSION: the live session working in this folder.
        session = session_in(p["cwd"].as_str().unwrap_or_default(), p["tool"] == "tampilkan_desain")?;
    }
    let cwd = sessions::get(&session).map(|s| s.cwd).unwrap_or_else(|| p["cwd"].as_str().unwrap_or_default().to_string());
    Ok((session, workspace_of(&cwd)?))
}

async fn run(p: &Value) -> Result<(String, String), String> {
    let (session, root) = session_root(p)?;
    match p["tool"].as_str().unwrap_or_default() {
        "tampilkan_desain" => {
            pace().await;
            let text = crate::domains::design::review::show(&session, &root, &p["arguments"]).await?;
            Ok((text, String::new()))
        }
        // Asked by a relay from before the canvas: say what is wrong, not just "unknown".
        old @ ("daftar_halaman" | "lihat_halaman" | "info_elemen") => Err(format!("{old} was removed: design on the canvas with kanvas_baca and kanvas_tulis. If those tools are not listed, this session runs an old jarwo-terminal-hook: tell the owner to run the sync script and start a new agent session. Do not fall back to writing HTML.")),
        other => Err(format!("unknown tool: {other}")),
    }
}

fn unique_design_session(mut ids: impl Iterator<Item = String>) -> Result<String, String> {
    let id = ids.next().ok_or("Tidak ada sesi aktif untuk desain. Buka sesi Jarwo terlebih dahulu.")?;
    if ids.next().is_some() {
        return Err("Desain belum dikirim. Ada beberapa sesi di folder ini tanpa ID pemanggil. Lanjutkan lewat sesi Jarwo yang terhubung ke MCP.".into());
    }
    Ok(id)
}

fn session_in(cwd: &str, design: bool) -> Result<String, String> {
    let cwd = crate::domains::design::review::norm(cwd);
    let matches = sessions::list()
        .into_iter()
        .filter(|s| !cwd.is_empty() && s.alive && crate::domains::design::review::norm(&s.cwd) == cwd);
    if design {
        return unique_design_session(matches.map(|s| s.id));
    }
    Ok(matches.max_by_key(|s| s.last_ms)
        .map(|s| s.id)
        .unwrap_or_default())
}

#[test]
fn design_without_id_requires_one_live_chat() {
    assert!(unique_design_session(std::iter::empty()).is_err());
    assert!(unique_design_session(["one".into(), "two".into()].into_iter()).is_err());
    assert_eq!(unique_design_session(std::iter::once("one".into())).unwrap(), "one");
}

pub(crate) fn workspace_of(cwd: &str) -> Result<PathBuf, String> {
    // A worktree (a Kanban card's branch, Jarwo's or made beside the repo) works for its repo's workspace.
    let main = crate::domains::workspace::worktrees::main_checkout(Path::new(&files::plain_path(cwd)));
    let cwd = main.map(|p| p.display().to_string()).unwrap_or_else(|| cwd.to_string());
    let lower = files::plain_path(&cwd).replace('/', "\\").to_lowercase();
    let best = projects::saved()
        .into_iter()
        .filter(|w| {
            let w = w.path.replace('/', "\\").to_lowercase();
            lower == w || lower.starts_with(&format!("{}\\", w.trim_end_matches('\\')))
        })
        .max_by_key(|w| w.path.len());
    match best {
        Some(w) => files::workspace_root(&w.path),
        None => Err(format!("Folder sesi ini ({cwd}) belum terdaftar sebagai workspace di Jarwo Terminal. Minta pemilik menambahkannya (Workspace +).")),
    }
}

/// A workspace-relative .html path that exists inside the workspace.
async fn pace() {
    let wait = {
        let mut last = LAST.lock().unwrap();
        let wait = last.map(|t| MIN_GAP.saturating_sub(t.elapsed())).unwrap_or_default();
        *last = Some(Instant::now() + wait);
        wait
    };
    if !wait.is_zero() {
        tokio::time::sleep(wait).await;
    }
}

/// For the Chat view: a capture, only from the captures folder.
pub fn shot(path: &str) -> Result<String, String> {
    let dir = shots_dir().canonicalize().map_err(|e| e.to_string())?;
    let full = Path::new(path).canonicalize().map_err(|_| "tangkapan sudah tidak ada")?;
    if !full.starts_with(&dir) {
        return Err("bukan tangkapan alat desain".into());
    }
    let bytes = std::fs::read(&full).map_err(|e| e.to_string())?;
    Ok(base64::engine::general_purpose::STANDARD.encode(bytes))
}
