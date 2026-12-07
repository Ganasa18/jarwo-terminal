//! Live hook metadata for authenticated phones. Decisions still go through
//! the same one-shot pipe as the PC notch; PTY input is never an approval RPC.
use crate::domains::session::sessions;
use crate::infra::events;
use crate::infra::hook_pipe::pipe;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::sync::{LazyLock, Mutex};

#[derive(Default)]
struct PermissionBook {
    entries: HashMap<String, Value>,
}

pub fn decisions(tool: &str) -> &'static [&'static str] {
    match tool {
        "" | "AskUserQuestion" => &[],
        _ => &["allow", "deny"],
    }
}

impl PermissionBook {
    fn insert(&mut self, permission: &str, session: &str, payload: Value, deadline: u64) -> Value {
        let tool = payload["tool_name"].as_str().unwrap_or_default();
        let input = &payload["tool_input"];
        let command = ["command", "cmd", "file_path", "filePath", "path"]
            .iter()
            .find_map(|key| input[key].as_str())
            .map(str::to_owned)
            .unwrap_or_else(|| {
                if input.is_null() {
                    String::new()
                } else {
                    input.to_string()
                }
            });
        let value = json!({
            "id": session, "permission_id": permission, "tool": tool,
            "command": bounded(&command, 8192), "cwd": bounded(payload["cwd"].as_str().unwrap_or_default(), 2048),
            "reason": bounded(payload["permission_prompt"].as_str().or_else(|| input["justification"].as_str()).unwrap_or_default(), 2048),
            "deadline_ms": deadline,
            "options": decisions(tool),
        });
        self.entries.insert(permission.to_owned(), value.clone());
        value
    }

    fn find(&self, session: &str, permission: &str, now: u64) -> Option<&Value> {
        self.entries.get(permission).filter(|p| {
            p["id"].as_str() == Some(session) && p["deadline_ms"].as_u64().unwrap_or(0) > now
        })
    }
}

fn bounded(value: &str, max: usize) -> String {
    if value.chars().count() <= max {
        return value.to_owned();
    }
    let mut result: String = value.chars().take(max.saturating_sub(1)).collect();
    result.push('…');
    result
}

static BOOK: LazyLock<Mutex<PermissionBook>> =
    LazyLock::new(|| Mutex::new(PermissionBook::default()));

pub fn publish(payload: &Value) {
    let Some(session) = payload["jarwo_terminal"].as_str().filter(|s| !s.is_empty()) else {
        return;
    };
    let Some(permission) = payload["request_id"].as_str().filter(|s| !s.is_empty()) else {
        return;
    };
    if sessions::get(session).is_none() {
        return;
    }
    let deadline = crate::helpers::time::now_ms() + pipe::DECISION_TIMEOUT.as_millis() as u64;
    let value = BOOK
        .lock()
        .unwrap()
        .insert(permission, session, payload.clone(), deadline);
    events::emit(json!({"type":"permission", "permission":value}));
}

pub fn settled(permission: &str) {
    if BOOK.lock().unwrap().entries.remove(permission).is_some() {
        events::emit(json!({"type":"permission_settled", "permission_id":permission}));
    }
}

pub fn snapshot() -> Vec<Value> {
    let now = crate::helpers::time::now_ms();
    let mut book = BOOK.lock().unwrap();
    book.entries
        .retain(|_, p| p["deadline_ms"].as_u64().unwrap_or(0) > now);
    book.entries.values().cloned().collect()
}

pub fn acknowledge(session: &str, permission: &str) -> bool {
    let book = BOOK.lock().unwrap();
    book.find(session, permission, crate::helpers::time::now_ms())
        .and_then(|entry| entry["options"].as_array())
        .is_some_and(|options| !options.is_empty())
        && pipe::acknowledge_remote(permission)
}

pub fn answer(session: &str, permission: &str, decision: &str) -> bool {
    if !matches!(decision, "allow" | "deny") {
        return false;
    }
    let mut book = BOOK.lock().unwrap();
    let Some(value) = book.find(session, permission, crate::helpers::time::now_ms()) else {
        return false;
    };
    if !value["options"]
        .as_array()
        .is_some_and(|opts| opts.iter().any(|o| o.as_str() == Some(decision)))
    {
        return false;
    }
    let accepted = pipe::answer(permission, decision);
    book.entries.remove(permission);
    drop(book);
    if accepted {
        // The hook set `ask`; without this it lasted until the next hook
        // event, and a declined request (no tool runs, no Stop) kept the
        // phone refusing messages while the agent waited for directions.
        sessions::update(session, |s| {
            if s.state == "ask" {
                s.state = if decision == "allow" { "busy" } else { "idle" }.into();
                s.detail = if decision == "allow" { "diizinkan" } else { "ditolak · menunggu arahan" }.into();
            }
        });
    }
    events::emit(json!({"type":"permission_settled", "permission_id":permission}));
    accepted
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn phone_metadata_is_bounded_and_file_writes_show_the_path() {
        let mut book = PermissionBook::default();
        let write = book.insert("w", "s", json!({"tool_name":"Write", "tool_input":{"file_path":"a.dart", "content":"x".repeat(100_000)}}), 100);
        assert_eq!(write["command"], "a.dart");
        let bash = book.insert(
            "b",
            "s",
            json!({"tool_name":"Bash", "tool_input":{"command":"é".repeat(10_000)}}),
            100,
        );
        assert!(bash["command"].as_str().unwrap().chars().count() <= 8192);
    }

    #[test]
    fn a_request_is_bound_to_its_session_and_deadline() {
        let mut book = PermissionBook::default();
        book.insert(
            "p",
            "s",
            json!({"tool_name":"Bash","tool_input":{"command":"cargo check"}}),
            100,
        );
        assert!(book.find("s", "p", 99).is_some());
        assert!(book.find("other", "p", 99).is_none());
        assert!(book.find("s", "p", 100).is_none());
        assert_eq!(book.find("s", "p", 1).unwrap()["command"], "cargo check");
    }

    #[test]
    fn settled_request_cannot_be_reused_and_questions_have_no_allow() {
        let mut book = PermissionBook::default();
        book.insert("p", "s", json!({"tool_name":"AskUserQuestion"}), 100);
        assert_eq!(book.find("s", "p", 1).unwrap()["options"], json!([]));
        book.entries.remove("p");
        assert!(book.find("s", "p", 1).is_none());
    }
}
