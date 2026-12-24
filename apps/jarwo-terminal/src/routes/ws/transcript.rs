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

use std::cell::OnceCell;
use std::collections::{HashMap, HashSet};
use std::io::{BufRead, BufReader, Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, Instant, UNIX_EPOCH};

use base64::Engine;
use serde_json::{json, Value};

use crate::domains::session::{handoff, output, sessions, transcript};
use crate::domains::session::transcript::Turn;

/// Only the end of a long conversation is read and sent.
const TAIL_BYTES: u64 = 3 * 1024 * 1024;
const MAX_ITEMS: usize = 240;
const TEXT_CAP: usize = 24 * 1024;
const INPUT_CAP: usize = 2 * 1024;
const RESULT_CAP: usize = 4 * 1024;
/// Looking for a JSONL walks the CLI's session folder: not on every poll.
const LOOKUP_EVERY: Duration = Duration::from_secs(6);

enum Found {
    Path(PathBuf, Option<String>, Option<String>),
    Missing(Instant),
}

static PATHS: Mutex<Option<HashMap<String, Found>>> = Mutex::new(None);

pub async fn route(kind: &str, req: &super::Request) -> Option<Vec<Value>> {
    let (id, request_id) = (req.id.clone(), req.request_id.clone());
    Some(vec![match kind {
        "transcript" => {
            let after = req.text("after");
            super::blocking(&req.request_id, move || Ok(reply(&id, &request_id, &after))).await
        }
        "tool_output" => {
            let body = req.body.clone();
            super::blocking(&req.request_id, move || {
                let mut page = output::read(&id, &body)?;
                page["type"] = json!("tool_output");
                page["id"] = json!(id);
                page["request_id"] = json!(request_id);
                Ok(page)
            }).await
        }
        "image" => {
            let path = req.text("path");
            super::blocking(&req.request_id, move || Ok(image(&request_id, &path))).await
        }
        _ => return None,
    }])
}

/// `working`: the conversation has a turn that has not ended (absent when
/// unchanged). `stalled`: the terminal has been silent too long to believe it.
pub fn reply(id: &str, request_id: &str, after: &str) -> Value {
    let mut frame = conversation(id, request_id, after);
    frame["stalled"] = json!(sessions::quiet_ms(id).is_none_or(|ms| ms > sessions::STALLED_MS));
    frame
}

fn conversation(id: &str, request_id: &str, after: &str) -> Value {
    let empty = || json!({ "type": "transcript", "request_id": request_id, "id": id, "source": "screen", "version": "", "items": [] });
    // OpenCode keeps its conversation in a database, not a JSONL.
    if let Some(info) = sessions::get(id).filter(|i| crate::domains::session::adapters::find(&i.agent).is_some_and(|a| a.id == "opencode")) {
        let previews = format!("-p{}", crate::domains::workspace::previews::generation());
        if let Some((version, mut items, working)) = crate::domains::session::opencode::transcript(&info, after.strip_suffix(previews.as_str()).unwrap_or("")) {
            let version = format!("{version}{previews}");
            if version == after {
                return json!({ "type": "transcript", "request_id": request_id, "id": id, "source": "jsonl", "version": version, "unchanged": true });
            }
            if !items.is_empty() {
                with_cards(id, &mut items);
                return json!({ "type": "transcript", "request_id": request_id, "id": id, "source": "jsonl", "version": version, "working": working, "items": items });
            }
        }
    }
    let Some(path) = path_for(id) else { return empty() };
    let Ok(meta) = path.metadata() else {
        forget(id);
        return empty();
    };
    let modified = meta.modified().ok().and_then(|t| t.duration_since(UNIX_EPOCH).ok()).map_or(0, |d| d.as_millis());
    let version = format!("v9-{}-{modified}-p{}", meta.len(), crate::domains::workspace::previews::generation());
    if version == after {
        return json!({ "type": "transcript", "request_id": request_id, "id": id, "source": "jsonl", "version": version, "unchanged": true });
    }
    let Some((start, text)) = read_tail(&path, meta.len()) else { return empty() };
    let read = transcript::from_jsonl(&text, "");
    let mut items = paired_items(&read.turns, &read.meta, &read.pics, &read.calls,
        || crate::domains::design::review::list(id), |i, step, result| {
            if let Some(&(row, part)) = read.result_rows.get(&i) {
                output::attach(step, id, &(start + row).to_string(), part, result);
            }
        });
    read.journal.attach(id,&mut items);
    if start > 0 && items.first().is_none_or(|i| i["k"] != "user") {
        if let Some(ask) = earlier_ask(id, &path, start) { items.insert(0, ask); }
    }
    if items.is_empty() {
        return empty();
    }
    with_cards(id, &mut items);
    let working = sessions::get(id).is_some_and(|s| read.journal.working(s.started_ms));
    json!({ "type": "transcript", "request_id": request_id, "id": id, "source": "jsonl", "version": version, "working": working, "items": items })
}

/// Diagram and spec picture cards (cards.rs) in the session's workspace, and
/// the files a message carries or names (files.rs).
fn with_cards(id: &str, items: &mut [Value]) {
    if let Ok((_, root)) = crate::domains::design::tool::session_root(&json!({ "jarwo_terminal": id })) {
        super::cards::attach(items, &root);
    }
    super::files::attach(id, items);
}

const MAX_IMAGE_BYTES: u64 = 10 * 1024 * 1024;

fn image_source(path: &str) -> &str {
    if cfg!(windows) && matches!(path.as_bytes(), [b'/', drive, b':', b'/' | b'\\', ..] if drive.is_ascii_alphabetic()) {
        &path[1..]
    } else {
        path
    }
}

pub fn desktop_image(id: &str, path: &str) -> Result<Value, String> {
    let full = desktop_file(id, path)?;
    let result = image("", &full.to_string_lossy());
    if result["data"].as_str().is_none_or(str::is_empty) { return Err(result["message"].as_str().unwrap_or("Gambar tidak dapat dibuka.").into()); }
    Ok(result)
}

/// "Simpan PNG" in a chat card: a picture the PC chat may show, copied to the
/// owner's Downloads as `<name>.png` (a number added when taken) and shown in Explorer.
pub fn save_desktop_image(id: &str, path: &str, name: &str) -> Result<String, String> {
    let full = desktop_file(id, path)?;
    if !full.extension().is_some_and(|e| e.eq_ignore_ascii_case("png")) { return Err("Hanya gambar PNG yang bisa disimpan.".into()); }
    let home = crate::infra::platform::home().ok_or("Folder Downloads tidak ditemukan.")?;
    let downloads = home.join("Downloads");
    std::fs::create_dir_all(&downloads).map_err(|e| e.to_string())?;
    let base = crate::domains::workspace::previews::stem_part(name);
    let base = if base.is_empty() { "gambar".to_string() } else { base };
    let target = (0..100).map(|n| downloads.join(if n == 0 { format!("{base}.png") } else { format!("{base}-{n}.png") }))
        .find(|p| !p.exists()).ok_or("Folder Downloads penuh dengan nama ini.")?;
    std::fs::copy(&full, &target).map_err(|e| e.to_string())?;
    #[cfg(windows)]
    {
        let _ = std::process::Command::new("explorer.exe").arg(format!("/select,{}", target.display())).spawn();
    }
    Ok(target.to_string_lossy().into_owned())
}

/// A picture the PC chat may open: in the session's workspace, or a pasted one.
fn desktop_file(id: &str, path: &str) -> Result<PathBuf, String> {
    let session = sessions::get(id).ok_or("Sesi tidak ditemukan.")?;
    let (_, root) = crate::domains::design::tool::session_root(&json!({ "jarwo_terminal": id }))?;
    let path = Path::new(image_source(path));
    let full = Path::new(&session.cwd).join(path).canonicalize().map_err(|_| "Gambar tidak ditemukan.")?;
    let pasted = pasted_dir().canonicalize().is_ok_and(|dir| full.starts_with(dir));
    // The state folder is refused as a whole; only its folder of pasted pictures is open, and only to pictures (image()).
    if !pasted && (!full.starts_with(&root) || crate::infra::platform::refused(&full)) { return Err("Gambar harus berada di workspace sesi.".into()); }
    Ok(full)
}

fn writes(step: &Value) -> bool {
    const WRITERS: [&str; 9] = ["write", "edit", "multiedit", "notebookedit", "apply_patch", "write_file", "edit_file", "patch", "file_change"];
    step["k"] == "tool" && WRITERS.contains(&step["name"].as_str().unwrap_or_default().to_lowercase().as_str())
}

const PATH_KEYS: [&str; 4] = ["file_path", "path", "notebook_path", "filePath"];

/// The file a tool step wrote. The input may be cut short, so only the value
/// after its key is read.
pub(super) fn written_path(step: &Value) -> Option<String> {
    let text = step["text"].as_str().filter(|_| writes(step))?;
    PATH_KEYS.iter().find_map(|key| {
        let (_, value) = text.split_once(&format!("\"{key}\":"))?;
        serde_json::Deserializer::from_str(value).into_iter::<String>().next()?.ok()
    })
}

/// Whether a tool step's input names `path` as the file it wrote. Quotes in a
/// step's content are escaped, so text inside a file cannot pass for the key.
fn wrote(step: &Value, path: &str) -> bool {
    if !writes(step) {
        return false;
    }
    let text = step["text"].as_str().unwrap_or_default();
    let quoted = json!(path).to_string();
    PATH_KEYS.iter().any(|key| text.contains(&format!("\"{key}\":{quoted}")))
}

/// A file outside the workspace that this session's agent wrote, for the PC
/// chat's "Buka". Only paths its own conversation names as written.
pub fn written_file(id: &str, path: &str) -> Result<crate::domains::workspace::ide_files::Opened, String> {
    let conversation = reply(id, "", "");
    if !conversation["items"].as_array().is_some_and(|items| items.iter().any(|step| wrote(step, path))) {
        return Err("File ini tidak ditulis oleh sesi ini.".into());
    }
    let full = Path::new(path).canonicalize().map_err(|_| "File tidak ditemukan.")?;
    if crate::infra::platform::refused(&full) {
        return Err("File ini tidak boleh dibuka dari chat.".into());
    }
    let (Some(folder), Some(name)) = (full.parent(), full.file_name()) else { return Err("File tidak ditemukan.".into()) };
    crate::domains::workspace::ide_files::read(folder, &name.to_string_lossy())
}

pub fn image(request_id: &str, path: &str) -> Value {
    let reply = |data: String, mime: &str, message: &str| json!({ "type": "image", "request_id": request_id, "path": path, "mime": mime, "data": data, "message": message });
    // Retain the original link for the phone while resolving its Windows drive.
    let source = image_source(path);
    let mime = match Path::new(source).extension().and_then(|e| e.to_str()).map(str::to_lowercase).as_deref() {
        Some("png") => "image/png",
        Some("jpg" | "jpeg") => "image/jpeg",
        Some("gif") => "image/gif",
        Some("webp") => "image/webp",
        Some("bmp") => "image/bmp",
        _ => return reply(String::new(), "", "bukan file gambar"),
    };
    match std::fs::metadata(source) {
        Ok(m) if m.is_file() && m.len() <= MAX_IMAGE_BYTES => {}
        Ok(m) if m.is_file() => return reply(String::new(), mime, "gambar lebih dari 10 MB"),
        _ => return reply(String::new(), mime, "gambar tidak ditemukan di PC"),
    }
    match std::fs::read(source) {
        Ok(bytes) => reply(base64::engine::general_purpose::STANDARD.encode(bytes), mime, ""),
        Err(e) => reply(String::new(), mime, &format!("gambar tidak bisa dibaca: {e}")),
    }
}

fn path_for(id: &str) -> Option<PathBuf> {
    let info = sessions::get(id)?;
    let mut guard = PATHS.lock().ok()?;
    let cache = guard.get_or_insert_with(HashMap::new);
    match cache.get(id) {
        Some(Found::Path(p, thread, explicit)) if *thread == info.cli_session && *explicit == info.transcript => {
            // A cached filename is only a hint. Revalidate metadata and root
            // after replacement, including when the new log is a symlink.
            let mut cached = info.clone();
            cached.transcript = Some(p.to_string_lossy().into_owned());
            drop(guard);
            let valid = handoff::jsonl_path(&cached);
            if valid.is_none() { forget(id); }
            return valid;
        }
        Some(Found::Missing(at)) if at.elapsed() < LOOKUP_EVERY => return None,
        _ => {}
    }
    drop(guard);
    let found = handoff::jsonl_path(&info);
    let mut guard = PATHS.lock().ok()?;
    let cache = guard.get_or_insert_with(HashMap::new);
    if cache.len() >= 256 { cache.clear(); }
    cache.insert(id.to_string(), found.clone().map_or(Found::Missing(Instant::now()), |p| Found::Path(p, info.cli_session, info.transcript)));
    found
}

fn forget(id: &str) {
    if let Ok(mut guard) = PATHS.lock() {
        if let Some(cache) = guard.as_mut() {
            cache.remove(id);
        }
    }
}

/// How far a session's log was searched, and the owner's last message in it.
struct Asked {
    path: PathBuf,
    end: u64,
    ask: Option<Value>,
}

static ASKED: Mutex<Option<HashMap<String, Asked>>> = Mutex::new(None);

/// The owner's last message before `end`, where the tail starts. A turn that
/// reads pictures or large files passes TAIL_BYTES by itself, and the message
/// it answers was gone from the chat. The first call reads the log up to
/// there, the next ones only what the tail has left behind since.
fn earlier_ask(id: &str, path: &Path, end: u64) -> Option<Value> {
    let known = ASKED.lock().ok()?.as_mut().and_then(|m| m.remove(id)).filter(|a| a.path == path && a.end <= end);
    let mut asked = known.unwrap_or_else(|| Asked { path: path.to_path_buf(), end: 0, ask: None });
    search_ask(&mut asked, end)?;
    let ask = asked.ask.clone();
    let mut guard = ASKED.lock().ok()?;
    let cache = guard.get_or_insert_with(HashMap::new);
    if cache.len() >= 256 { cache.clear(); }
    cache.insert(id.to_string(), asked);
    ask
}

fn search_ask(asked: &mut Asked, end: u64) -> Option<()> {
    let mut file = std::fs::File::open(&asked.path).ok()?;
    file.seek(SeekFrom::Start(asked.end)).ok()?;
    let mut reader = BufReader::with_capacity(256 * 1024, file.take(end - asked.end));
    let mut line = Vec::new();
    loop {
        line.clear();
        if reader.read_until(b'\n', &mut line).ok()? == 0 { break; }
        let Ok(text) = std::str::from_utf8(&line) else { continue };
        // Most of a log is tool output: parse only rows that can hold a prompt.
        if !(text.contains("\"user\"") || text.contains("\"queued_command\"")) || text.contains("\"type\":\"tool_result\"") {
            continue;
        }
        let read = transcript::from_jsonl(text, "");
        let items = paired_items(&read.turns, &read.meta, &read.pics, &read.calls, Vec::new, |_, _, _| {});
        if let Some(ask) = items.into_iter().rev().find(|i| i["k"] == "user") { asked.ask = Some(ask); }
    }
    asked.end = end;
    Some(())
}

/// The last TAIL_BYTES of the file, starting at a whole line.
fn read_tail(path: &Path, len: u64) -> Option<(u64, String)> {
    let mut file = std::fs::File::open(path).ok()?;
    let start = len.saturating_sub(TAIL_BYTES);
    let from = start.saturating_sub(1);
    file.seek(SeekFrom::Start(from)).ok()?;
    let mut bytes = Vec::new();
    file.take(len - from).read_to_end(&mut bytes).ok()?;
    let skip = if start == 0 { 0 } else { bytes.iter().position(|b| *b == b'\n')? + 1 };
    // Appending a multibyte character can straddle two polls. Keep offsets
    // exact by leaving the unfinished line for the next poll.
    let text = match std::str::from_utf8(&bytes[skip..]) {
        Ok(text) => text,
        Err(e) => std::str::from_utf8(&bytes[skip..skip + e.valid_up_to()]).ok()?.rsplit_once('\n')?.0,
    };
    Some((from + skip as u64, text.to_owned()))
}

/// Turns as the phone draws them; a tool's result is folded into its step.
#[cfg(test)]
fn items(turns: &[Turn], meta: &[(u64, u64)], pics: &[(usize, String)], designs: impl Fn() -> Vec<Value>) -> Vec<Value> {
    paired_items(turns, meta, pics, &HashMap::new(), designs, |_, _, _| {})
}

fn paired_items(turns: &[Turn], meta: &[(u64, u64)], pics: &[(usize, String)], calls: &HashMap<usize, String>, designs: impl Fn() -> Vec<Value>, attach: impl Fn(usize, &mut Value, &str)) -> Vec<Value> {
    let mut pending = HashMap::new();
    let mut out: Vec<Value> = Vec::new();
    let registered = OnceCell::<Vec<Value>>::new();
    let mut shown = HashSet::new();
    for (i, turn) in turns.iter().enumerate() {
        let before = out.len();
        let mut completed = None;
        'turn: { match turn {
            Turn::Owner(s) => {
                let mut item = json!({ "k": "user", "text": cap(s, TEXT_CAP) });
                let saved: Vec<String> = pics.iter().filter(|(at, _)| *at == i).filter_map(|(_, url)| pasted(url)).collect();
                if !saved.is_empty() {
                    item["pics"] = json!(saved);
                }
                out.push(item);
            }
            Turn::Agent(s) => out.push(json!({ "k": "agent", "text": cap(s, TEXT_CAP) })),
            Turn::Tool { name, input } => {
                if let Some(id) = calls.get(&i) { pending.insert(id, before); }
                out.push(json!({ "k": "tool", "name": name, "text": cap(&output::path_first(input, INPUT_CAP), INPUT_CAP), "result": "" }));
            }
            Turn::FileChange { path, add, del } => out.push(json!({
                "k": "tool", "name": "file_change", "text": json!({ "path": path, "add": add, "del": del }).to_string(), "result": ""
            })),
            Turn::Result(s) => {
                completed = match calls.get(&i) {
                    Some(id) => pending.remove(id),
                    None => out.iter().rposition(|l| l["name"] != "file_change")
                        .filter(|idx| out[*idx]["k"] == "tool" && out[*idx]["result"] == ""
                            && !pending.values().any(|p| p == idx)),
                };
                let step = completed.and_then(|idx| out.get_mut(idx));
                // A yielded exec returns the design marker in its wait result.
                // Recognize saved designs before capping output, regardless of the tool name.
                let mut markers = s
                    .split("[design:")
                    .skip(1)
                    .filter_map(|tail| tail.split_once(']').map(|(id, _)| id))
                    .filter_map(|id| registered.get_or_init(&designs).iter().find(|d| d["id"] == id).map(|d| (id, d)))
                    .peekable();
                if markers.peek().is_none() {
                    if let Some(step) = step {
                        step["result"] = json!(output::excerpt(s, RESULT_CAP));
                        if s.len() > RESULT_CAP { attach(i, step, s); }
                    }
                    break 'turn;
                }
                let mut cards = markers.filter(|(id, _)| shown.insert(*id)).map(|(id, design)| {
                    json!({ "k": "tool", "name": "tampilkan_desain", "text": "Menampilkan desain", "result": format!("[design:{id}]"), "design": design })
                });
                if let Some(card) = cards.next() {
                    if let Some(step) = step {
                        *step = card;
                    } else {
                        out.push(card);
                    }
                    out.extend(cards);
                }
            }
            Turn::Screen(_) => {}
        } }
        if let Some(&(at, tok)) = meta.get(i) {
            if let Some(idx) = completed {
                stamp(&mut out[idx..=idx], 0, at, tok);
            } else if out.len() > before {
                stamp(&mut out, before, at, tok);
            }
        }
    }
    transcript::recent(out, MAX_ITEMS)
}

/// Where pasted pictures are kept: outside any workspace, one file per picture (named by its content).
pub fn pasted_dir() -> PathBuf {
    crate::infra::platform::state_dir().join("pasted")
}

/// A pasted picture (a data URL) saved once to `pasted_dir()`; its path, or None when it cannot be.
// shortcut: files are never removed; prune by age if the folder grows large.
fn pasted(url: &str) -> Option<String> {
    let (head, data) = url.strip_prefix("data:image/")?.split_once(";base64,")?;
    let ext = match head { "jpeg" | "jpg" => "jpg", "png" | "gif" | "webp" | "bmp" => head, _ => return None };
    let path = pasted_dir().join(format!("{}.{ext}", crate::helpers::diff::fnv(data.as_bytes())));
    if !path.is_file() {
        let bytes = base64::engine::general_purpose::STANDARD.decode(data).ok()?;
        if bytes.len() as u64 > MAX_IMAGE_BYTES {
            return None;
        }
        std::fs::create_dir_all(pasted_dir()).ok()?;
        std::fs::write(&path, bytes).ok()?;
    }
    Some(path.to_string_lossy().into_owned())
}

/// When and at what cost: items this turn added get its time, the first its tokens;
/// a result folded into its step moves the step's time to its end and adds its tokens.
fn stamp(out: &mut [Value], before: usize, at: u64, tok: u64) {
    let from = if out.len() > before { before } else { out.len().saturating_sub(1) };
    let Some(first) = out.get_mut(from) else { return };
    if tok > 0 {
        first["tok"] = json!(first["tok"].as_u64().unwrap_or(0) + tok);
    }
    if at > 0 {
        for item in &mut out[from..] {
            item["at"] = json!(at);
        }
    }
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
    fn parallel_results_stay_with_their_call_even_across_messages() {
        let lines = [
            r#"{"type":"assistant","message":{"role":"assistant","content":[{"type":"tool_use","id":"a","name":"first"},{"type":"tool_use","id":"b","name":"second"}]}}"#,
            r#"{"type":"user","message":{"role":"user","content":[{"type":"tool_result","tool_use_id":"missing","content":"unknown"},{"type":"tool_result","tool_use_id":"a","content":"failed"},{"type":"tool_result","tool_use_id":"b","content":"passed"}]}}"#,
            r#"{"type":"response_item","payload":{"type":"function_call","call_id":"c","name":"check"}}"#,
            r#"{"type":"response_item","payload":{"type":"function_call_output","call_id":"c","output":"exit 1"}}"#,
            r#"{"type":"message","message":{"role":"assistant","content":[{"type":"toolCall","id":"d","name":"read"}]}}"#,
            r#"{"type":"message","message":{"role":"toolResult","toolCallId":"d","content":[{"type":"text","text":"ok"}]}}"#,
        ];
        let t = transcript::from_jsonl(&lines.join("\n"), "");
        let feed = paired_items(&t.turns, &t.meta, &t.pics, &t.calls, Vec::new, |_, _, _| {});
        let results: Vec<_> = feed.iter().map(|item| item["result"].as_str().unwrap()).collect();
        assert_eq!(results, ["failed", "passed", "exit 1", "ok"]);
    }

    #[test]
    fn completed_codex_file_changes_keep_the_exec_result() {
        let log = [
            r#"{"type":"response_item","payload":{"type":"custom_tool_call","name":"exec","input":"edit files"}}"#,
            r#"{"type":"event_msg","payload":{"type":"item_completed","item":{"type":"FileChange","status":"completed","changes":{"src/old.rs":{"type":"update","move_path":"src/new.rs","unified_diff":"--- old\n+++ new\n@@ -1 +1,2 @@\n-before\n+after\n+next"}}}}}"#,
        ];
        let parsed = transcript::from_jsonl(&log.join("\n"), "");
        assert_eq!(parsed.files, ["src/new.rs"]);
        let feed = items(&parsed.turns, &parsed.meta, &parsed.pics, Vec::new);
        assert_eq!(feed[1]["name"], "file_change");
        let change: Value = serde_json::from_str(feed[1]["text"].as_str().unwrap()).unwrap();
        assert_eq!(change, json!({ "path": "src/new.rs", "add": 2, "del": 1 }));

        let with_result = format!("{}\n{}", log.join("\n"),
            r#"{"type":"response_item","payload":{"type":"custom_tool_call_output","output":"done"}}"#);
        let parsed = transcript::from_jsonl(&with_result, "");
        let feed = items(&parsed.turns, &parsed.meta, &parsed.pics, Vec::new);
        assert_eq!(feed[0]["result"], "done");
        assert_eq!(feed[1]["name"], "file_change");
    }

    #[test]
    fn items_carry_time_and_tokens_and_a_result_moves_its_step_to_its_end() {
        let turns = vec![
            Turn::Owner("cek".into()),
            Turn::Tool { name: "Bash".into(), input: "{}".into() },
            Turn::Result("ok".into()),
        ];
        let feed = items(&turns, &[(1000, 0), (2000, 50), (7000, 0)], &[], Vec::new);
        assert_eq!((feed[0]["at"].as_u64(), feed[0].get("tok")), (Some(1000), None));
        assert_eq!((feed[1]["at"].as_u64(), feed[1]["tok"].as_u64()), (Some(7000), Some(50)));
        assert!(items(&turns, &[], &[], Vec::new)[1].get("at").is_none());
    }

    #[test]
    fn folds_results_into_tool_steps() {
        let turns = vec![
            Turn::Owner("cek".into()),
            Turn::Tool { name: "Bash".into(), input: r#"{"command":"ls"}"#.into() },
            Turn::Result("a\nb".into()),
            Turn::Agent("selesai".into()),
        ];
        let items = items(&turns, &[], &[], || panic!("a normal tool result does not load designs"));
        assert_eq!(items.len(), 3);
        assert_eq!(items[1]["result"], "a\nb");
        assert_eq!(items[2]["k"], "agent");
    }

    #[test]
    fn yielded_designs_get_a_card_at_completion() {
        let input = [
            r#"{"type":"response_item","payload":{"type":"custom_tool_call","name":"exec","input":"await tools.tampilkan_desain(args)"}}"#,
            r#"{"type":"response_item","payload":{"type":"custom_tool_call_output","output":"Script running with cell ID 26"}}"#,
            r#"{"type":"response_item","payload":{"type":"function_call","name":"wait","arguments":"{\"cell_id\":\"26\"}"}}"#,
            r#"{"type":"response_item","payload":{"type":"function_call_output","output":[{"type":"input_text","text":"Rancangan siap [design:1796191590049-pipeline]."}]}}"#,
        ]
        .join("\n");
        let transcript = transcript::from_jsonl(&input, "");
        let feed = items(&transcript.turns, &transcript.meta, &transcript.pics, || vec![json!({ "id": "1796191590049-pipeline" })]);
        assert_eq!(feed.len(), 2);
        assert_eq!(feed[0]["result"], "Script running with cell ID 26");
        assert_eq!(feed[1]["name"], "tampilkan_desain");
        assert!(feed[1]["result"].as_str().unwrap().contains("[design:1796191590049-pipeline]"));
    }

    #[test]
    fn only_registered_designs_get_cards_once_even_after_long_output() {
        let results = vec![
            Turn::Result("[design:1-other-session]".into()),
            Turn::Tool { name: "exec".into(), input: "script".into() },
            Turn::Result(format!("{} [design:2-pipeline] [design:3-kanban]", "x".repeat(RESULT_CAP))),
            Turn::Result("[design:2-pipeline]".into()),
        ];
        let feed = items(&results, &[], &[], || vec![json!({ "id": "2-pipeline" }), json!({ "id": "3-kanban" })]);
        let cards = feed.iter().filter(|item| item["name"] == "tampilkan_desain").collect::<Vec<_>>();
        assert_eq!(cards.len(), 2);
        assert!(cards[0]["result"].as_str().unwrap().contains("[design:2-pipeline]"));
        assert!(cards[1]["result"].as_str().unwrap().contains("[design:3-kanban]"));
    }

    #[test]
    #[cfg(windows)]
    fn reads_windows_images_linked_from_markdown() {
        let path = std::env::temp_dir().join(format!("jt-preview-{}.png", std::process::id()));
        std::fs::write(&path, b"sample image bytes").unwrap();
        let markdown = format!("/{}", path.to_string_lossy().replace('\\', "/"));
        let reply = image("req", &markdown);
        let _ = std::fs::remove_file(path);
        assert_eq!(reply["path"], markdown);
        assert_eq!(reply["mime"], "image/png");
        assert_eq!(reply["message"], "");
        assert_eq!(reply["data"], "c2FtcGxlIGltYWdlIGJ5dGVz");
    }

    #[test]
    fn a_long_turn_keeps_the_message_that_started_it() {
        let mut turns = vec![Turn::Owner("old".into()), Turn::Owner("my question".into())];
        for _ in 0..MAX_ITEMS + 20 {
            turns.push(Turn::Tool { name: "Read".into(), input: "{}".into() });
        }
        let feed = items(&turns, &[], &[], Vec::new);
        assert_eq!(feed.len(), MAX_ITEMS + 1);
        assert_eq!(feed[0]["text"], "my question");
    }

    #[test]
    fn a_message_before_the_tail_is_found_and_the_search_continues() {
        let user = |s: &str| format!("{}\n", json!({ "type": "user", "message": { "role": "user", "content": s } }));
        let result = format!("{}\n", json!({ "type": "user", "message": { "role": "user", "content": [{ "type": "tool_result", "tool_use_id": "a", "content": "x" }] } }));
        let path = std::env::temp_dir().join(format!("jt-ask-{}.jsonl", std::process::id()));
        let first = format!("{}{result}", user("first"));
        let log = format!("{first}{}{result}", user("second"));
        std::fs::write(&path, &log).unwrap();
        let early = earlier_ask("ask-test", &path, first.len() as u64);
        let later = earlier_ask("ask-test", &path, log.len() as u64);
        let _ = std::fs::remove_file(&path);
        assert_eq!(early.unwrap()["text"], "first");
        assert_eq!(later.unwrap()["text"], "second");
    }

    #[test]
    fn only_a_file_the_agent_wrote_can_be_opened() {
        let path = r"C:\Users\me\note.md";
        let step = |name: &str, input: Value| json!({ "k": "tool", "name": name, "text": input.to_string() });
        assert!(wrote(&step("Write", json!({ "content": "x", "file_path": path })), path));
        let long = json!({ "file_path": path, "zcontent": "x".repeat(5000) }).to_string();
        assert!(wrote(&json!({ "k": "tool", "name": "Write", "text": cap(&long, INPUT_CAP) }), path));
        let sorted = json!({ "content": "x".repeat(5000), "file_path": path }).to_string();
        let feed = items(&[Turn::Tool { name: "Write".into(), input: sorted }], &[], &[], Vec::new);
        assert!(wrote(&feed[0], path), "a long content does not push the path out");
        assert!(!wrote(&step("Read", json!({ "file_path": path })), path));
        assert!(!wrote(&step("Write", json!({ "file_path": "a.md", "content": json!({ "file_path": path }).to_string() })), path));
        assert!(!wrote(&step("Write", json!({ "file_path": format!("{path}.bak") })), path));
    }

    #[test]
    fn caps_on_char_boundary() {
        let s = "é".repeat(10);
        assert!(cap(&s, 5).starts_with("éé"));
    }
}
