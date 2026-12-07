//! OpenCode keeps no JSONL: its conversations live in
//! `~/.local/share/opencode/opencode.db` (`session`, `message`, `part`).
//! This reads one session from there, read-only, as the same items the
//! phone gets for Claude Code, Codex and Pi.
//!
//! The session is the one OpenCode opened in the terminal's folder once the
//! terminal started (or the CLI's own id, when known); the match is kept, so
//! a later session in the same folder does not take its place.

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Mutex;

use rusqlite::{Connection, OpenFlags, OptionalExtension};
use serde_json::{json, Value};

use super::sessions::SessionInfo;

const MAX_ITEMS: usize = 240;
const TEXT_CAP: usize = 24 * 1024;
const INPUT_CAP: usize = 2 * 1024;
const RESULT_CAP: usize = 4 * 1024;

/// Buddy session id → OpenCode session id.
static MATCHED: Mutex<Option<HashMap<String, String>>> = Mutex::new(None);

fn db() -> Option<PathBuf> {
    let home = std::env::var_os("USERPROFILE").or_else(|| std::env::var_os("HOME")).map(PathBuf::from)?;
    let path = home.join(".local").join("share").join("opencode").join("opencode.db");
    path.is_file().then_some(path)
}

fn open() -> Option<Connection> {
    let conn = Connection::open_with_flags(db()?, OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NO_MUTEX).ok()?;
    let _ = conn.busy_timeout(std::time::Duration::from_secs(2));
    Some(conn)
}

fn same_folder(a: &str, b: &str) -> bool {
    // A session's folder may be canonical (\\?\D:\Dev), OpenCode's never is.
    crate::domains::design::review::norm(a) == crate::domains::design::review::norm(b)
}

fn session_for(conn: &Connection, info: &SessionInfo) -> Option<String> {
    if let Some(known) = MATCHED.lock().ok()?.as_ref().and_then(|m| m.get(&info.id).cloned()) {
        return Some(known);
    }
    let own = info.cli_session.clone().filter(|s| s.starts_with("ses_"));
    let found = own.or_else(|| {
        let mut stmt = conn
            .prepare("SELECT id, directory, time_created FROM session WHERE parent_id IS NULL AND time_updated >= ?1 ORDER BY time_created")
            .ok()?;
        let since = info.started_ms.saturating_sub(60_000) as i64;
        let rows: Vec<(String, String, i64)> = stmt
            .query_map([since], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?, r.get::<_, i64>(2)?)))
            .ok()?
            .flatten()
            .filter(|(_, dir, _)| same_folder(dir, &info.cwd))
            .collect();
        // One opened after the terminal started; else one it resumed.
        rows.iter().find(|(_, _, created)| *created >= since).or(rows.last()).map(|(id, _, _)| id.clone())
    })?;
    MATCHED.lock().ok()?.get_or_insert_with(HashMap::new).insert(info.id.clone(), found.clone());
    Some(found)
}

/// (version, items), or None when no OpenCode session matches.
pub fn transcript(info: &SessionInfo) -> Option<(String, Vec<Value>)> {
    let conn = open()?;
    let session = session_for(&conn, info)?;
    let version: (i64, i64) = conn
        .query_row("SELECT count(*), coalesce(max(time_updated), 0) FROM part WHERE session_id = ?1", [&session], |r| Ok((r.get(0)?, r.get(1)?)))
        .optional()
        .ok()??;
    let mut stmt = conn
        .prepare(
            "SELECT m.data, p.data FROM part p JOIN message m ON m.id = p.message_id \
             WHERE p.session_id = ?1 ORDER BY m.time_created, p.time_created, p.id",
        )
        .ok()?;
    let rows: Vec<(String, String)> = stmt.query_map([&session], |r| Ok((r.get(0)?, r.get(1)?))).ok()?.flatten().collect();
    let parts = rows.iter().filter_map(|(m, p)| {
        let m: Value = serde_json::from_str(m).ok()?;
        let p: Value = serde_json::from_str(p).ok()?;
        Some((m["role"].as_str().unwrap_or_default().to_string(), p))
    });
    Some((format!("oc-{session}-{}-{}", version.0, version.1), items(parts)))
}

/// Parts in order → the phone's items. Text of one message that comes in
/// several parts stays one bubble; reasoning and step markers are left out.
pub fn items(parts: impl Iterator<Item = (String, Value)>) -> Vec<Value> {
    let mut out: Vec<Value> = Vec::new();
    for (role, p) in parts {
        match p["type"].as_str() {
            Some("text") if p["synthetic"] != true && p["ignored"] != true => {
                let text = p["text"].as_str().unwrap_or_default().trim();
                if text.is_empty() {
                    continue;
                }
                let k = if role == "user" { "user" } else { "agent" };
                match out.last_mut() {
                    Some(last) if last["k"] == k && k == "agent" => {
                        let joined = format!("{}\n\n{text}", last["text"].as_str().unwrap_or_default());
                        last["text"] = json!(cap(&joined, TEXT_CAP));
                    }
                    _ => out.push(json!({ "k": k, "text": cap(text, TEXT_CAP) })),
                }
            }
            Some("tool") => {
                let state = &p["state"];
                let result = state["output"].as_str().or(state["error"].as_str()).unwrap_or_default();
                out.push(json!({
                    "k": "tool",
                    "name": p["tool"].as_str().unwrap_or("tool"),
                    "text": cap(&state["input"].to_string(), INPUT_CAP),
                    "result": cap(result, RESULT_CAP),
                }));
            }
            _ => {}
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
    format!("{}…", &text[..end])
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parts_become_turns_and_tool_steps() {
        let parts = vec![
            ("user", json!({"type": "text", "text": "test"})),
            ("user", json!({"type": "text", "text": "<file>…</file>", "synthetic": true})),
            ("assistant", json!({"type": "step-start"})),
            ("assistant", json!({"type": "reasoning", "text": "thinking"})),
            ("assistant", json!({"type": "text", "text": "Saya cek."})),
            ("assistant", json!({"type": "tool", "tool": "read", "state": {"status": "completed", "input": {"filePath": "D:\\a.md"}, "output": "isi"}})),
            ("assistant", json!({"type": "text", "text": "Selesai."})),
            ("assistant", json!({"type": "text", "text": "Ada lagi?"})),
        ];
        let items = items(parts.into_iter().map(|(r, p)| (r.to_string(), p)));
        let kinds: Vec<_> = items.iter().map(|i| i["k"].as_str().unwrap()).collect();
        assert_eq!(kinds, ["user", "agent", "tool", "agent"]);
        assert_eq!(items[2]["name"], "read");
        assert_eq!(items[2]["text"], r#"{"filePath":"D:\\a.md"}"#);
        assert_eq!(items[2]["result"], "isi");
        assert_eq!(items[3]["text"], "Selesai.\n\nAda lagi?");
    }

    #[test]
    fn folders_match_whatever_the_slashes() {
        assert!(same_folder(r"D:\Dev\Rea\", "d:/dev/rea"));
        assert!(!same_folder(r"D:\Dev\Rea2", r"D:\Dev\Rea"));
    }
}
