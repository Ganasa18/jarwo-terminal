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
    /// The terminal's text, when no transcript could be read.
    Screen(String),
}

#[derive(Default)]
pub struct Transcript {
    pub turns: Vec<Turn>,
    /// Where it came from: the JSONL path, or "isi layar terminal".
    pub source: String,
    /// The last plan the agent kept (TodoWrite / update_plan): (done, text).
    pub todos: Vec<(bool, String)>,
    /// Files the agent edited, in order, without repeats.
    pub files: Vec<String>,
    /// Per turn, in step with `turns`: (epoch ms of its line or 0, tokens of the model call it came from).
    pub meta: Vec<(u64, u64)>,
}

/// The newest JSONL under `root` that is about `cwd` and was written since
/// the session started (a minute of slack for clocks and buffering).
pub fn find_jsonl(root: &Path, cwd: &str, since_ms: u64) -> Option<PathBuf> {
    let since = SystemTime::UNIX_EPOCH + Duration::from_millis(since_ms.saturating_sub(60_000));
    let mut candidates: Vec<(SystemTime, PathBuf)> = Vec::new();
    walk(root, 0, &mut |path| {
        if path.extension().is_some_and(|e| e == "jsonl") {
            if let Ok(modified) = path.metadata().and_then(|m| m.modified()) {
                if modified >= since {
                    candidates.push((modified, path.to_path_buf()));
                }
            }
        }
    });
    candidates.sort_by(|a, b| b.0.cmp(&a.0));
    let needles = cwd_needles(cwd);
    candidates.into_iter().map(|(_, p)| p).find(|p| head_mentions(p, &needles))
}

fn walk(dir: &Path, depth: usize, found: &mut dyn FnMut(&Path)) {
    if depth > 5 {
        return;
    }
    for entry in std::fs::read_dir(dir).into_iter().flatten().flatten() {
        let path = entry.path();
        match entry.file_type() {
            Ok(t) if t.is_dir() => walk(&path, depth + 1, found),
            Ok(_) => found(&path),
            Err(_) => {}
        }
    }
}

/// `D:\Dev\x` as it appears in JSON (escaped), raw, and with slashes.
fn cwd_needles(cwd: &str) -> Vec<String> {
    let lower = cwd.to_lowercase();
    vec![lower.replace('\\', "\\\\"), lower.clone(), lower.replace('\\', "/")]
}

fn head_mentions(path: &Path, needles: &[String]) -> bool {
    use std::io::Read;
    let mut head = vec![0u8; 64 * 1024];
    let Ok(mut file) = std::fs::File::open(path) else { return false };
    let n = file.read(&mut head).unwrap_or(0);
    let text = String::from_utf8_lossy(&head[..n]).to_lowercase();
    needles.iter().any(|n| text.contains(n.as_str()))
}

pub fn from_jsonl(text: &str, source: &str) -> Transcript {
    let mut t = Transcript { source: source.to_string(), ..Default::default() };
    // Claude logs a message once per content block, with its usage each time.
    let mut counted = std::collections::HashSet::new();
    for line in text.lines() {
        let Ok(v) = serde_json::from_str::<Value>(line) else { continue };
        let at = v.get("timestamp").and_then(Value::as_str).and_then(crate::domains::usage::live::iso_to_ms).unwrap_or(0);
        let tokens = line_tokens(&v, &mut counted);
        read_line(&mut t, &v);
        t.meta.resize(t.turns.len(), (at, 0));
        if let Some(last) = t.meta.last_mut() {
            last.1 += tokens;
        }
    }
    t
}

/// The tokens a line reports: Claude and Pi on the assistant message, Codex in a token_count event.
fn line_tokens(v: &Value, counted: &mut std::collections::HashSet<String>) -> u64 {
    if v["type"] == "event_msg" && v["payload"]["type"] == "token_count" {
        return v["payload"]["info"]["last_token_usage"]["total_tokens"].as_u64().unwrap_or(0);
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
    if v.get("isMeta").and_then(Value::as_bool) == Some(true) {
        return;
    }
    if matches!(v.get("type").and_then(Value::as_str), Some("event_msg" | "summary" | "file-history-snapshot" | "turn_context" | "session_meta")) {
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
        (m, role, "content")
    };
    match m.get("type").and_then(Value::as_str) {
        Some("function_call" | "custom_tool_call" | "local_shell_call") => {
            let name = str_of(m, "name").unwrap_or("shell").to_string();
            let input = m.get("arguments").or_else(|| m.get("input")).or_else(|| m.get("action")).map(text_of).unwrap_or_default();
            t.tool(name, input);
            return;
        }
        Some("function_call_output" | "custom_tool_call_output") => {
            t.turns.push(Turn::Result(m.get("output").map(text_of).unwrap_or_default()));
            return;
        }
        Some("reasoning") => return,
        _ => {}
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
                        t.tool(name, input);
                    }
                    "tool_result" => t.turns.push(Turn::Result(item.get("content").map(text_of).unwrap_or_default())),
                    "image" | "input_image" => t.said(role, "[gambar]"),
                    _ => {}
                }
            }
        }
        _ => {}
    }
}

pub fn from_screen(raw: &[u8]) -> Transcript {
    let text = strip_ansi(&String::from_utf8_lossy(raw));
    Transcript { turns: vec![Turn::Screen(text)], source: "isi layar terminal".into(), ..Default::default() }
}

impl Transcript {
    fn said(&mut self, role: &str, text: &str) {
        let text = text.trim();
        if text.is_empty() || is_injected(text) {
            return;
        }
        self.turns.push(match role {
            "user" => Turn::Owner(text.to_string()),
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
        let words: Vec<(&'static str, &str)> = self
            .turns
            .iter()
            .filter_map(|t| match t {
                Turn::Owner(s) => Some(("owner", s.as_str())),
                Turn::Agent(s) => Some(("agen", s.as_str())),
                _ => None,
            })
            .collect();
        words[words.len().saturating_sub(n)..].to_vec()
    }
}

/// Text the CLI adds itself, not something the owner said.
fn is_injected(text: &str) -> bool {
    ["<environment_context", "<user_instructions", "<system-reminder", "# AGENTS.md instructions", "<local-command-caveat", "<ide_opened_file", "<ide_selection", "<ide_diagnostics"]
        .iter()
        .any(|p| text.starts_with(p))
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
