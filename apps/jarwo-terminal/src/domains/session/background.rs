//! Commands an agent leaves running in the background. Claude Code may end its
//! turn while one runs and goes on by itself when the result comes: until then
//! the session shows nothing, but it is not stuck. Its log says when such a
//! command starts (`toolUseResult.backgroundTaskId`) and when it is over (a
//! `<task-notification>` in the queue).

use std::path::PathBuf;

use serde_json::Value;

use super::transcript::Journal;

/// Without a sign of life this long, a background command no longer counts as work.
const SILENT_MS: u64 = 30 * 60 * 1000;
/// Nor does one that runs this long: a dev server never ends.
const LONGEST_MS: u64 = 2 * 60 * 60 * 1000;
/// As much of a command as the log of what got stuck keeps.
const COMMAND: usize = 160;

#[derive(Clone, Debug, Default)]
pub(super) struct Background {
    since: u64,
    /// What it writes: still growing means it works.
    output: Option<PathBuf>,
}

fn first_line(command: &str) -> String {
    command.trim().lines().next().unwrap_or_default().chars().take(COMMAND).collect()
}

/// The ids in a notice that background commands are over.
fn over(text: &str) -> impl Iterator<Item = &str> {
    text.split("<task-id>").skip(1).filter_map(|rest| rest.split("</task-id>").next())
}

impl Journal {
    /// The commands of one JSONL line, and which of them run in the background.
    pub(super) fn note_command(&mut self, v: &Value, at: u64) {
        let content = &v["message"]["content"];
        match v["type"].as_str() {
            Some("queue-operation") => self.notified(&v["content"]),
            Some("user") => {
                self.notified(content);
                let id = v["toolUseResult"]["backgroundTaskId"].as_str();
                for call in content.as_array().into_iter().flatten().filter_map(|c| c["tool_use_id"].as_str()) {
                    let command = self.commands.remove(call);
                    if let Some(id) = id {
                        let output = v["toolUseResult"]["backgroundOutputPath"].as_str().map(PathBuf::from);
                        self.background.insert(id.into(), Background { since: at, output });
                        self.last_command = command.unwrap_or_default();
                    }
                }
            }
            Some("assistant") => {
                for call in content.as_array().into_iter().flatten().filter(|c| c["type"] == "tool_use") {
                    if let (Some(id), Some(command)) = (call["id"].as_str(), call["input"]["command"].as_str()) {
                        self.last_command = first_line(command);
                        self.commands.insert(id.into(), self.last_command.clone());
                    }
                }
            }
            // Codex.
            Some("response_item") if v["payload"]["type"] == "function_call" => {
                let input: Value = v["payload"]["arguments"].as_str().and_then(|a| serde_json::from_str(a).ok()).unwrap_or_default();
                if let Some(command) = input["cmd"].as_str().or(input["command"].as_str()) {
                    self.last_command = first_line(command);
                }
            }
            _ => {}
        }
    }

    fn notified(&mut self, text: &Value) {
        let Some(text) = text.as_str().filter(|t| t.contains("<task-notification>")) else { return };
        for id in over(text) {
            self.background.remove(id);
        }
    }

    /// A command of this process (started at `since`) still runs in the background.
    pub(super) fn in_background(&self, since: u64, now: u64) -> bool {
        self.background.values().any(|b| {
            let grew = b.output.as_ref().and_then(|p| p.metadata().ok()?.modified().ok()?.duration_since(std::time::UNIX_EPOCH).ok()).map_or(0, |d| d.as_millis() as u64);
            b.since + 1000 >= since && now.saturating_sub(b.since) < LONGEST_MS && now.saturating_sub(b.since.max(grew)) < SILENT_MS
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn started(j: &mut Journal, id: &str, command: &str, at: u64, output: &str) {
        let call = format!("call-{id}");
        j.record(&json!({ "type": "assistant", "message": { "content": [{ "type": "tool_use", "id": call, "name": "Bash", "input": { "command": command, "run_in_background": true } }] } }), at);
        j.record(&json!({ "type": "user", "toolUseResult": { "backgroundTaskId": id, "backgroundOutputPath": output },
            "message": { "content": [{ "type": "tool_result", "tool_use_id": call, "content": "Command running in background" }] } }), at);
    }

    /// ISS-036, 31 December: the tests ran on for longer than ten quiet minutes.
    #[test]
    fn a_session_waits_for_its_background_tests_until_their_notice() {
        let mut j = Journal::default();
        let minute = 60_000;
        started(&mut j, "b1", "npm run test:checkout\necho done", 1000, "Z:/gone.output");
        assert_eq!(j.last_command, "npm run test:checkout");
        assert!(j.in_background(1000, 15 * minute));
        assert!(!j.in_background(20 * minute, 21 * minute), "left by an earlier process");
        assert!(!j.in_background(1000, 40 * minute), "no sign of life");
        started(&mut j, "b2", "cargo test", 2000, "");
        let notice = |id: &str| format!("<task-notification>\n<task-id>{id}</task-id>\n<status>completed</status>\n</task-notification>");
        j.record(&json!({ "type": "queue-operation", "operation": "enqueue", "content": notice("b1") }), 3000);
        assert!(j.in_background(1000, minute), "the other one still runs");
        // After a resume the notice is the first message.
        j.record(&json!({ "type": "user", "message": { "role": "user", "content": notice("b2") } }), 4000);
        assert!(!j.in_background(1000, minute));
    }

    #[test]
    fn output_that_grows_is_a_sign_of_life_but_not_forever() {
        let path = std::env::temp_dir().join(format!("jt-background-{}.output", std::process::id()));
        std::fs::write(&path, "12 passed").unwrap();
        let now = crate::helpers::time::now_ms();
        let mut j = Journal::default();
        started(&mut j, "b1", "cargo test", now - 50 * 60_000, path.to_str().unwrap());
        assert!(j.in_background(0, now));
        started(&mut j, "b1", "npm run dev", now - 3 * 3_600_000, path.to_str().unwrap());
        assert!(!j.in_background(0, now));
        std::fs::remove_file(path).unwrap();
    }

    #[test]
    fn codex_commands_are_known_too() {
        let mut j = Journal::default();
        j.record(&json!({ "type": "response_item", "payload": { "type": "function_call", "arguments": "{\"cmd\":\"cargo test -p shop\"}" } }), 1);
        assert_eq!(j.last_command, "cargo test -p shop");
    }
}
