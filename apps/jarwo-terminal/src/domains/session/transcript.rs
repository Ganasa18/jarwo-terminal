//! A session's conversation, read back for a handoff: from the CLI's own
//! JSONL when it keeps one (Claude Code, Codex, Pi), else from the terminal's
//! screen. One reader understands the three JSONL shapes:
//!   Claude  {"type":"user|assistant","message":{"content":[text|tool_use|tool_result]}}
//!   Codex   {"type":"response_item","payload":{"type":"message|function_call|…"}}
//!   Pi      {"type":"message","message":{"role":"user|assistant|toolResult","content":[text|toolCall]}}
//! Formats change between CLI versions; whatever is not recognised is
//! skipped, and the screen is the fallback.

use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};

use serde_json::Value;

#[derive(Debug, Clone, PartialEq)]
pub enum Turn {
    Owner(String),
    Agent(String),
    Tool { name: String, input: String },
    Result(String),
    FileChange { path: String, add: usize, del: usize },
    /// The terminal's text, when no transcript could be read.
    Screen(String),
}

#[derive(Default)]
pub(crate) struct Journal {
    pub(crate) entries: Vec<Entry>,
    /// The last line's time: where an interrupted turn ends (journal.rs).
    pub(crate) last_at: u64,
    /// Pi's edit calls waiting for their result: call id → input.
    pub(super) calls: std::collections::HashMap<String, Value>,
    /// The last turn was begun by Claude Code itself, which has not answered it (journal.rs).
    pub(super) unasked: bool,
    /// Set while the last turn is one that an error ended.
    pub(crate) stopped: Option<Stopped>,
    /// Commands left running in the background, by the CLI's own id (background.rs).
    pub(super) background: std::collections::BTreeMap<String, super::background::Background>,
    /// Commands waiting for their result: call id → command; and the last one given.
    pub(super) commands: std::collections::HashMap<String, String>,
    pub(crate) last_command: String,
}
pub(crate) struct Entry {
    pub(crate) key: String,
    pub(crate) started: u64,
    pub(crate) ended: u64,
    pub(crate) changes: Vec<Value>,
    /// Its changes can only be undone from a snapshot of the folder (Codex).
    pub(crate) snapshot: bool,
}

/// The error that ended the last turn, in the CLI's words.
#[derive(Clone, Debug, Default, PartialEq)]
pub(crate) struct Stopped {
    pub text: String,
    /// The CLI itself says it is the account's usage limit.
    pub limit: bool,
    /// When that limit passes (epoch ms), when the CLI says; else 0.
    pub resets_ms: u64,
}

impl Journal {
    pub(crate) fn record(&mut self, v: &Value, at: u64) {
        self.note_command(v, at);
        if v["type"] != "event_msg" {
            return;
        }
        let p = &v["payload"];
        match p["type"].as_str() {
            Some("task_started") => {
                self.stopped = None;
                let key = p["turn_attribution"]["turn_id"]
                    .as_str()
                    .or_else(|| p["turn_id"].as_str())
                    .map(str::to_owned)
                    .unwrap_or_else(|| at.to_string());
                self.entries.push(Entry {
                    key,
                    started: at,
                    ended: 0,
                    changes: vec![],
                    snapshot: true,
                });
            }
            Some("task_complete" | "turn_aborted") => {
                if let Some(last) = self.entries.last_mut() {
                    last.ended = at
                }
                let error = &p["error"];
                self.stopped = error.is_object().then(|| Stopped {
                    text: error["message"].as_str().unwrap_or_default().into(),
                    limit: error["codex_error_info"] == "usage_limit_exceeded",
                    resets_ms: 0,
                });
            }
            Some("item_completed") if p["item"]["type"] == "FileChange" && p["item"]["status"] == "completed" => {
                if let Some(last) = self.entries.last_mut() {
                    last.changes.push(p["item"]["changes"].clone())
                }
            }
            _ => {}
        }
    }
}

#[derive(Default)]
pub struct Transcript {
    pub(crate) journal: Journal,
    pub turns: Vec<Turn>,
    /// Where it came from: the JSONL path, or "isi layar terminal".
    pub source: String,
    /// The last plan the agent kept (TodoWrite / update_plan): (done, text).
    pub todos: Vec<(bool, String)>,
    /// Files the agent edited, in order, without repeats.
    pub files: Vec<String>,
    /// Per turn, in step with `turns`: (epoch ms of its line or 0, tokens of the model call it came from).
    pub meta: Vec<(u64, u64)>,
    /// Pictures the owner pasted: (index of their Owner turn, data URL).
    pub pics: Vec<(usize, String)>,
    /// Provider correlation IDs keyed by turn index, including out-of-order results.
    pub calls: std::collections::HashMap<usize, String>,
    /// Byte position of the original JSONL row and turn within that row.
    pub result_rows: std::collections::HashMap<usize, (u64, usize)>,
}

fn norm(path: &str) -> String {
    let path = path.trim_start_matches(r"\\?\").replace('\\', "/");
    if cfg!(windows) { path.to_lowercase() } else { path }
}

fn inside(root: &Path, path: &Path) -> bool {
    path.extension().is_some_and(|e| e == "jsonl") && path.is_file()
        && root.canonicalize().ok().zip(path.canonicalize().ok())
            .is_some_and(|(base, file)| file.starts_with(base))
}

#[cfg(test)]
fn find_jsonl(root: &Path, cwd: &str, since_ms: u64) -> Option<PathBuf> {
    session_log(root, cwd, since_ms, None, None)
}

pub(super) fn session_log(root: &Path, cwd: &str, since_ms: u64, thread: Option<&str>, explicit: Option<&Path>) -> Option<PathBuf> {
    let thread = thread.filter(|s| !s.is_empty());
    let valid = |p: &Path| inside(root, p) && matches_log(p, cwd, thread, since_ms);
    if let Some(path) = explicit {
        return valid(path).then(|| path.to_owned());
    }
    let since = SystemTime::UNIX_EPOCH + Duration::from_millis(since_ms.saturating_sub(60_000));
    let mut found = None;
    let mut ambiguous = false;
    walk(root, 0, &mut |path| {
        if ambiguous || !path.metadata().and_then(|m| m.modified()).is_ok_and(|m| m >= since) {
            return;
        }
        if valid(path) {
            ambiguous = found.replace(path.to_owned()).is_some();
        }
    });
    if ambiguous { None } else { found }
}

/// Codex guardian and other child rollouts mention the same project and may
/// be newer than the user's thread. Only trust the first metadata record.
pub(super) fn codex_path(root: &Path, cwd: &str, started: u64, thread: Option<&str>, explicit: Option<&Path>) -> Option<PathBuf> {
    use std::io::{BufRead, BufReader, Read};

    // Hook paths must stay inside this adapter’s transcript directory.

    let folder = norm(cwd);
    let thread = thread.filter(|s| !s.is_empty());
    let rank = |path: &Path| -> Option<u64> {
        if !inside(root, path) { return None; }
        let mut line = String::new();
        BufReader::new(std::fs::File::open(path).ok()?.take(256 * 1024)).read_line(&mut line).ok()?;
        let header: Value = serde_json::from_str(&line).ok()?;
        let meta = &header["payload"];
        let source = &meta["source"];
        if header["type"] != "session_meta" || source.get("subagent").is_some() || source == "subagent" {
            return None;
        }
        if folder.is_empty() || norm(meta["cwd"].as_str()?) != folder {
            return None;
        }
        if let Some(id) = thread {
            return (meta["id"] == id).then_some(0);
        }
        // Codex writes the file at the first prompt, however long after launch:
        // the row's own timestamp is that moment, the payload's is the launch.
        let at = meta["timestamp"].as_str().or_else(|| header["timestamp"].as_str())
            .and_then(crate::domains::usage::live::iso_to_ms)
            .or_else(|| path.metadata().ok()?.created().ok()?.duration_since(SystemTime::UNIX_EPOCH).ok().map(|d| d.as_millis() as u64))?;
        let distance = at.abs_diff(started);
        (distance <= 60_000).then_some(distance)
    };
    if let Some(path) = explicit.filter(|p| rank(p).is_some()) {
        return Some(path.to_path_buf());
    }
    // Without a hook ID, prefer the launch nearest this terminal's start,
    // not whichever session last wrote output in the same workspace.
    let since = SystemTime::UNIX_EPOCH + Duration::from_millis(started.saturating_sub(60_000));
    let mut best: Option<(u64, PathBuf)> = None;
    let mut tied = false;
    walk(root, 0, &mut |path| {
        if path.extension().is_none_or(|ext| ext != "jsonl") {
            return;
        }
        if let Some(id) = thread {
            if !path.file_stem().and_then(|s| s.to_str()).is_some_and(|s| s.ends_with(id)) {
                return;
            }
        } else if !path.metadata().and_then(|m| m.modified()).is_ok_and(|m| m >= since) {
            return;
        }
        if let Some(distance) = rank(path) {
            if best.as_ref().is_none_or(|(old, _)| distance < *old) {
                best = Some((distance, path.to_path_buf()));
                tied = false;
            } else if best.as_ref().is_some_and(|(old, _)| distance == *old) {
                tied = true;
            }
        }
    });
    best.filter(|_| !tied).map(|(_, path)| path)
}

fn walk(dir: &Path, depth: usize, found: &mut dyn FnMut(&Path)) {
    if depth > 5 {
        return;
    }
    for entry in std::fs::read_dir(dir).into_iter().flatten().flatten() {
        let path = entry.path();
        match entry.file_type() {
            Ok(t) if t.is_dir() => walk(&path, depth + 1, found),
            Ok(t) if t.is_file() => found(&path),
            Ok(_) => {}
            Err(_) => {}
        }
    }
}

/// Claude puts cwd and sessionId on messages. Pi uses a session header.
fn matches_log(path: &Path, cwd: &str, thread: Option<&str>, started: u64) -> bool {
    let Some((id, at)) = log_header(path, cwd, false) else { return false };
    if let Some(wanted) = thread { return wanted == id; }
    if started == 0 { return true; }
    let created = at.or_else(|| path.metadata().ok()?.created().ok()?
        .duration_since(SystemTime::UNIX_EPOCH).ok().map(|d| d.as_millis() as u64));
    created.is_some_and(|ms| ms.abs_diff(started) <= 60_000)
}

/// Read identity only from the session header, never from conversation text.
/// Some older display logs have a cwd but no resumable ID.
pub(super) fn log_identity(path: &Path, cwd: &str, codex: bool) -> Option<String> {
    log_header(path, cwd, codex).map(|(id, _)| id)
}

fn log_header(path: &Path, cwd: &str, codex: bool) -> Option<(String, Option<u64>)> {
    use std::io::{BufRead, BufReader, Read};
    let file = std::fs::File::open(path).ok()?;
    let lines = BufReader::new(file.take(256 * 1024)).lines();
    for line in lines.take(if codex { 1 } else { 64 }).map_while(Result::ok) {
        let Ok(v) = serde_json::from_str::<Value>(&line) else { continue };
        let record = if codex { &v["payload"] } else { &v };
        let Some(folder) = record["cwd"].as_str() else { continue };
        if cwd.is_empty() || norm(folder) != norm(cwd) || v["isSidechain"] == true {
            return None;
        }
        if codex && (v["type"] != "session_meta" || record["source"] == "subagent"
            || record["source"].get("subagent").is_some()) {
            return None;
        }
        let key = if codex || v["type"] == "session" { "id" } else { "sessionId" };
        let at = v["timestamp"].as_str().and_then(crate::domains::usage::live::iso_to_ms);
        return Some((record[key].as_str().unwrap_or_default().to_owned(), at));
    }
    None
}

pub fn from_jsonl(text: &str, source: &str) -> Transcript {
    parse_lines(text.split_inclusive('\n'), source, true)
}

/// Handoffs may span months. Retain parsed turns without also holding a
/// complete copy of the raw log or embedded image payloads.
pub(super) fn handoff_log(path: &Path) -> std::io::Result<Transcript> {
    use std::io::{BufRead, BufReader};
    let mut error = None;
    let lines = BufReader::new(std::fs::File::open(path)?).lines().map_while(|line| match line {
        Ok(text) => Some(text),
        Err(e) => { error = Some(e); None }
    });
    let t = parse_lines(lines, &path.display().to_string(), false);
    error.map_or(Ok(t), Err)
}

fn parse_lines(lines: impl Iterator<Item = impl AsRef<str>>, source: &str, keep_pictures: bool) -> Transcript {
    let mut t = Transcript { source: source.to_string(), ..Default::default() };
    // Claude logs a message once per content block, with its usage each time.
    let mut counted = std::collections::HashSet::new();
    let mut codex_total = None;
    let mut position = 0u64;
    for line in lines {
        let start = position;
        position += line.as_ref().len() as u64;
        let Ok(v) = serde_json::from_str::<Value>(line.as_ref()) else { continue };
        let at = v.get("timestamp").and_then(Value::as_str).and_then(crate::domains::usage::live::iso_to_ms).unwrap_or(0);
        let tokens = line_tokens(&v, &mut counted, &mut codex_total);
        let before = t.turns.len();
        read_line(&mut t, &v);
        if keep_pictures {
            t.journal.record(&v, at);
            t.journal.record_line(&v, at);
            for i in before..t.turns.len() {
                if matches!(t.turns[i], Turn::Result(_)) {
                    t.result_rows.insert(i, (start, i - before));
                }
            }
        } else { t.pics.clear(); }
        t.meta.resize(t.turns.len(), (at, 0));
        if let Some(last) = t.meta.last_mut() {
            last.1 += tokens;
        }
    }
    t
}

/// The tokens a line reports: Claude and Pi on the assistant message, Codex in a token_count event.
fn line_tokens(v: &Value, counted: &mut std::collections::HashSet<String>, codex_total: &mut Option<u64>) -> u64 {
    if v["type"] == "event_msg" && v["payload"]["type"] == "token_count" {
        let info = &v["payload"]["info"];
        // Rate limit notifications can repeat the last call. Match usage/tokens.
        if let Some(total) = info["total_token_usage"]["total_tokens"].as_u64() {
            if codex_total.replace(total) == Some(total) { return 0; }
        }
        return info["last_token_usage"]["total_tokens"].as_u64().unwrap_or(0);
    }
    let usage = &v["message"]["usage"];
    if !usage.is_object() {
        return 0;
    }
    let id = v["message"]["id"].as_str().or(v["requestId"].as_str()).unwrap_or_default();
    if !id.is_empty() && !counted.insert(id.to_string()) {
        return 0;
    }
    if let Some(total) = usage["totalTokens"].as_u64() {
        return total;
    }
    ["input_tokens", "output_tokens", "cache_creation_input_tokens", "cache_read_input_tokens", "input", "output", "cacheRead", "cacheWrite"]
        .iter()
        .filter_map(|k| usage[*k].as_u64())
        .sum()
}

fn read_line(t: &mut Transcript, v: &Value) {
    // isCompactSummary: Claude's own summary after a compaction, logged as the user's.
    if v["isMeta"] == true || v["isCompactSummary"] == true {
        return;
    }
    if v["type"] == "event_msg" {
        let event = &v["payload"];
        let item = &event["item"];
        if event["type"] == "item_completed" && item["type"] == "FileChange" && item["status"] == "completed" {
            codex_file_changes(t, item);
        }
        return;
    }
    if matches!(v.get("type").and_then(Value::as_str), Some("summary" | "file-history-snapshot" | "turn_context" | "session_meta")) {
        return;
    }
    let kind = v.get("type").and_then(Value::as_str);
    let (m, role, content_field) = if kind == Some("attachment") {
        // Claude records a human prompt delivered mid-turn as an
        // attachment. Enqueue/remove and request copies are bookkeeping.
        let Some(attachment) = v.get("attachment") else { return };
        if str_of(attachment, "type") != Some("queued_command")
            || str_of(attachment, "commandMode") != Some("prompt")
            || attachment["humanTurn"].as_bool() != Some(true)
            || attachment["origin"]["kind"].as_str() != Some("human")
        {
            return;
        }
        (attachment, "user", "prompt")
    } else {
        if v.get("message").is_some() {
            if !matches!(kind, None | Some("user" | "assistant" | "message")) {
                return;
            }
        } else if v.get("payload").is_none() && v.get("role").is_none() {
            return;
        }
        let m = v.get("message").or_else(|| v.get("payload")).unwrap_or(&v);
        let role = str_of(m, "role").or(kind).unwrap_or_default();
        // Instructions the CLI gives its model (Codex: tools, skills, hooks), not the conversation.
        if matches!(role, "developer" | "system") {
            return;
        }
        (m, role, "content")
    };
    match m.get("type").and_then(Value::as_str) {
        Some("function_call" | "custom_tool_call" | "local_shell_call") => {
            let name = str_of(m, "name").unwrap_or("shell").to_string();
            let input = m.get("arguments").or_else(|| m.get("input")).or_else(|| m.get("action")).map(text_of).unwrap_or_default();
            t.call_id(str_of(m, "call_id"));
            t.tool(name, input);
            return;
        }
        Some("function_call_output" | "custom_tool_call_output") => {
            t.call_id(str_of(m, "call_id"));
            t.turns.push(Turn::Result(m.get("output").map(text_of).unwrap_or_default()));
            return;
        }
        Some("reasoning") => return,
        _ => {}
    }
    if matches!(role, "toolResult" | "tool") {
        if let Some(id) = str_of(m, "toolCallId").or_else(|| str_of(m, "tool_call_id")) {
            t.call_id(Some(id));
            t.turns.push(Turn::Result(text_of(&m[content_field])));
            return;
        }
    }
    let start = t.turns.len();
    let mut pics = Vec::new();
    if kind == Some("response_item") && role == "user" {
        if let Some(items) = m[content_field].as_array() {
            if codex_picture_message(t, items) {
                return;
            }
        }
    }
    match m.get(content_field) {
        Some(Value::String(s)) => t.said(role, s),
        Some(Value::Array(items)) => {
            for item in items {
                match item.get("type").and_then(Value::as_str).unwrap_or_default() {
                    "text" | "input_text" | "output_text" => {
                        if let Some(s) = str_of(item, "text") {
                            t.said(role, s);
                        }
                    }
                    "tool_use" | "toolCall" => {
                        let name = str_of(item, "name").unwrap_or("tool").to_string();
                        let input = item.get("input").or_else(|| item.get("arguments")).map(text_of).unwrap_or_default();
                        t.call_id(str_of(item, "id"));
                        t.tool(name, input);
                    }
                    "tool_result" => {
                        t.call_id(str_of(item, "tool_use_id"));
                        t.turns.push(Turn::Result(item.get("content").map(text_of).unwrap_or_default()));
                    }
                    "image" | "input_image" if role == "user" => match picture(item) {
                        Some(url) => pics.push(url),
                        None => t.said(role, "[gambar]"),
                    },
                    "image" | "input_image" => t.said(role, "[gambar]"),
                    _ => {}
                }
            }
        }
        _ => {}
    }
    if pics.is_empty() {
        return;
    }
    // The pictures go with the message they were pasted into, in place of Claude's "[Image #1]".
    let owner = (start..t.turns.len()).rev().find(|&i| matches!(t.turns[i], Turn::Owner(_)));
    let at = owner.unwrap_or_else(|| {
        t.turns.push(Turn::Owner(String::new()));
        t.turns.len() - 1
    });
    if let Turn::Owner(text) = &mut t.turns[at] {
        *text = strip_image_marks(text);
    }
    t.pics.extend(pics.into_iter().map(|url| (at, url)));
}

fn codex_picture_message(t: &mut Transcript, items: &[Value]) -> bool {
    let is_image = |item: &Value| item["type"] == "input_image";
    if !items.iter().any(is_image) {
        return false;
    }
    let mut text = Vec::new();
    let mut pics = Vec::new();
    for (index, item) in items.iter().enumerate() {
        if is_image(item) {
            match picture(item) {
                Some(url) => pics.push(url),
                None => text.push("[gambar]"),
            }
        } else if let Some(s) = str_of(item, "text").map(str::trim).filter(|s| !s.is_empty() && !is_injected(s)) {
            let opens = s.starts_with("<image ") && s.ends_with('>') && items.get(index + 1).is_some_and(is_image);
            let closes = s == "</image>" && index > 0 && is_image(&items[index - 1]);
            if !opens && !closes {
                text.push(s);
            }
        }
    }
    let at = t.turns.len();
    t.turns.push(Turn::Owner(strip_image_marks(&text.join("\n"))));
    t.pics.extend(pics.into_iter().map(|url| (at, url)));
    true
}

fn codex_file_changes(t: &mut Transcript, item: &Value) {
    // Older Codex logs can include both the patch call and its file-change event.
    if matches!(t.turns.last(), Some(Turn::Tool { name, .. }) if name == "apply_patch") {
        return;
    }
    let Some(changes) = item["changes"].as_object() else { return };
    for (path, change) in changes {
        let content_lines = || change["content"].as_str().map_or(0, |content| content.lines().count());
        let (add, del) = match str_of(change, "type") {
            Some("add") => (content_lines(), 0),
            Some("delete") => (0, content_lines()),
            Some("update") => {
                let mut add = 0;
                let mut del = 0;
                let mut in_hunk = false;
                for line in change["unified_diff"].as_str().unwrap_or_default().lines() {
                    if line.starts_with("@@") { in_hunk = true; }
                    if line.starts_with('+') && (in_hunk || !line.starts_with("+++ ")) { add += 1; }
                    if line.starts_with('-') && (in_hunk || !line.starts_with("--- ")) { del += 1; }
                }
                (add, del)
            }
            _ => continue,
        };
        let path = str_of(change, "move_path").unwrap_or(path).to_string();
        if !t.files.contains(&path) {
            t.files.push(path.clone());
        }
        t.turns.push(Turn::FileChange { path, add, del });
    }
}

/// A pasted picture as a data URL: Claude `{source:{type:"base64",media_type,data}}`, Codex `{image_url:"data:…"}`.
fn picture(item: &Value) -> Option<String> {
    if let Some(url) = str_of(item, "image_url").filter(|u| u.starts_with("data:image/")) {
        return Some(url.to_string());
    }
    let source = item.get("source")?;
    if str_of(source, "type") != Some("base64") {
        return None;
    }
    let mime = str_of(source, "media_type").filter(|m| m.starts_with("image/"))?;
    Some(format!("data:{mime};base64,{}", str_of(source, "data")?))
}

/// "[Image #1] cek ini" → "cek ini".
fn strip_image_marks(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut rest = text;
    while let Some(i) = rest.find("[Image #") {
        out.push_str(&rest[..i]);
        let tail = &rest[i + "[Image #".len()..];
        let digits = tail.len() - tail.trim_start_matches(|c: char| c.is_ascii_digit()).len();
        if digits > 0 && tail[digits..].starts_with(']') {
            rest = &tail[digits + 1..];
        } else {
            out.push_str("[Image #");
            rest = tail;
        }
    }
    out.push_str(rest);
    out.trim().to_string()
}

pub fn from_screen(raw: &[u8]) -> Transcript {
    let text = strip_ansi(&String::from_utf8_lossy(raw));
    Transcript { turns: vec![Turn::Screen(text)], source: "isi layar terminal".into(), ..Default::default() }
}

impl Transcript {
    fn call_id(&mut self, id: Option<&str>) {
        if let Some(value) = id.filter(|s| !s.is_empty()) {
            self.calls.insert(self.turns.len(), value.to_owned());
        }
    }

    fn said(&mut self, role: &str, text: &str) {
        let text = text.trim();
        if text.is_empty() || is_injected(text) {
            return;
        }
        self.turns.push(match role {
            "user" => Turn::Owner(unwrap_pasted(text)),
            "toolResult" | "tool" => Turn::Result(text.to_string()),
            _ => Turn::Agent(text.to_string()),
        });
    }

    fn tool(&mut self, name: String, input: String) {
        let parsed: Option<Value> = serde_json::from_str(&input).ok();
        let args = parsed.as_ref();
        // The plan: Claude's TodoWrite, Codex's update_plan. The last one wins.
        if let Some(list) = args.and_then(|a| a.get("todos").or_else(|| a.get("plan"))).and_then(Value::as_array) {
            self.todos = list
                .iter()
                .filter_map(|i| {
                    let text = str_of(i, "content").or_else(|| str_of(i, "step"))?;
                    Some((str_of(i, "status") == Some("completed"), text.to_string()))
                })
                .collect();
        }
        let mut edited: Vec<String> = Vec::new();
        if ["Edit", "Write", "MultiEdit", "NotebookEdit", "edit", "write", "create"].contains(&name.as_str()) {
            if let Some(path) = args.and_then(|a| str_of(a, "file_path").or_else(|| str_of(a, "path")).or_else(|| str_of(a, "notebook_path"))) {
                edited.push(path.to_string());
            }
        }
        // Codex apply_patch: "*** Update File: x" / "*** Add File: x".
        for line in input.lines() {
            for marker in ["*** Update File: ", "*** Add File: ", "*** Delete File: "] {
                if let Some(path) = line.trim_start_matches('"').strip_prefix(marker) {
                    edited.push(path.trim_end_matches(['"', '\\', 'n']).to_string());
                }
            }
        }
        for f in edited {
            if !self.files.contains(&f) {
                self.files.push(f);
            }
        }
        self.turns.push(Turn::Tool { name, input });
    }

    pub fn first_ask(&self) -> Option<&str> {
        self.turns.iter().find_map(|t| match t {
            Turn::Owner(s) => Some(s.as_str()),
            _ => None,
        })
    }

    /// The last `n` things the owner and the agent said (no tools).
    pub fn last_words(&self, n: usize) -> Vec<(&'static str, &str)> {
        let mut words: Vec<_> = self.turns.iter().rev().filter_map(|t| match t {
            Turn::Owner(s) => Some(("owner", s.as_str())),
            Turn::Agent(s) => Some(("agen", s.as_str())),
            _ => None,
        }).take(n).collect();
        words.reverse();
        words
    }
}

/// Text the CLI adds itself, not something the owner said.
fn is_injected(text: &str) -> bool {
    ["<environment_context", "<user_instructions", "<system-reminder", "# AGENTS.md instructions", "<local-command-caveat", "<ide_opened_file", "<ide_selection", "<ide_diagnostics",
        "<task-notification", "<subagent_notification"]
        .iter()
        .any(|p| text.starts_with(p))
}

/// Claude Code wraps a pasted prompt in `<pasted_content id="43ac">` … with the
/// same id on the closing tag. A message sent from the phone is a paste, and the
/// phone looks for its own words to confirm it arrived: only the words are kept.
fn unwrap_pasted(text: &str) -> String {
    const OPEN: &str = "<pasted_content id=\"";
    let mut out = String::with_capacity(text.len());
    let mut rest = text;
    while let Some(i) = rest.find(OPEN) {
        let tail = &rest[i + OPEN.len()..];
        let block = tail.split_once("\">").and_then(|(id, body)| {
            let known = !id.is_empty() && id.len() <= 32 && id.bytes().all(|b| b.is_ascii_alphanumeric());
            known.then(|| body.split_once(&format!("</pasted_content id=\"{id}\">"))).flatten()
        });
        out.push_str(&rest[..i]);
        if let Some((inner, after)) = block {
            out.push_str(inner.trim_matches(['\r', '\n']));
            rest = after;
        } else {
            out.push_str(OPEN);
            rest = tail;
        }
    }
    out.push_str(rest);
    out.trim().to_string()
}

/// The newest `max` chat items. When the cut falls inside a long turn, the
/// message that started it stays on top: else the owner's words disappear
/// behind the agent's steps.
pub fn recent(mut items: Vec<Value>, max: usize) -> Vec<Value> {
    let mut kept = items.split_off(items.len().saturating_sub(max));
    if kept.first().is_some_and(|i| i["k"] != "user") {
        if let Some(ask) = items.into_iter().rev().find(|i| i["k"] == "user") {
            kept.insert(0, ask);
        }
    }
    kept
}

fn str_of<'a>(v: &'a Value, key: &str) -> Option<&'a str> {
    v.get(key).and_then(Value::as_str)
}

/// A JSON value as readable text: strings as they are, text arrays joined.
fn text_of(v: &Value) -> String {
    // A picture in a tool result (an MCP screenshot): not its base64.
    if v.get("type").and_then(Value::as_str) == Some("image") {
        return "[gambar]".into();
    }
    match v {
        Value::String(s) => s.clone(),
        Value::Array(items) => items
            .iter()
            .map(|i| str_of(i, "text").map(str::to_string).unwrap_or_else(|| text_of(i)))
            .collect::<Vec<_>>()
            .join("\n"),
        Value::Null => String::new(),
        other => other.to_string(),
    }
}

/// The text of a terminal recording: escape sequences out, and a line that
/// was redrawn with \r keeps only its last version.
pub fn strip_ansi(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut chars = text.chars().peekable();
    while let Some(c) = chars.next() {
        match c {
            '\x1b' => match chars.next() {
                Some('[') => {
                    for d in chars.by_ref() {
                        if ('@'..='~').contains(&d) {
                            break;
                        }
                    }
                }
                Some(']') => {
                    while let Some(d) = chars.next() {
                        if d == '\x07' || (d == '\x1b' && chars.peek() == Some(&'\\')) {
                            if d == '\x1b' {
                                chars.next();
                            }
                            break;
                        }
                    }
                }
                _ => {}
            },
            '\x07' | '\x08' => {}
            _ => out.push(c),
        }
    }
    out.split('\n')
        .map(|line| line.rsplit('\r').find(|part| !part.trim().is_empty()).unwrap_or("").trim_end())
        .collect::<Vec<_>>()
        .join("\n")
}

#[cfg(test)]
#[path = "transcript_tests.rs"]
mod tests;
