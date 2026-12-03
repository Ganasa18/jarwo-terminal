//! The phone's view of the sessions: a WebSocket on 127.0.0.1 only, off
//! until the owner turns it on. The phone reaches it from anywhere through
//! `tailscale serve` (HTTPS on the tailnet → this port); nothing here is
//! open to the network by itself. Runs without the Orange Pi: the phone
//! talks to this PC directly.
//!
//! Every connection first says who it is: `pair` with the code shown on
//! the PC (once, gets a token) or `hello` with that token. Then, as JSON
//! text frames (protocol in docs/buddy/JARWO_TERMINAL.md):
//!   phone → PC  attach / detach / input / keys / upload / transcript / image / forget / resize / spawn / resume / stop / agents
//!   PC → phone  sessions / session / snapshot / output / upload / transcript / image / forgot / agents / error
//! Pipeline and Spec (`pipeline_*`, `spec_create`, `spec_answer`) are
//! answered by remote_pipeline.rs; their changes reach every phone as
//! `pipeline_changed` / `spec_question` / `spec_question_done`. An error
//! always carries the `request_id` of the request it answers.

use std::collections::HashSet;
use std::net::SocketAddr;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::Mutex;

use base64::Engine;
use futures_util::{SinkExt, StreamExt};
use serde_json::{json, Value};
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::broadcast;
use tokio_tungstenite::tungstenite::handshake::server::{Request, Response};
use tokio_tungstenite::tungstenite::Message;

use super::launch::{self, Start};
use super::remote_config as config;
use super::sessions::{self, SessionInfo};
use super::{projects, scan};

#[derive(Clone)]
enum Event {
    Output { id: String, seq: u64, data: String },
    Session(Box<SessionInfo>),
    /// A frame sent as it is to every phone (permissions, activity, Pipeline).
    Json(Value),
}

static EVENTS: Mutex<Option<broadcast::Sender<Event>>> = Mutex::new(None);
static RUNNING: AtomicBool = AtomicBool::new(false);
static STOP: Mutex<Option<tokio::sync::watch::Sender<bool>>> = Mutex::new(None);

pub fn permission_event(value: Value) {
    if running() {
        send(Event::Json(value));
    }
}

/// A Pipeline or Spec change (`pipeline_changed`, `spec_question`,
/// `spec_question_done`) to every phone: the phone refetches what it shows.
pub fn pipeline_event(value: Value) {
    if running() {
        send(Event::Json(value));
    }
}

pub fn session_activity(id: &str, kind: &str, message: &str) {
    static SEQUENCE: AtomicUsize = AtomicUsize::new(0);
    let sequence = SEQUENCE.fetch_add(1, Ordering::Relaxed);
    permission_event(
        json!({"type":"session_event", "id":id, "kind":kind, "text":message,
        "event_id":format!("{}-{}-{sequence}", std::process::id(), sessions::now_ms())}),
    );
}

pub fn running() -> bool {
    RUNNING.load(Ordering::Relaxed)
}

fn send(event: Event) {
    if let Some(tx) = EVENTS.lock().unwrap().as_ref() {
        let _ = tx.send(event);
    }
}

pub fn broadcast(id: &str, seq: u64, bytes: &[u8]) {
    if running() {
        send(Event::Output {
            id: id.to_string(),
            seq,
            data: String::from_utf8_lossy(bytes).to_string(),
        });
    }
}

pub fn session_changed(info: &SessionInfo) {
    if running() {
        send(Event::Session(Box::new(info.clone())));
    }
}

/// Starts the server when the owner has it on (Buddy start, or the switch).
pub fn start_if_enabled() {
    let c = config::load();
    if c.enabled && !running() {
        start(c.port);
    }
}

pub fn start(port: u16) {
    if RUNNING.swap(true, Ordering::SeqCst) {
        return;
    }
    let (tx, _) = broadcast::channel(4096);
    *EVENTS.lock().unwrap() = Some(tx);
    let (stop_tx, stop_rx) = tokio::sync::watch::channel(false);
    *STOP.lock().unwrap() = Some(stop_tx);
    tauri::async_runtime::spawn(async move {
        let listener = match TcpListener::bind(SocketAddr::from(([127, 0, 0, 1], port))).await {
            Ok(l) => l,
            Err(error) => {
                tracing::warn!(%error, port, "Jarwo Terminal remote: port tidak bisa dibuka");
                RUNNING.store(false, Ordering::SeqCst);
                return;
            }
        };
        tracing::info!(port, "Jarwo Terminal remote listening on 127.0.0.1");
        let mut stop = stop_rx;
        loop {
            tokio::select! {
                accepted = listener.accept() => {
                    if let Ok((stream, _)) = accepted {
                        tauri::async_runtime::spawn(connection(stream, stop.clone()));
                    }
                }
                _ = stop.changed() => break,
            }
        }
        RUNNING.store(false, Ordering::SeqCst);
    });
}

pub fn stop() {
    if let Some(tx) = STOP.lock().unwrap().take() {
        let _ = tx.send(true);
    }
    *EVENTS.lock().unwrap() = None;
    RUNNING.store(false, Ordering::SeqCst);
}

async fn connection(stream: TcpStream, mut stop: tokio::sync::watch::Receiver<bool>) {
    // `tailscale serve` names the tailnet user who opened the page.
    let login = std::sync::Arc::new(Mutex::new(String::new()));
    let seen = login.clone();
    let callback = move |req: &Request, resp: Response| {
        if let Some(v) = req
            .headers()
            .get("Tailscale-User-Login")
            .and_then(|v| v.to_str().ok())
        {
            *seen.lock().unwrap() = v.chars().take(120).collect();
        }
        Ok(resp)
    };
    let Ok(ws) = tokio_tungstenite::accept_hdr_async(stream, callback).await else {
        return;
    };
    let login = login.lock().unwrap().clone();
    let (mut tx, mut rx) = ws.split();

    // Who is this: the first frame must pair or present a token.
    let Some(Ok(Message::Text(first))) = rx.next().await else {
        return;
    };
    let first: Value = serde_json::from_str(&first).unwrap_or(Value::Null);
    let device = match first["type"].as_str() {
        Some("pair") => match config::pair(
            first["code"].as_str().unwrap_or_default(),
            first["name"].as_str().unwrap_or_default(),
            &login,
        ) {
            Ok(token) => {
                let _ = tx
                    .send(text(json!({ "type": "paired", "token": token })))
                    .await;
                config::check_token(&token, &login)
            }
            Err(e) => {
                let _ = tx
                    .send(text(json!({ "type": "error", "message": e })))
                    .await;
                return;
            }
        },
        Some("hello") => config::check_token(first["token"].as_str().unwrap_or_default(), &login),
        _ => None,
    };
    let Some(device) = device else {
        let _ = tx.send(text(json!({ "type": "error", "message": "tidak dikenal — pasangkan HP dari Jarwo Terminal di PC" }))).await;
        return;
    };
    tracing::info!(device = %device.name, "Jarwo Terminal remote: phone connected");
    let Some(mut events) = EVENTS.lock().unwrap().as_ref().map(|t| t.subscribe()) else {
        return;
    };
    let _ = tx.send(text(welcome(&device.name))).await;
    let mut attached: HashSet<String> = HashSet::new();
    // Replies to slow requests (Pipeline), sent when they are ready so the
    // session output and events keep flowing meanwhile.
    let (late_tx, mut late_rx) = tokio::sync::mpsc::unbounded_channel::<Value>();
    loop {
        tokio::select! {
            incoming = rx.next() => {
                let Some(Ok(msg)) = incoming else { break };
                let Message::Text(body) = msg else { continue };
                let request: Value = serde_json::from_str(&body).unwrap_or(Value::Null);
                for reply in handle(&request, &mut attached, &late_tx).await {
                    if tx.send(text(reply)).await.is_err() { return; }
                }
            }
            Some(reply) = late_rx.recv() => {
                if tx.send(text(reply)).await.is_err() { break; }
            }
            event = events.recv() => {
                let reply = match event {
                    Ok(Event::Output { id, seq, data }) if attached.contains(&id) => json!({ "type": "output", "id": id, "seq": seq, "data": data }),
                    Ok(Event::Session(info)) => json!({ "type": "session", "session": *info }),
                    Ok(Event::Json(value)) => value,
                    Ok(_) => continue,
                    // Fell behind: the phone re-attaches for a fresh snapshot.
                    Err(broadcast::error::RecvError::Lagged(_)) => json!({ "type": "lagged" }),
                    Err(_) => break,
                };
                if tx.send(text(reply)).await.is_err() { break; }
            }
            _ = stop.changed() => break,
        }
    }
}

fn text(v: Value) -> Message {
    Message::Text(v.to_string())
}

/// Every error answers its request: without `request_id` the phone only
/// sees it as a general error and waits for the request until it times out.
pub(super) fn error(request_id: &str, message: impl std::fmt::Display) -> Value {
    json!({ "type": "error", "request_id": request_id, "message": message.to_string() })
}

fn welcome(device: &str) -> Value {
    json!({
        "type": "sessions",
        "device": device,
        "pc": std::env::var("COMPUTERNAME").unwrap_or_default(),
        "sessions": sessions::list(),
        "workspaces": projects::workspaces(),
        "capabilities": ["keys", "upload", "transcript", "image", "forget", "folders", "usage", "tokens", "handoff", "permissions", "files", "file_diff", "summary", "designs",
            "pipeline_read_v1", "spec_v1", "pipeline_review_v1", "pipeline_control_v1"],
        "permissions": super::remote_permissions::snapshot(),
    })
}

async fn handle(r: &Value, attached: &mut HashSet<String>, late: &tokio::sync::mpsc::UnboundedSender<Value>) -> Vec<Value> {
    let id = r["id"].as_str().unwrap_or_default().to_string();
    let request_id = r["request_id"].as_str().unwrap_or_default().to_string();
    let size = || {
        (
            r["cols"].as_u64().unwrap_or(80).min(400) as u16,
            r["rows"].as_u64().unwrap_or(30).min(200) as u16,
        )
    };
    let r = r.clone();
    let rid = request_id.clone();
    let blocking = |f: Box<dyn FnOnce() -> Result<Value, String> + Send>| {
        let rid = rid.clone();
        async move {
            match tauri::async_runtime::spawn_blocking(f).await {
                Ok(Ok(v)) => v,
                Ok(Err(e)) => error(&rid, e),
                Err(e) => error(&rid, e),
            }
        }
    };
    let kind = r["type"].as_str().unwrap_or_default();
    if super::remote_pipeline::handles(kind) {
        let late = late.clone();
        tauri::async_runtime::spawn(async move {
            let _ = late.send(super::remote_pipeline::handle(r).await);
        });
        return Vec::new();
    }
    match kind {
        "permissions" => vec![
            json!({"type":"permissions", "request_id":request_id, "permissions":super::remote_permissions::snapshot()}),
        ],
        "permission_ack" => {
            super::remote_permissions::acknowledge(
                &id,
                r["permission_id"].as_str().unwrap_or_default(),
            );
            Vec::new()
        }
        "permission_answer" => {
            let permission = r["permission_id"].as_str().unwrap_or_default();
            let accepted = super::remote_permissions::answer(
                &id,
                permission,
                r["decision"].as_str().unwrap_or_default(),
            );
            vec![
                json!({"type":"permission_answer", "request_id":request_id, "id":id, "permission_id":permission, "accepted":accepted}),
            ]
        }
        "files" | "file_diff" | "summary" => {
            vec![blocking(Box::new(move || Ok(super::remote_review::reply(&r)))).await]
        }
        "attach" => {
            attached.insert(id.clone());
            let (seq, data) = sessions::snapshot(&id).unwrap_or_default();
            vec![json!({ "type": "snapshot", "id": id, "seq": seq, "data": data })]
        }
        "detach" => {
            attached.remove(&id);
            Vec::new()
        }
        "input" => {
            let data = r["data"].as_str().unwrap_or_default();
            match sessions::live(&id) {
                Some(live) if data.len() <= 64 * 1024 => live
                    .pty
                    .write(data.as_bytes())
                    .err()
                    .map(|e| error(&request_id, e))
                    .into_iter()
                    .collect(),
                _ => vec![error(&request_id, "sesi tidak berjalan")],
            }
        }
        "keys" => {
            let raw = r["keys"].as_array();
            let keys: Vec<String> = raw
                .into_iter()
                .flatten()
                .filter_map(|key| key.as_str().map(str::to_owned))
                .collect();
            let complete = raw.is_some_and(|values| values.len() == keys.len());
            let bytes: usize = keys.iter().map(String::len).sum();
            if !complete
                || keys.is_empty()
                || keys.iter().any(|key| key.is_empty())
                || keys.len() > 64
                || bytes > 64 * 1024
            {
                vec![error(&request_id, "urutan tombol tidak valid")]
            } else if let Some(live) = sessions::live(&id) {
                match tauri::async_runtime::spawn_blocking(move || live.pty.write_keys(&keys)).await
                {
                    Ok(Ok(())) => Vec::new(),
                    Ok(Err(message)) => vec![error(&request_id, message)],
                    Err(e) => vec![error(&request_id, e)],
                }
            } else {
                vec![error(&request_id, "sesi tidak berjalan")]
            }
        }
        "upload" => {
            let name = r["name"].as_str().unwrap_or("gambar-hp").to_string();
            let mime = r["mime"].as_str().unwrap_or_default().to_string();
            let data = r["data"].as_str().unwrap_or_default().to_string();
            let reply_id = request_id.clone();
            vec![
                blocking(Box::new(move || {
                    Ok(match save_upload(&id, &request_id, &name, &mime, &data) {
                        Ok(reply) => reply,
                        Err(message) => error(&reply_id, message),
                    })
                }))
                .await,
            ]
        }
        "transcript" => {
            let after = r["after"].as_str().unwrap_or_default().to_string();
            vec![
                blocking(Box::new(move || {
                    Ok(super::remote_transcript::reply(&id, &request_id, &after))
                }))
                .await,
            ]
        }
        "forget" => {
            // A running session is stopped first: forget only drops ended ones.
            if let Some(live) = sessions::live(&id) {
                live.pty.kill();
            }
            vec![
                blocking(Box::new(move || {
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
                }))
                .await,
            ]
        }
        "folders" => {
            let path = r["path"].as_str().unwrap_or_default().to_string();
            let query = r["query"].as_str().unwrap_or_default().to_string();
            vec![
                blocking(Box::new(move || {
                    Ok(super::remote_folders::reply(&request_id, &path, &query))
                }))
                .await,
            ]
        }
        "tokens" => {
            let days = r["days"].as_u64().unwrap_or(30).min(365) as u32;
            vec![
                blocking(Box::new(move || {
                    Ok(super::remote_tokens::reply(&request_id, days))
                }))
                .await,
            ]
        }
        "usage" => vec![
            blocking(Box::new(move || {
                Ok(super::remote_usage::reply(&request_id))
            }))
            .await,
        ],
        "designs" => {
            let id = id.clone();
            vec![
                blocking(Box::new(move || {
                    Ok(json!({ "type": "designs", "request_id": request_id, "items": super::design_review::list(&id) }))
                }))
                .await,
            ]
        }
        "image" => {
            let path = r["path"].as_str().unwrap_or_default().to_string();
            vec![
                blocking(Box::new(move || {
                    Ok(super::remote_transcript::image(&request_id, &path))
                }))
                .await,
            ]
        }
        "handoff_preview" => vec![
            blocking(Box::new(move || {
                Ok(super::remote_handoff::preview(&request_id, &r))
            }))
            .await,
        ],
        "handoff_start" => {
            let (cols, rows) = size();
            vec![
                blocking(Box::new(move || {
                    Ok(super::remote_handoff::start(&request_id, &r, cols, rows))
                }))
                .await,
            ]
        }
        "resize" => {
            let (cols, rows) = size();
            if let Some(live) = sessions::live(&id) {
                let _ = live.pty.resize(cols, rows);
            }
            Vec::new()
        }
        "stop" => {
            if let Some(live) = sessions::live(&id) {
                live.pty.kill();
            }
            Vec::new()
        }
        "sessions" => vec![welcome("")],
        "agents" => vec![
            blocking(Box::new(|| {
                Ok(json!({ "type": "agents", "agents": scan::scan() }))
            }))
            .await,
        ],
        "spawn" => {
            let (cols, rows) = size();
            let agent = r["agent"].as_str().unwrap_or_default().to_string();
            let cwd = r["cwd"].as_str().unwrap_or_default().to_string();
            // Only into a workspace the owner listed on the PC.
            // Resolved first, so `..` cannot lead out of it.
            if !super::remote_folders::inside(std::path::Path::new(&cwd)) {
                return vec![error(&request_id, "folder bukan workspace di PC")];
            }
            vec![
                blocking(Box::new(move || {
                    let s = launch::start(Start {
                        agent,
                        cwd,
                        title: None,
                        cols,
                        rows,
                        resume: None,
                        prompt: None,
                        chain: Vec::new(),
                        id: None,
                    })?;
                    Ok(json!({ "type": "session", "session": s }))
                }))
                .await,
            ]
        }
        "resume" => {
            let (cols, rows) = size();
            vec![
                blocking(Box::new(move || {
                    Ok(json!({ "type": "session", "session": launch::resume(&id, cols, rows)? }))
                }))
                .await,
            ]
        }
        other => vec![error(&request_id, format!("tidak dikenal: {other}"))],
    }
}

const MAX_UPLOAD_BYTES: usize = 10 * 1024 * 1024;

fn save_upload(
    id: &str,
    request_id: &str,
    name: &str,
    mime: &str,
    encoded: &str,
) -> Result<Value, String> {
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
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(encoded)
        .map_err(|_| "data gambar tidak valid".to_string())?;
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
    let folder = PathBuf::from(&session.cwd)
        .join(".jarwo")
        .join("attachments");
    std::fs::create_dir_all(&folder)
        .map_err(|e| format!("folder lampiran tidak bisa dibuat: {e}"))?;
    let path = folder.join(format!("{}-{stem}.{extension}", sessions::now_ms()));
    std::fs::write(&path, bytes).map_err(|e| format!("gambar tidak bisa disimpan: {e}"))?;
    Ok(json!({
        "type": "upload",
        "request_id": request_id,
        "path": path.to_string_lossy(),
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn errors_answer_their_request() {
        let e = error("r-17", "sesi tidak berjalan");
        assert_eq!((e["type"].as_str(), e["request_id"].as_str(), e["message"].as_str()), (Some("error"), Some("r-17"), Some("sesi tidak berjalan")));
    }

    #[test]
    fn pipeline_capabilities_are_advertised() {
        let caps = welcome("")["capabilities"].clone();
        for cap in ["pipeline_read_v1", "spec_v1", "pipeline_review_v1", "pipeline_control_v1"] {
            assert!(caps.as_array().unwrap().iter().any(|c| c == cap), "{cap}");
        }
    }
}
