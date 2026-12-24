//! OpenCode keeps no JSONL: its conversations live in
//! `~/.local/share/opencode/opencode.db` (`session`, `message`, `part`).
//! This reads one session from there, read-only, as the same items the
//! phone gets for Claude Code, Codex and Pi.
//!
//! The session is the one OpenCode opened in the terminal's folder once the
//! terminal started (or the CLI's own id, when known); the match is kept, so
//! a later session in the same folder does not take its place. OpenCode opens
//! it at the first prompt, which may be long after the terminal started.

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

pub(crate) fn resume_id(info: &SessionInfo) -> Option<String> {
    session_for(&open()?, info)
}

fn session_for(conn: &Connection, info: &SessionInfo) -> Option<String> {
    let known = MATCHED.lock().ok()?.as_ref().and_then(|m| m.get(&info.id).cloned());
    let own = info.cli_session.as_ref().filter(|s| !s.is_empty());
    if own.is_some_and(|s| !s.starts_with("ses_")) { return None; }
    if let Some(id) = own.or(known.as_ref()) {
        let dir: String = conn.query_row(
            "SELECT directory FROM session WHERE id = ?1 AND parent_id IS NULL",
            [id], |r| r.get(0),
        ).ok()?;
        return same_folder(&dir, &info.cwd).then(|| id.clone());
    }
    let found = (|| {
        let mut stmt = conn
            .prepare("SELECT id, directory, time_created FROM session WHERE parent_id IS NULL AND time_created BETWEEN ?1 AND ?2 ORDER BY time_created")
            .ok()?;
        let since = info.started_ms.saturating_sub(60_000) as i64;
        let until = info.started_ms.saturating_add(60_000) as i64;
        let mut rows = stmt.query_map([since, until], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?, r.get::<_, i64>(2)?)))
            .ok()?.flatten()
            .filter(|(_, dir, _)| same_folder(dir, &info.cwd));
        let Some((id, _, _)) = rows.next() else { return late_session(conn, info) };
        rows.next().is_none().then_some(id)
    })()?;
    let mut guard = MATCHED.lock().ok()?;
    let cache = guard.get_or_insert_with(HashMap::new);
    if cache.len() >= 256 { cache.clear(); }
    cache.insert(info.id.clone(), found.clone());
    Some(found)
}

/// The first prompt came more than a minute after launch. Only a sure match:
/// one session of the folder since then, and no other OpenCode terminal there
/// that it could belong to.
fn late_session(conn: &Connection, info: &SessionInfo) -> Option<String> {
    let shared = super::sessions::list().iter().any(|s| {
        s.id != info.id && s.last_ms >= info.started_ms && same_folder(&s.cwd, &info.cwd)
            && super::adapters::find(&s.agent).is_some_and(|a| a.id == "opencode")
    });
    if shared { return None; }
    let until = if info.alive { i64::MAX } else { info.last_ms as i64 };
    let mut stmt = conn
        .prepare("SELECT id, directory FROM session WHERE parent_id IS NULL AND time_created > ?1 AND time_created <= ?2")
        .ok()?;
    let mut rows = stmt.query_map([info.started_ms as i64, until], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))
        .ok()?.flatten()
        .filter(|(_, dir)| same_folder(dir, &info.cwd));
    let (id, _) = rows.next()?;
    rows.next().is_none().then_some(id)
}

/// (version, items, whether a turn is open), or None when no OpenCode session matches.
pub fn transcript(info: &SessionInfo, after: &str) -> Option<(String, Vec<Value>, bool)> {
    let mut db = open()?;
    let tx = db.transaction().ok()?;
    read(&tx, info, after)
}

fn read(conn: &Connection, info: &SessionInfo, after: &str) -> Option<(String, Vec<Value>, bool)> {
    let session = session_for(conn, info)?;
    let version: (i64, i64) = conn
        .query_row("SELECT count(*), coalesce(max(time_updated), 0) FROM part WHERE session_id = ?1", [&session], |r| Ok((r.get(0)?, r.get(1)?)))
        .optional()
        .ok()??;
    let version = format!("oc4-{session}-{}-{}", version.0, version.1);
    if version == after { return Some((version, Vec::new(), false)); }
    // Allow for synthetic parts and adjacent text blocks. Fetch the tail
    // in reverse order, then reconstruct chronological UI items.
    let mut stmt = conn.prepare(
        "SELECT m.data, p.data, CAST(p.id AS TEXT) FROM part p JOIN message m ON m.id = p.message_id
         WHERE p.session_id = ?1 AND m.session_id = ?1
         ORDER BY m.time_created DESC, p.time_created DESC, p.id DESC LIMIT ?2",
    ).ok()?;
    let rows = stmt.query_map(rusqlite::params![session, MAX_ITEMS * 4], |r| {
        Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?, r.get::<_, String>(2)?))
    }).ok()?.collect::<Result<Vec<_>, _>>().ok()?;
    let parts = rows.into_iter().rev().filter_map(|(m, p, key)| {
        Some((serde_json::from_str(&m).ok()?, serde_json::from_str(&p).ok()?, key))
    });
    let parts: Vec<(Value, Value, String)> = parts.collect();
    let mut journal = super::transcript::Journal::default();
    for (message, part, key) in &parts {
        journal.record_part(message, part, key);
    }
    let mut items = render(parts.into_iter(), &info.id);
    journal.attach(&info.id, &mut items);
    if items.first().is_some_and(|i| i["k"] != "user") {
        if let Some(ask) = earlier_ask(conn, &session, items[0]["at"].as_u64()) { items.insert(0, ask); }
    }
    Some((version, items, journal.working(info.started_ms)))
}

/// The owner's last message before the parts read: the one the turn on screen answers.
fn earlier_ask(conn: &Connection, session: &str, before: Option<u64>) -> Option<Value> {
    let mut stmt = conn.prepare(
        "SELECT m.data, p.data FROM part p JOIN message m ON m.id = p.message_id
         WHERE p.session_id = ?1 AND m.session_id = ?1 AND m.time_created <= ?2
         AND json_extract(m.data, '$.role') = 'user' AND json_extract(p.data, '$.type') = 'text'
         ORDER BY m.time_created DESC, p.time_created DESC, p.id DESC LIMIT 8",
    ).ok()?;
    let before = before.map_or(i64::MAX, |at| at as i64);
    let rows = stmt.query_map(rusqlite::params![session, before], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))).ok()?;
    let ask = rows.flatten().find_map(|(m, p)| {
        let part = (serde_json::from_str(&m).ok()?, serde_json::from_str(&p).ok()?, String::new());
        render(std::iter::once(part), "").pop()
    });
    ask
}

/// (message, part) in order → the phone's items. Text of one message that comes in
/// several parts stays one bubble; reasoning and step markers are left out.
/// Items carry the message's time (`at`) and, once per message, its tokens (`tok`).
#[cfg(test)]
fn items(parts: impl Iterator<Item = (Value, Value)>) -> Vec<Value> {
    render(parts.map(|(m, p)| (m, p, String::new())), "")
}

pub(super) fn output(info: &SessionInfo, key: &str) -> Option<String> {
    let mut db = open()?;
    let tx = db.transaction().ok()?;
    output_in(&tx, info, key)
}

fn output_in(conn: &Connection, info: &SessionInfo, key: &str) -> Option<String> {
    let session = session_for(conn, info)?;
    let data: String = conn.query_row(
        "SELECT p.data FROM part p JOIN message m ON m.id = p.message_id
         WHERE p.session_id = ?1 AND m.session_id = ?1 AND p.id = ?2
         AND length(CAST(p.data AS BLOB)) <= ?3",
        rusqlite::params![session, key, super::output::MAX_ROW], |r| r.get(0),
    ).ok()?;
    let part: Value = serde_json::from_str(&data).ok()?;
    if part["type"] != "tool" { return None; }
    let state = &part["state"];
    state["output"].as_str().or(state["error"].as_str()).map(str::to_owned)
}

fn render(parts: impl Iterator<Item = (Value, Value, String)>, id: &str) -> Vec<Value> {
    let mut out: Vec<Value> = Vec::new();
    let mut counted = std::collections::HashSet::new();
    for (m, p, key) in parts {
        let role = m["role"].as_str().unwrap_or_default();
        let before = out.len();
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
                    "text": cap(&super::output::path_first(&state["input"].to_string(), INPUT_CAP), INPUT_CAP),
                    "result": super::output::excerpt(result, RESULT_CAP),
                }));
                if result.len() > RESULT_CAP {
                    super::output::attach(out.last_mut().unwrap(), id, &key, 0, result);
                }
            }
            _ => continue,
        }
        let Some(item) = (if out.len() > before { out.get_mut(before) } else { out.last_mut() }) else { continue };
        if let Some(at) = m["time"]["completed"].as_u64().or(m["time"]["created"].as_u64()) {
            item["at"] = json!(at);
        }
        let t = &m["tokens"];
        let tok: u64 = [&t["input"], &t["output"], &t["reasoning"], &t["cache"]["read"], &t["cache"]["write"]].iter().filter_map(|v| v.as_u64()).sum();
        if tok > 0 && counted.insert(m["id"].as_str().unwrap_or_default().to_string()) {
            item["tok"] = json!(item["tok"].as_u64().unwrap_or(0) + tok);
        }
    }
    super::transcript::recent(out, MAX_ITEMS)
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
    fn polling_validates_identity_and_skips_unchanged_content() {
        let db = Connection::open_in_memory().unwrap();
        db.execute_batch(r#"
            CREATE TABLE session(id TEXT, parent_id TEXT, directory TEXT, time_created INTEGER, time_updated INTEGER);
            CREATE TABLE message(id TEXT, session_id TEXT, time_created INTEGER, data TEXT);
            CREATE TABLE part(id INTEGER, session_id TEXT, message_id TEXT, time_created INTEGER, time_updated INTEGER, data TEXT);
            INSERT INTO session VALUES ('ses_a',NULL,'/app',1,1),('ses_b',NULL,'/other',1,1),('ses_c','ses_a','/app',1,1);
            INSERT INTO message VALUES ('m','ses_a',1,'{"role":"user"}'),('bad','ses_b',1,'{"role":"user"}');
            INSERT INTO part VALUES (1,'ses_a','m',1,1,'{"type":"text","text":"first"}'),
                (2,'ses_a','m',2,2,'{"type":"text","text":"second"}'),
                (3,'ses_a','bad',3,3,'{"type":"text","text":"private"}');
        "#).unwrap();
        let mut info: SessionInfo = serde_json::from_value(json!({
            "id":"opencode-fixture","agent":"opencode","cwd":"/app","workspace":"app","branch":"",
            "title":"","state":"done","detail":"","started_ms":1,"last_ms":2,"chain":[],"turns":0,"alive":false
        })).unwrap();
        let (version, rows, _) = read(&db, &info, "").unwrap();
        assert_eq!(rows.len(), 2);
        assert_eq!(rows[1]["text"], "second");
        for id in ["ses_b", "ses_c", "ses_missing"] {
            info.cli_session = Some(id.into());
            assert!(read(&db, &info, "").is_none());
        }
        info.cli_session = None;
        db.execute_batch("DROP TABLE message").unwrap();
        assert!(read(&db, &info, &version).unwrap().1.is_empty());
        db.execute_batch("UPDATE session SET directory='/moved'").unwrap();
        assert!(read(&db, &info, &version).is_none());
    }

    #[test]
    fn a_late_first_prompt_and_a_long_turn_keep_the_owners_message() {
        let db = Connection::open_in_memory().unwrap();
        db.execute_batch(r#"
            CREATE TABLE session(id TEXT, parent_id TEXT, directory TEXT, time_created INTEGER, time_updated INTEGER);
            CREATE TABLE message(id TEXT, session_id TEXT, time_created INTEGER, data TEXT);
            CREATE TABLE part(id INTEGER, session_id TEXT, message_id TEXT, time_created INTEGER, time_updated INTEGER, data TEXT);
            INSERT INTO session VALUES ('ses_late',NULL,'/late',500000,500000);
            INSERT INTO message VALUES ('u','ses_late',500001,'{"role":"user","time":{"created":500001}}'),
                ('a','ses_late',500002,'{"role":"assistant","time":{"created":500002}}');
            INSERT INTO part VALUES (1,'ses_late','u',500001,500001,'{"type":"text","text":"my question"}');
        "#).unwrap();
        for n in 0..(MAX_ITEMS * 4 + 5) as i64 {
            db.execute("INSERT INTO part VALUES (?1,'ses_late','a',?2,?2,?3)",
                rusqlite::params![n + 2, 500_002 + n, r#"{"type":"tool","tool":"read","state":{"input":{},"output":"x"}}"#]).unwrap();
        }
        let mut info: SessionInfo = serde_json::from_value(json!({
            "id":"opencode-late","agent":"opencode","cwd":"/late","workspace":"late","branch":"",
            "title":"","state":"done","detail":"","started_ms":1,"last_ms":600000,"chain":[],"turns":0,"alive":false
        })).unwrap();
        let (_, rows, _) = read(&db, &info, "").unwrap();
        assert_eq!(rows.len(), MAX_ITEMS + 1);
        assert_eq!((rows[0]["k"].as_str(), rows[0]["text"].as_str()), (Some("user"), Some("my question")));

        // Two sessions after launch: which one is this terminal's is a guess.
        db.execute_batch("INSERT INTO session VALUES ('ses_two',NULL,'/late',550000,550000)").unwrap();
        info.id = "opencode-late-2".into();
        assert!(read(&db, &info, "").is_none());
    }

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
        let items = items(parts.into_iter().map(|(r, p)| (json!({ "role": r }), p)));
        let kinds: Vec<_> = items.iter().map(|i| i["k"].as_str().unwrap()).collect();
        assert_eq!(kinds, ["user", "agent", "tool", "agent"]);
        assert_eq!(items[2]["name"], "read");
        assert_eq!(items[2]["text"], r#"{"filePath":"D:\\a.md"}"#);
        assert_eq!(items[2]["result"], "isi");
        assert_eq!(items[3]["text"], "Selesai.\n\nAda lagi?");
    }

    #[test]
    fn a_message_tokens_go_to_its_first_item_once() {
        let m = json!({ "id": "a1", "role": "assistant", "time": { "created": 1000, "completed": 9000 }, "tokens": { "input": 10, "output": 5, "reasoning": 2, "cache": { "read": 100, "write": 0 } } });
        let parts = vec![
            (json!({ "id": "u1", "role": "user", "time": { "created": 500 } }), json!({"type": "text", "text": "cek"})),
            (m.clone(), json!({"type": "text", "text": "Saya cek."})),
            (m.clone(), json!({"type": "tool", "tool": "read", "state": {"input": {}, "output": "isi"}})),
        ];
        let items = items(parts.into_iter());
        assert_eq!((items[0]["at"].as_u64(), items[0].get("tok")), (Some(500), None));
        assert_eq!((items[1]["at"].as_u64(), items[1]["tok"].as_u64()), (Some(9000), Some(117)));
        assert_eq!(items[2].get("tok"), None);
    }

    #[test]
    fn folders_match_whatever_the_slashes() {
        assert!(same_folder(r"D:\Dev\Rea\", "d:/dev/rea"));
        assert!(!same_folder(r"D:\Dev\Rea2", r"D:\Dev\Rea"));
    }
}
