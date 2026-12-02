//! The conversation for the phone's chat view: the CLI's own JSONL read as
//! turns (owner / agent / tool step with its result), so the phone shows
//! messages instead of a redrawn TUI screen. A session whose CLI keeps no
//! readable JSONL answers with no turns, and the phone reads its screen.
//!
//! Polled while the phone has the session open, so it stays cheap: the
//! JSONL path is cached per session, only the file's tail is read, and an
//! unchanged file (same `version`) is answered without its turns.
//!
//! `image` hands the phone a picture the conversation names (a screenshot
//! the agent read, a file it sent): image files only, up to 10 MB. A paired
//! phone already drives the terminal, so this opens nothing new.

use std::collections::HashMap;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, Instant, UNIX_EPOCH};

use base64::Engine;
use serde_json::{json, Value};

use super::handoff;
use super::sessions;
use super::transcript::{self, Turn};

/// Only the end of a long conversation is read and sent.
const TAIL_BYTES: u64 = 3 * 1024 * 1024;
const MAX_ITEMS: usize = 240;
const TEXT_CAP: usize = 24 * 1024;
const INPUT_CAP: usize = 2 * 1024;
const RESULT_CAP: usize = 4 * 1024;
/// Looking for a JSONL walks the CLI's session folder: not on every poll.
const LOOKUP_EVERY: Duration = Duration::from_secs(6);

enum Found {
    Path(PathBuf),
    Missing(Instant),
}

static PATHS: Mutex<Option<HashMap<String, Found>>> = Mutex::new(None);

pub fn reply(id: &str, request_id: &str, after: &str) -> Value {
    let empty = || json!({ "type": "transcript", "request_id": request_id, "id": id, "source": "screen", "version": "", "items": [] });
    // OpenCode keeps its conversation in a database, not a JSONL.
    if let Some(info) = sessions::get(id).filter(|i| super::adapters::find(&i.agent).is_some_and(|a| a.id == "opencode")) {
        if let Some((version, items)) = super::remote_opencode::transcript(&info) {
            if version == after {
                return json!({ "type": "transcript", "request_id": request_id, "id": id, "source": "jsonl", "version": version, "unchanged": true });
            }
            if !items.is_empty() {
                return json!({ "type": "transcript", "request_id": request_id, "id": id, "source": "jsonl", "version": version, "items": items });
            }
        }
    }
    let Some(path) = path_for(id) else { return empty() };
    let Ok(meta) = path.metadata() else {
        forget(id);
        return empty();
    };
    let modified = meta.modified().ok().and_then(|t| t.duration_since(UNIX_EPOCH).ok()).map_or(0, |d| d.as_millis());
    let version = format!("{}-{modified}", meta.len());
    if version == after {
        return json!({ "type": "transcript", "request_id": request_id, "id": id, "source": "jsonl", "version": version, "unchanged": true });
    }
    let Some(text) = read_tail(&path, meta.len()) else { return empty() };
    let items = items(&transcript::from_jsonl(&text, "").turns);
    if items.is_empty() {
        return empty();
    }
    json!({ "type": "transcript", "request_id": request_id, "id": id, "source": "jsonl", "version": version, "items": items })
}

const MAX_IMAGE_BYTES: u64 = 10 * 1024 * 1024;

pub fn image(request_id: &str, path: &str) -> Value {
    let reply = |data: String, mime: &str, message: &str| json!({ "type": "image", "request_id": request_id, "path": path, "mime": mime, "data": data, "message": message });
    let mime = match Path::new(path).extension().and_then(|e| e.to_str()).map(str::to_lowercase).as_deref() {
        Some("png") => "image/png",
        Some("jpg" | "jpeg") => "image/jpeg",
        Some("gif") => "image/gif",
        Some("webp") => "image/webp",
        Some("bmp") => "image/bmp",
        _ => return reply(String::new(), "", "bukan file gambar"),
    };
    match std::fs::metadata(path) {
        Ok(m) if m.is_file() && m.len() <= MAX_IMAGE_BYTES => {}
        Ok(m) if m.is_file() => return reply(String::new(), mime, "gambar lebih dari 10 MB"),
        _ => return reply(String::new(), mime, "gambar tidak ditemukan di PC"),
    }
    match std::fs::read(path) {
        Ok(bytes) => reply(base64::engine::general_purpose::STANDARD.encode(bytes), mime, ""),
        Err(e) => reply(String::new(), mime, &format!("gambar tidak bisa dibaca: {e}")),
    }
}

fn path_for(id: &str) -> Option<PathBuf> {
    let mut guard = PATHS.lock().ok()?;
    let cache = guard.get_or_insert_with(HashMap::new);
    match cache.get(id) {
        Some(Found::Path(p)) => return Some(p.clone()),
        Some(Found::Missing(at)) if at.elapsed() < LOOKUP_EVERY => return None,
        _ => {}
    }
    let found = sessions::get(id).and_then(|info| handoff::jsonl_path(&info));
    cache.insert(id.to_string(), found.clone().map_or(Found::Missing(Instant::now()), Found::Path));
    found
}

fn forget(id: &str) {
    if let Ok(mut guard) = PATHS.lock() {
        if let Some(cache) = guard.as_mut() {
            cache.remove(id);
        }
    }
}

/// The last TAIL_BYTES of the file, starting at a whole line.
fn read_tail(path: &Path, len: u64) -> Option<String> {
    let mut file = std::fs::File::open(path).ok()?;
    let start = len.saturating_sub(TAIL_BYTES);
    file.seek(SeekFrom::Start(start)).ok()?;
    let mut bytes = Vec::new();
    file.read_to_end(&mut bytes).ok()?;
    let text = String::from_utf8_lossy(&bytes).into_owned();
    Some(if start == 0 { text } else { text.split_once('\n').map(|(_, rest)| rest.to_string()).unwrap_or_default() })
}

/// Turns as the phone draws them; a tool's result is folded into its step.
fn items(turns: &[Turn]) -> Vec<Value> {
    let mut out: Vec<Value> = Vec::new();
    for turn in turns {
        match turn {
            Turn::Owner(s) => out.push(json!({ "k": "user", "text": cap(s, TEXT_CAP) })),
            Turn::Agent(s) => out.push(json!({ "k": "agent", "text": cap(s, TEXT_CAP) })),
            Turn::Tool { name, input } => out.push(json!({ "k": "tool", "name": name, "text": cap(input, INPUT_CAP), "result": "" })),
            Turn::Result(s) => {
                if let Some(last) = out.last_mut().filter(|l| l["k"] == "tool" && l["result"] == "") {
                    last["result"] = json!(cap(s, RESULT_CAP));
                }
            }
            Turn::Screen(_) => {}
        }
    }
    let skip = out.len().saturating_sub(MAX_ITEMS);
    out.split_off(skip)
}

fn cap(text: &str, max: usize) -> String {
    if text.len() <= max {
        return text.to_string();
    }
    let mut end = max;
    while !text.is_char_boundary(end) {
        end -= 1;
    }
    format!("{}\n…", &text[..end])
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn folds_results_into_tool_steps() {
        let turns = vec![
            Turn::Owner("cek".into()),
            Turn::Tool { name: "Bash".into(), input: r#"{"command":"ls"}"#.into() },
            Turn::Result("a\nb".into()),
            Turn::Agent("selesai".into()),
        ];
        let items = items(&turns);
        assert_eq!(items.len(), 3);
        assert_eq!(items[1]["result"], "a\nb");
        assert_eq!(items[2]["k"], "agent");
    }

    #[test]
    fn caps_on_char_boundary() {
        let s = "é".repeat(10);
        assert!(cap(&s, 5).starts_with("éé"));
    }
}
