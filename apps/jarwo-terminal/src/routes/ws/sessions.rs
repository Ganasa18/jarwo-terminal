//! The phone and the sessions: the list, the agents, watching a session's
//! terminal (attach/detach), typing into it, starting, resuming, stopping
//! and forgetting one, and pictures sent into it.

use std::collections::HashSet;
use std::path::PathBuf;

use base64::Engine;
use serde_json::{json, Value};

use super::{blocking, error, folders, Request};
use crate::domains::agent::scan;
use crate::domains::session::launch::{self, Start};
use crate::domains::session::sessions;

pub async fn route(kind: &str, req: &Request, attached: &mut HashSet<String>) -> Option<Vec<Value>> {
    let id = req.id.clone();
    let request_id = req.request_id.clone();
    Some(match kind {
        "agents" => vec![blocking(&request_id, || Ok(json!({ "type": "agents", "agents": scan::scan() }))).await],
        "attach" => {
            attached.insert(id.clone());
            let (seq, data) = sessions::snapshot(&id).unwrap_or_default();
            vec![json!({ "type": "snapshot", "id": id, "seq": seq, "data": data })]
        }
        "detach" => {
            attached.remove(&id);
            Vec::new()
        }
        "input" => input(req),
        "keys" => keys(req).await,
        "resize" => {
            let (cols, rows) = req.size();
            if let Some(live) = sessions::live(&id) {
                let _ = live.pty.resize(cols, rows);
            }
            Vec::new()
        }
        "stop" => {
            sessions::stop_by_owner(&id);
            Vec::new()
        }
        "forget" => vec![forget(req).await],
        "spawn" => vec![spawn(req).await],
        "resume" => {
            let (cols, rows) = req.size();
            vec![blocking(&request_id, move || Ok(json!({ "type": "session", "session": launch::resume(&id, cols, rows)? }))).await]
        }
        "upload" => {
            let (name, mime, data) = (req.body["name"].as_str().unwrap_or("gambar-hp").to_string(), req.text("mime"), req.text("data"));
            let reply_id = request_id.clone();
            vec![blocking(&req.request_id, move || Ok(save_upload(&id, &request_id, &name, &mime, &data).unwrap_or_else(|message| error(&reply_id, message)))).await]
        }
        _ => return None,
    })
}

fn input(req: &Request) -> Vec<Value> {
    let data = req.body["data"].as_str().unwrap_or_default();
    match sessions::live(&req.id) {
        Some(live) if data.len() <= 64 * 1024 => live.pty.write(data.as_bytes()).err().map(|e| error(&req.request_id, e)).into_iter().collect(),
        _ => vec![error(&req.request_id, "sesi tidak berjalan")],
    }
}

/// The phone's message, pasted and submitted on the PC (`submit_v1`). Runs
/// off the connection's task: the paste settles up to two seconds before
/// Enter, and the terminal output keeps flowing meanwhile.
pub fn submit(body: &Value) -> Result<Value, String> {
    let (id, text) = (body["id"].as_str().unwrap_or_default(), body["text"].as_str().unwrap_or_default());
    if text.len() > 256 * 1024 {
        return Err("Pesan maksimal 256 KB.".into());
    }
    launch::submit_typed(id, text, body["paste"].as_bool().unwrap_or(true))?;
    Ok(json!({ "type": "submitted", "request_id": body["request_id"], "id": id }))
}

/// Named keys (arrows, Esc, Ctrl+C …): all valid or none are sent.
async fn keys(req: &Request) -> Vec<Value> {
    let raw = req.body["keys"].as_array();
    let keys: Vec<String> = raw.into_iter().flatten().filter_map(|key| key.as_str().map(str::to_owned)).collect();
    let complete = raw.is_some_and(|values| values.len() == keys.len());
    let bytes: usize = keys.iter().map(String::len).sum();
    if !complete || keys.is_empty() || keys.iter().any(|key| key.is_empty()) || keys.len() > 64 || bytes > 64 * 1024 {
        return vec![error(&req.request_id, "urutan tombol tidak valid")];
    }
    let Some(live) = sessions::live(&req.id) else {
        return vec![error(&req.request_id, "sesi tidak berjalan")];
    };
    match tauri::async_runtime::spawn_blocking(move || live.pty.write_keys(&keys)).await {
        Ok(Ok(())) => Vec::new(),
        Ok(Err(message)) => vec![error(&req.request_id, message)],
        Err(e) => vec![error(&req.request_id, e)],
    }
}

/// A running session is stopped first: forget only drops ended ones.
async fn forget(req: &Request) -> Value {
    let (id, request_id) = (req.id.clone(), req.request_id.clone());
    sessions::stop_by_owner(&id);
    blocking(&req.request_id, move || {
        for _ in 0..30 {
            if !sessions::get(&id).is_some_and(|s| s.alive) {
                break;
            }
            std::thread::sleep(std::time::Duration::from_millis(100));
        }
        if sessions::get(&id).is_none() || sessions::forget(&id) {
            Ok(json!({ "type": "forgot", "request_id": request_id, "id": id }))
        } else {
            Ok(error(&request_id, "sesi masih berjalan, coba lagi"))
        }
    })
    .await
}

/// Only into a workspace the owner listed on the PC; resolved first, so
/// `..` cannot lead out of it.
async fn spawn(req: &Request) -> Value {
    let (cols, rows) = req.size();
    let (agent, cwd) = (req.text("agent"), req.text("cwd"));
    if !folders::inside(std::path::Path::new(&cwd)) {
        return error(&req.request_id, "folder bukan workspace di PC");
    }
    blocking(&req.request_id, move || {
        let s = launch::start(Start { agent, cwd, title: None, cols, rows, resume: None, prompt: None, chain: Vec::new(), id: None })?;
        Ok(json!({ "type": "session", "session": s }))
    })
    .await
}

const MAX_UPLOAD_BYTES: usize = 10 * 1024 * 1024;

/// A picture from the phone, saved in the session's workspace
/// (`.jarwo/attachments/`) so the agent can be pointed at it.
fn save_upload(id: &str, request_id: &str, name: &str, mime: &str, encoded: &str) -> Result<Value, String> {
    let session = sessions::get(id).ok_or_else(|| "sesi tidak ditemukan".to_string())?;
    if !session.alive {
        return Err("sesi tidak berjalan".into());
    }
    if encoded.len() > (MAX_UPLOAD_BYTES * 4 / 3) + 8 {
        return Err("ukuran gambar maksimal 10 MB".into());
    }
    let extension = match mime {
        "image/jpeg" | "image/jpg" => "jpg",
        "image/png" => "png",
        "image/webp" => "webp",
        "image/gif" => "gif",
        "image/bmp" => "bmp",
        "image/heic" | "image/heif" => "heic",
        _ => return Err("format gambar tidak didukung".into()),
    };
    let bytes = base64::engine::general_purpose::STANDARD.decode(encoded).map_err(|_| "data gambar tidak valid".to_string())?;
    if bytes.is_empty() || bytes.len() > MAX_UPLOAD_BYTES {
        return Err("ukuran gambar harus antara 1 byte dan 10 MB".into());
    }
    let stem: String = name
        .rsplit_once('.')
        .map(|(value, _)| value)
        .unwrap_or(name)
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_'))
        .take(48)
        .collect();
    let stem = if stem.is_empty() { "gambar-hp" } else { &stem };
    let folder = PathBuf::from(&session.cwd).join(".jarwo").join("attachments");
    std::fs::create_dir_all(&folder).map_err(|e| format!("folder lampiran tidak bisa dibuat: {e}"))?;
    let path = folder.join(format!("{}-{stem}.{extension}", crate::helpers::time::now_ms()));
    std::fs::write(&path, bytes).map_err(|e| format!("gambar tidak bisa disimpan: {e}"))?;
    Ok(json!({ "type": "upload", "request_id": request_id, "path": path.to_string_lossy() }))
}
