// Adapted from Coucou (github.com/Louis-CFM/coucou, windows/src-tauri/src/hooks.rs,
// agents.rs and config_file.rs, commit 98a767c), Copyright (c) 2026 Louis Raillé,
// MIT License — see ../../../jarwo-terminal-hook/LICENSE-COUCOU. Changes for Jarwo Buddy:
// Claude Code and Codex only, Buddy's diff preview (file_proposals) so the
// owner reviews it in the same surface as any other file change.

//! Installs jarwo-terminal-hook into the owner's own agents: Claude Code
//! (`~/.claude/settings.json`) and Codex (`~/.codex/hooks.json`).
//!
//! These files belong to the owner, so the rules are strict:
//!   * read strictly — a file that cannot be read or parsed is an error,
//!     never "empty", and a value of an unexpected type is refused, not replaced;
//!   * only Jarwo's own entries are added or removed; every other hook stays;
//!   * the change is computed from the exact bytes the owner was shown
//!     (fingerprint) and refused if the file changed since;
//!   * a dated backup of those bytes is taken first and must succeed;
//!   * the new file is written beside the old one and renamed over it.

use std::path::{Path, PathBuf};

use serde::Serialize;
use serde_json::{json, Map, Value};

/// Marks a command Jarwo wrote: the relay's file name.
const MARKER: &str = "jarwo-terminal-hook";

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Agent {
    Claude,
    Codex,
}

impl Agent {
    pub fn from_id(id: &str) -> Option<Self> {
        match id {
            "claude" => Some(Agent::Claude),
            "codex" => Some(Agent::Codex),
            _ => None,
        }
    }

    pub fn id(self) -> &'static str {
        match self {
            Agent::Claude => "claude",
            Agent::Codex => "codex",
        }
    }

    pub fn name(self) -> &'static str {
        match self {
            Agent::Claude => "Claude Code",
            Agent::Codex => "Codex",
        }
    }

    /// The `--agent` the relay is given; Claude Code has none.
    fn tag(self) -> &'static str {
        match self {
            Agent::Claude => "",
            Agent::Codex => "codex",
        }
    }

    pub fn file(self, home: &Path) -> PathBuf {
        match self {
            Agent::Claude => home.join(".claude").join("settings.json"),
            Agent::Codex => home.join(".codex").join("hooks.json"),
        }
    }

    /// The events written, with their hook timeout in seconds. A permission
    /// request waits for a human: the relay's 110 s plus a margin.
    fn events(self) -> &'static [(&'static str, u64)] {
        match self {
            Agent::Claude => &[
                ("SessionStart", 10), ("SessionEnd", 10), ("UserPromptSubmit", 10), ("PreToolUse", 10),
                ("PostToolUse", 10), ("PostToolUseFailure", 10), ("PermissionRequest", 120), ("Notification", 10),
                ("Stop", 10), ("StopFailure", 10), ("SubagentStart", 10), ("SubagentStop", 10),
            ],
            Agent::Codex => &[
                ("SessionStart", 10), ("UserPromptSubmit", 10), ("PreToolUse", 10), ("PermissionRequest", 120),
                ("PostToolUse", 10), ("Stop", 10), ("SubagentStart", 10), ("SubagentStop", 10),
                ("Interrupt", 3), ("SessionEnd", 3),
            ],
        }
    }

    /// The relay as one command line. Claude Code runs hooks through Git Bash
    /// on Windows (forward slashes, quoted); Codex through `cmd /C` (a plain
    /// path unquoted, otherwise quoted — a Windows path cannot hold `"`).
    pub fn command(self, exe: &str) -> String {
        match self {
            Agent::Claude => format!("\"{}\"", exe.replace('\\', "/")),
            Agent::Codex if is_plain(exe) => format!("{exe} --agent codex"),
            Agent::Codex => format!("\"{exe}\" --agent codex"),
        }
    }
}

fn is_plain(path: &str) -> bool {
    path.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '\\' | ':' | '.' | '_' | '-'))
}

fn unexpected(what: &str) -> String {
    format!("{what} bertipe tak terduga — Jarwo tidak menyentuh file ini.")
}

/// A command line Jarwo wrote for `agent`: the marker and the agent's own
/// `--agent` (none at all for Claude Code).
fn is_ours(command: Option<&Value>, agent: Agent) -> bool {
    command.and_then(Value::as_str).is_some_and(|c| {
        c.contains(MARKER) && if agent.tag().is_empty() { !c.contains("--agent") } else { c.contains(&format!("--agent {}", agent.tag())) }
    })
}

fn group_has_ours(group: &Value, agent: Agent) -> bool {
    is_ours(group.get("command"), agent)
        || group.get("hooks").and_then(Value::as_array).is_some_and(|inner| inner.iter().any(|h| is_ours(h.get("command"), agent)))
}

/// Groups (`{"matcher"?, "hooks": [{"command"}]}` or a flat `{"command"}`)
/// without Jarwo's entries. A group left empty goes; the rest stays as it was.
fn without_ours(groups: &[Value], agent: Agent) -> Vec<Value> {
    groups
        .iter()
        .filter_map(|group| {
            if is_ours(group.get("command"), agent) {
                return None;
            }
            let Some(inner) = group.get("hooks").and_then(Value::as_array) else { return Some(group.clone()) };
            let kept: Vec<Value> = inner.iter().filter(|h| !is_ours(h.get("command"), agent)).cloned().collect();
            if kept.len() == inner.len() {
                return Some(group.clone());
            }
            if kept.is_empty() {
                return None;
            }
            let mut group = group.clone();
            group["hooks"] = Value::Array(kept);
            Some(group)
        })
        .collect()
}

fn hooks_of(root: &Map<String, Value>) -> Result<Map<String, Value>, String> {
    match root.get("hooks") {
        None => Ok(Map::new()),
        Some(Value::Object(m)) => Ok(m.clone()),
        Some(_) => Err(unexpected("\"hooks\"")),
    }
}

/// The config with Jarwo's hooks added (earlier ones of Jarwo replaced).
pub fn installed(root: &Value, agent: Agent, exe: &str) -> Result<Value, String> {
    let mut root = root.as_object().cloned().unwrap_or_default();
    let mut hooks = hooks_of(&root)?;
    let command = agent.command(exe);
    for (event, timeout) in agent.events() {
        let list = match hooks.get(*event) {
            None => Vec::new(),
            Some(Value::Array(list)) => list.clone(),
            Some(_) => return Err(unexpected(&format!("\"hooks\".\"{event}\""))),
        };
        let mut list = without_ours(&list, agent);
        let mut hook = json!({ "type": "command", "command": if agent == Agent::Claude { format!("{command} {event}") } else { command.clone() }, "timeout": timeout });
        if agent == Agent::Codex && *event == "PermissionRequest" {
            hook["statusMessage"] = json!("Menunggu jawabanmu di notch Jarwo");
        }
        list.push(json!({ "hooks": [hook] }));
        hooks.insert((*event).to_string(), Value::Array(list));
    }
    root.insert("hooks".into(), Value::Object(hooks));
    Ok(Value::Object(root))
}

/// The config without any Jarwo entry; an event left empty goes, and so does
/// `hooks` when nothing is left in it.
pub fn removed(root: &Value, agent: Agent) -> Result<Value, String> {
    let mut root = root.as_object().cloned().unwrap_or_default();
    if !root.contains_key("hooks") {
        return Ok(Value::Object(root));
    }
    let mut out = Map::new();
    for (event, value) in hooks_of(&root)? {
        match value.as_array() {
            Some(list) => {
                let kept = without_ours(list, agent);
                if !kept.is_empty() {
                    out.insert(event, Value::Array(kept));
                }
            }
            None => {
                out.insert(event, value);
            }
        }
    }
    if out.is_empty() {
        root.remove("hooks");
    } else {
        root.insert("hooks".into(), Value::Object(out));
    }
    Ok(Value::Object(root))
}

pub fn has_ours(root: &Value, agent: Agent) -> bool {
    root.get("hooks").and_then(Value::as_object).is_some_and(|hooks| {
        hooks.values().filter_map(Value::as_array).flatten().any(|g| group_has_ours(g, agent))
    })
}

// ── Reading and writing ──────────────────────────────────────────────────────

/// The bytes of `path`, `None` when there is no such file. Anything else is
/// an error: not knowing what is in a file is not the same as it being empty.
fn read(path: &Path) -> Result<Option<Vec<u8>>, String> {
    match std::fs::read(path) {
        Ok(bytes) => Ok(Some(bytes)),
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(err) => Err(format!("Tidak bisa membaca {}: {err}", path.display())),
    }
}

/// A JSON config as an object: missing/empty is `{}`, a BOM is stripped,
/// anything that is not a JSON object is refused.
pub fn parse(bytes: Option<&[u8]>, label: &str) -> Result<Value, String> {
    let Some(bytes) = bytes else { return Ok(json!({})) };
    let text = bytes.strip_prefix(&[0xEF, 0xBB, 0xBF]).unwrap_or(bytes);
    if text.iter().all(u8::is_ascii_whitespace) {
        return Ok(json!({}));
    }
    match serde_json::from_slice::<Value>(text) {
        Ok(v) if v.is_object() => Ok(v),
        Ok(_) => Err(format!("{label} bukan objek JSON — Jarwo tidak menyentuhnya.")),
        Err(err) => Err(format!("{label} bukan JSON yang valid ({err}). Perbaiki dulu — Jarwo tidak akan menimpanya.")),
    }
}

fn fingerprint(bytes: Option<&[u8]>) -> String {
    bytes.map(crate::helpers::diff::fnv).unwrap_or_else(|| "none".into())
}

fn pretty(v: &Value) -> String {
    let mut text = serde_json::to_string_pretty(v).unwrap_or_default();
    text.push('\n');
    text
}

/// What the owner reviews before anything is written.
#[derive(Debug, Serialize)]
pub struct Plan {
    pub agent: &'static str,
    /// Rendered by the panel's change review, like any other file change.
    pub preview: crate::helpers::diff::Preview,
    /// Where the current file will be copied first ("" when there is none).
    pub backup: String,
    /// The exact bytes the diff was computed from; handed back to `apply`.
    pub fingerprint: String,
    pub install: bool,
}

fn change(agent: Agent, current: Option<&[u8]>, exe: &str, install: bool) -> Result<(String, String), String> {
    let label = agent.file(Path::new("~")).display().to_string().replace('\\', "/");
    let value = parse(current, &label)?;
    let next = if install { installed(&value, agent, exe)? } else { removed(&value, agent)? };
    // A missing file shows as all additions.
    let before = if current.is_some() { pretty(&value) } else { String::new() };
    Ok((before, pretty(&next)))
}

pub fn preview(agent: Agent, home: &Path, exe: &str, install: bool, now: u64) -> Result<Plan, String> {
    let path = agent.file(home);
    let current = read(&path)?;
    let (before, after) = change(agent, current.as_deref(), exe, install)?;
    let shown = agent.file(Path::new("~")).display().to_string().replace('\\', "/");
    let mut preview = crate::helpers::diff::preview(&shown, current.is_some().then_some(before.as_str()), &after);
    // One decision for the whole file: no per-hunk picks on a config.
    preview.partial = false;
    preview.hunks.clear();
    Ok(Plan {
        agent: agent.id(),
        preview,
        backup: current.as_ref().map(|_| backup_name(&path, &stamp(now), 0).display().to_string()).unwrap_or_default(),
        fingerprint: fingerprint(current.as_deref()),
        install,
    })
}

/// Writes what the owner reviewed. Returns the backup taken ("" for none).
pub fn apply(agent: Agent, home: &Path, exe: &str, install: bool, expected: &str, now: u64) -> Result<String, String> {
    let path = agent.file(home);
    let current = read(&path)?;
    if fingerprint(current.as_deref()) != expected {
        return Err(format!("{} berubah sejak pratinjau. Tidak ada yang ditulis — tinjau diff yang baru.", path.display()));
    }
    let (_, after) = change(agent, current.as_deref(), exe, install)?;
    let backup = match &current {
        Some(bytes) => back_up(&path, bytes, &stamp(now)).map_err(|e| format!("Backup {} gagal, tidak ada yang ditulis: {e}", path.display()))?.display().to_string(),
        None => String::new(),
    };
    let target = resolve_link(&path);
    if let Some(dir) = target.parent() {
        std::fs::create_dir_all(dir).map_err(|e| format!("Tidak bisa membuat {}: {e}", dir.display()))?;
    }
    crate::infra::platform::atomic_write(&target, after.as_bytes(), "hook")?;
    Ok(backup)
}

/// A dotfiles setup often makes a config a symlink: write to its target.
fn resolve_link(path: &Path) -> PathBuf {
    let link = std::fs::symlink_metadata(path).map(|m| m.file_type().is_symlink()).unwrap_or(false);
    if link { std::fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf()) } else { path.to_path_buf() }
}

/// `settings.json.bak-20261020-161203`, then `-1`, `-2`… while that is taken.
fn backup_name(path: &Path, stamp: &str, n: u32) -> PathBuf {
    let name = path.file_name().unwrap_or_default().to_string_lossy();
    if n == 0 { path.with_file_name(format!("{name}.bak-{stamp}")) } else { path.with_file_name(format!("{name}.bak-{stamp}-{n}")) }
}

/// Copies the very bytes the change was computed from. An existing backup is
/// never overwritten; one not written whole is removed.
fn back_up(path: &Path, bytes: &[u8], stamp: &str) -> std::io::Result<PathBuf> {
    use std::io::Write;
    for n in 0..100 {
        let copy = backup_name(path, stamp, n);
        match std::fs::OpenOptions::new().write(true).create_new(true).open(&copy) {
            Ok(mut file) => {
                if let Err(err) = file.write_all(bytes).and_then(|()| file.sync_all()) {
                    drop(file);
                    let _ = std::fs::remove_file(&copy);
                    return Err(err);
                }
                return Ok(copy);
            }
            Err(err) if err.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(err) => return Err(err),
        }
    }
    Err(std::io::Error::new(std::io::ErrorKind::AlreadyExists, "terlalu banyak backup dalam satu detik"))
}

/// `YYYYMMDD-HHMMSS` (UTC) for Unix seconds `now`.
fn stamp(now: u64) -> String {
    let (days, secs) = ((now / 86_400) as i64, now % 86_400);
    // Civil date from days since 1970-01-01 (Howard Hinnant's algorithm).
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = doy - (153 * mp + 2) / 5 + 1;
    let month = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = yoe + era * 400 + i64::from(month <= 2);
    format!("{year:04}{month:02}{day:02}-{:02}{:02}{:02}", secs / 3600, secs / 60 % 60, secs % 60)
}

/// Whether Jarwo's hooks are in the agent's config now, for the settings row.
pub fn status(agent: Agent, home: &Path) -> Result<bool, String> {
    let path = agent.file(home);
    let bytes = read(&path)?;
    Ok(has_ours(&parse(bytes.as_deref(), &path.display().to_string())?, agent))
}

#[cfg(test)]
#[path = "install_tests.rs"]
mod tests;
