//! Tokens used per model, for the phone's "Pemakaian token" page: summed
//! from what each CLI already logs on this PC, never from a login or an API.
//!
//! - Claude Code: `~/.claude/projects/**/*.jsonl`, assistant lines with
//!   `message.model` and `message.usage` (one line per content block, so a
//!   message id counts once).
//! - Codex: `~/.codex/sessions/YYYY/MM/DD/*.jsonl`, the model from
//!   `turn_context`, tokens from `token_count` events (`last_token_usage`;
//!   a repeat with the same running total is the same turn).
//! - Pi: `~/.pi/agent/sessions/*/*.jsonl`, assistant messages with `model`,
//!   `provider` and `usage`.
//! - OpenCode: `~/.local/share/opencode/opencode.db`, assistant rows of
//!   `message` with `modelID`, `providerID` and `tokens`.
//!
//! Each file is summed per local day and model once, and again only when it
//! grows or changes.

use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::SystemTime;

use serde_json::{json, Value};

#[derive(Clone, Copy, Default, Debug, PartialEq)]
pub struct Totals {
    pub input: u64,
    pub output: u64,
    pub cache_read: u64,
    pub cache_write: u64,
    pub requests: u64,
    pub cost: f64,
}

impl Totals {
    fn add(&mut self, o: &Totals) {
        self.input += o.input;
        self.output += o.output;
        self.cache_read += o.cache_read;
        self.cache_write += o.cache_write;
        self.requests += o.requests;
        self.cost += o.cost;
    }

    pub fn tokens(&self) -> u64 {
        self.input + self.output + self.cache_read + self.cache_write
    }
}

/// (local day number, CLI, model, provider)
type Key = (i64, &'static str, String, String);
type Sums = HashMap<Key, Totals>;

/// Per file: its length and mtime when read, and what it summed to.
static FILES: Mutex<Option<HashMap<PathBuf, (u64, SystemTime, Sums)>>> = Mutex::new(None);

fn home() -> Option<PathBuf> {
    std::env::var_os("USERPROFILE").or_else(|| std::env::var_os("HOME")).map(PathBuf::from)
}

/// [days] 0 = everything logged.
pub fn reply(request_id: &str, days: u32) -> Value {
    let now = crate::helpers::time::now_ms();
    let offset = crate::domains::usage::live::local_offset_minutes();
    let today = day_of(now, offset);
    let first = if days == 0 { i64::MIN } else { today - days as i64 + 1 };
    let since = if days == 0 {
        SystemTime::UNIX_EPOCH
    } else {
        SystemTime::UNIX_EPOCH + std::time::Duration::from_millis(now.saturating_sub((days as u64 + 1) * 86_400_000))
    };
    let mut all = Sums::new();
    for (cli, root, depth) in roots() {
        let mut files = Vec::new();
        jsonl_files(&root, since, &mut files, depth);
        for file in files {
            for (k, t) in file_sums(cli, &file, offset) {
                if k.0 >= first {
                    all.entry(k).or_default().add(&t);
                }
            }
        }
    }
    let opencode_since = if days == 0 { 0 } else { (first * 1440 - offset) * 60_000 };
    for (k, t) in opencode(opencode_since.max(0) as u64, offset) {
        if k.0 >= first {
            all.entry(k).or_default().add(&t);
        }
    }
    summary(request_id, days, today, &all)
}

fn roots() -> Vec<(&'static str, PathBuf, u8)> {
    let Some(home) = home() else { return Vec::new() };
    let claude = std::env::var_os("CLAUDE_CONFIG_DIR").map(PathBuf::from).unwrap_or_else(|| home.join(".claude"));
    let codex = std::env::var_os("CODEX_HOME").map(PathBuf::from).unwrap_or_else(|| home.join(".codex"));
    vec![
        ("claude", claude.join("projects"), 3),
        ("codex", codex.join("sessions"), 4),
        ("pi", home.join(".pi").join("agent").join("sessions"), 2),
    ]
}

fn jsonl_files(root: &Path, newer_than: SystemTime, out: &mut Vec<PathBuf>, depth: u8) {
    let Ok(entries) = std::fs::read_dir(root) else { return };
    for entry in entries.flatten() {
        let path = entry.path();
        let Ok(meta) = entry.metadata() else { continue };
        if meta.is_dir() && depth > 0 {
            jsonl_files(&path, newer_than, out, depth - 1);
        } else if path.extension().is_some_and(|e| e == "jsonl") && meta.modified().is_ok_and(|m| m >= newer_than) {
            out.push(path);
        }
    }
}

fn file_sums(cli: &'static str, path: &Path, offset: i64) -> Sums {
    let Ok(meta) = path.metadata() else { return Sums::new() };
    let (len, modified) = (meta.len(), meta.modified().unwrap_or(SystemTime::UNIX_EPOCH));
    let mut cache = FILES.lock().unwrap();
    let cache = cache.get_or_insert_with(HashMap::new);
    if let Some((l, m, sums)) = cache.get(path) {
        if *l == len && *m == modified {
            return sums.clone();
        }
    }
    let text = std::fs::read(path).map(|b| String::from_utf8_lossy(&b).into_owned()).unwrap_or_default();
    let sums = parse(cli, &text, offset);
    cache.insert(path.to_path_buf(), (len, modified, sums.clone()));
    sums
}

/// One session's log, whole.
pub fn of_log(cli: &'static str, path: &Path) -> Totals {
    // Only summed over its days: not kept, since the cache holds the days of the owner's clock.
    let text = std::fs::read(path).map(|b| String::from_utf8_lossy(&b).into_owned()).unwrap_or_default();
    let mut total = Totals::default();
    parse(cli, &text, 0).values().for_each(|t| total.add(t));
    total
}

/// One OpenCode session and the subagent sessions it started.
pub fn opencode_session(id: &str) -> Option<Totals> {
    let db = home()?.join(".local").join("share").join("opencode").join("opencode.db");
    let flags = rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY | rusqlite::OpenFlags::SQLITE_OPEN_NO_MUTEX;
    let conn = rusqlite::Connection::open_with_flags(db, flags).ok()?;
    let _ = conn.busy_timeout(std::time::Duration::from_secs(2));
    let mut stmt = conn.prepare("SELECT data FROM message WHERE session_id = ?1 OR session_id IN (SELECT id FROM session WHERE parent_id = ?1)").ok()?;
    let rows = stmt.query_map([id], |r| r.get::<_, String>(0)).ok()?;
    let mut total = Totals::default();
    for data in rows.flatten() {
        let Some((_, _, t)) = serde_json::from_str(&data).ok().and_then(|v| opencode_row(&v)) else { continue };
        if t.tokens() > 0 {
            total.add(&t);
        }
    }
    Some(total)
}

fn day_of(ms: u64, offset: i64) -> i64 {
    (ms as i64 / 60_000 + offset).div_euclid(1440)
}

fn n(v: &Value) -> u64 {
    v.as_u64().unwrap_or(0)
}

fn time_of(v: &Value) -> Option<u64> {
    v["timestamp"].as_str().and_then(crate::domains::usage::live::iso_to_ms)
}

/// One CLI's log, summed per day and model.
pub fn parse(cli: &'static str, text: &str, offset: i64) -> Sums {
    let mut sums = Sums::new();
    let mut add = |ms: u64, model: &str, provider: &str, t: Totals| {
        if model.is_empty() || t.tokens() == 0 {
            return;
        }
        sums.entry((day_of(ms, offset), cli, model.to_string(), provider.to_string())).or_default().add(&t);
    };
    let mut seen = HashSet::new();
    let (mut codex_model, mut codex_provider, mut codex_total) = (String::new(), "openai".to_string(), 0u64);
    for line in text.lines() {
        let Ok(v) = serde_json::from_str::<Value>(line) else { continue };
        match cli {
            "claude" => {
                let m = &v["message"];
                let model = m["model"].as_str().unwrap_or_default();
                if v["type"] != "assistant" || model.starts_with('<') {
                    continue;
                }
                if let Some(id) = m["id"].as_str() {
                    if !seen.insert(id.to_string()) {
                        continue;
                    }
                }
                let u = &m["usage"];
                let t = Totals {
                    input: n(&u["input_tokens"]),
                    output: n(&u["output_tokens"]),
                    cache_read: n(&u["cache_read_input_tokens"]),
                    cache_write: n(&u["cache_creation_input_tokens"]),
                    requests: 1,
                    cost: 0.0,
                };
                add(time_of(&v).unwrap_or(0), model, "anthropic", t);
            }
            "codex" => {
                let p = &v["payload"];
                match v["type"].as_str() {
                    Some("session_meta") => {
                        if let Some(provider) = p["model_provider"].as_str() {
                            codex_provider = provider.to_string();
                        }
                    }
                    Some("turn_context") => {
                        if let Some(model) = p["model"].as_str() {
                            codex_model = model.to_string();
                        }
                    }
                    Some("event_msg") if p["type"] == "token_count" => {
                        let info = &p["info"];
                        let total = n(&info["total_token_usage"]["total_tokens"]);
                        if info.is_null() || total == codex_total {
                            continue;
                        }
                        codex_total = total;
                        let u = &info["last_token_usage"];
                        // Codex counts cached input inside input.
                        let cached = n(&u["cached_input_tokens"]);
                        let t = Totals {
                            input: n(&u["input_tokens"]).saturating_sub(cached),
                            output: n(&u["output_tokens"]),
                            cache_read: cached,
                            cache_write: n(&u["cache_write_input_tokens"]),
                            requests: 1,
                            cost: 0.0,
                        };
                        let model = codex_model.clone();
                        let provider = codex_provider.clone();
                        add(time_of(&v).unwrap_or(0), &model, &provider, t);
                    }
                    _ => {}
                }
            }
            _ => {
                let m = &v["message"];
                if v["type"] != "message" || m["role"] != "assistant" {
                    continue;
                }
                let u = &m["usage"];
                let t = Totals {
                    input: n(&u["input"]),
                    output: n(&u["output"]),
                    cache_read: n(&u["cacheRead"]),
                    cache_write: n(&u["cacheWrite"]),
                    requests: 1,
                    cost: u["cost"]["total"].as_f64().unwrap_or(0.0),
                };
                let ms = m["timestamp"].as_u64().or_else(|| time_of(&v)).unwrap_or(0);
                add(ms, m["model"].as_str().unwrap_or_default(), m["provider"].as_str().unwrap_or_default(), t);
            }
        }
    }
    sums
}

/// One OpenCode `message.data` row.
pub fn opencode_row(data: &Value) -> Option<(String, String, Totals)> {
    if data["role"] != "assistant" {
        return None;
    }
    let tk = &data["tokens"];
    let t = Totals {
        input: n(&tk["input"]),
        output: n(&tk["output"]) + n(&tk["reasoning"]),
        cache_read: n(&tk["cache"]["read"]),
        cache_write: n(&tk["cache"]["write"]),
        requests: 1,
        cost: data["cost"].as_f64().unwrap_or(0.0),
    };
    Some((data["modelID"].as_str()?.to_string(), data["providerID"].as_str().unwrap_or_default().to_string(), t))
}

fn opencode(since_ms: u64, offset: i64) -> Sums {
    let mut sums = Sums::new();
    let Some(db) = home().map(|h| h.join(".local").join("share").join("opencode").join("opencode.db")) else { return sums };
    if !db.is_file() {
        return sums;
    }
    let flags = rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY | rusqlite::OpenFlags::SQLITE_OPEN_NO_MUTEX;
    let Ok(conn) = rusqlite::Connection::open_with_flags(&db, flags) else { return sums };
    let _ = conn.busy_timeout(std::time::Duration::from_secs(2));
    let Ok(mut stmt) = conn.prepare("SELECT time_created, data FROM message WHERE time_created >= ?1") else { return sums };
    let Ok(rows) = stmt.query_map([since_ms as i64], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?))) else {
        return sums;
    };
    for (ms, data) in rows.flatten() {
        let Ok(v) = serde_json::from_str::<Value>(&data) else { continue };
        let Some((model, provider, t)) = opencode_row(&v) else { continue };
        if t.tokens() == 0 {
            continue;
        }
        sums.entry((day_of(ms.max(0) as u64, offset), "opencode", model, provider)).or_default().add(&t);
    }
    sums
}

fn summary(request_id: &str, days: u32, today: i64, all: &Sums) -> Value {
    // Models: one per (model, CLI); the same model through two CLIs is two.
    let span = if days == 0 { 30 } else { days.min(90) as i64 };
    let first = today - span + 1;
    let mut models: HashMap<(&str, &str, &str), (Totals, Vec<u64>)> = HashMap::new();
    let mut daily = vec![0u64; span as usize];
    let mut total = Totals::default();
    for ((day, cli, model, provider), t) in all {
        let entry = models.entry((model, cli, provider)).or_insert_with(|| (Totals::default(), vec![0; span as usize]));
        entry.0.add(t);
        total.add(t);
        if *day >= first && *day <= today {
            entry.1[(day - first) as usize] += t.tokens();
            daily[(day - first) as usize] += t.tokens();
        }
    }
    let mut list: Vec<_> = models.into_iter().collect();
    list.sort_by(|a, b| b.1 .0.tokens().cmp(&a.1 .0.tokens()));
    let models: Vec<Value> = list
        .into_iter()
        .map(|((model, cli, provider), (t, days))| {
            json!({
                "model": model,
                "cli": cli,
                "provider": provider,
                "tokens": t.tokens(),
                "input": t.input,
                "output": t.output,
                "cache_read": t.cache_read,
                "cache_write": t.cache_write,
                "requests": t.requests,
                "cost": t.cost,
                "daily": days,
            })
        })
        .collect();
    json!({
        "type": "tokens",
        "request_id": request_id,
        "days": days,
        "tokens": total.tokens(),
        "requests": total.requests,
        "cost": total.cost,
        // Oldest first, ending today; 30 days for "everything".
        "daily": daily,
        "models": models,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn claude_counts_a_message_once() {
        let line = r#"{"type":"assistant","timestamp":"2026-10-25T11:40:39.993Z","message":{"id":"m1","model":"claude-opus-5-5","usage":{"input_tokens":2,"cache_creation_input_tokens":20,"cache_read_input_tokens":30,"output_tokens":4}}}"#;
        let sums = parse("claude", &format!("{line}\n{line}\n"), 0);
        let t = sums.values().next().unwrap();
        assert_eq!((t.tokens(), t.requests), (56, 1));
    }

    #[test]
    fn codex_uses_the_turn_model_and_skips_repeats() {
        let text = r#"{"type":"session_meta","payload":{"model_provider":"openai"}}
{"type":"turn_context","payload":{"model":"gpt-6.1-sol"}}
{"timestamp":"2026-10-25T09:56:06.065Z","type":"event_msg","payload":{"type":"token_count","info":{"total_token_usage":{"total_tokens":100},"last_token_usage":{"input_tokens":80,"cached_input_tokens":50,"output_tokens":20}}}}
{"timestamp":"2026-10-25T09:56:07.065Z","type":"event_msg","payload":{"type":"token_count","info":{"total_token_usage":{"total_tokens":100},"last_token_usage":{"input_tokens":80,"cached_input_tokens":50,"output_tokens":20}}}}
{"timestamp":"2026-10-25T09:56:08.065Z","type":"event_msg","payload":{"type":"token_count","info":null}}"#;
        let sums = parse("codex", text, 0);
        let (k, t) = sums.iter().next().unwrap();
        assert_eq!(k.2, "gpt-6.1-sol");
        assert_eq!((t.input, t.cache_read, t.output, t.requests), (30, 50, 20, 1));
    }

    #[test]
    fn pi_and_opencode_rows() {
        let pi = r#"{"type":"message","message":{"role":"assistant","provider":"vyce","model":"glm-5.3-flash","timestamp":1792933146136,"usage":{"input":5918,"output":10,"cacheRead":0,"cacheWrite":0,"cost":{"total":0.5}}}}"#;
        let sums = parse("pi", pi, 0);
        let (k, t) = sums.iter().next().unwrap();
        assert_eq!((k.2.as_str(), k.3.as_str(), t.tokens()), ("glm-5.3-flash", "vyce", 5928));
        let row: Value = serde_json::from_str(r#"{"role":"assistant","modelID":"glm-5.2","providerID":"opencode-go","cost":0.07,"tokens":{"input":1,"output":386,"reasoning":4,"cache":{"write":0,"read":271383}}}"#).unwrap();
        let (model, provider, t) = opencode_row(&row).unwrap();
        assert_eq!((model.as_str(), provider.as_str(), t.tokens()), ("glm-5.2", "opencode-go", 271774));
    }
}
