//! Which files each turn changed, for agents other than Codex (its FileChange
//! events are read in transcript.rs): Claude Code and Pi from their JSONL,
//! OpenCode from its database. Steps take the shape of Codex's changes:
//! `{path: {"type": "update" | "add", "unified_diff" | "content", "original"?}}`.
//! `original` is the file before the step, only when the CLI recorded it.

use serde_json::{json, Value};

use super::transcript::{Entry, Journal, Stopped};

/// The hunks of a patch, without the `---`/`+++` header some CLIs put first.
fn hunks(patch: &str) -> Option<&str> {
    if patch.starts_with("@@ ") { Some(patch) } else { patch.find("\n@@ ").map(|at| &patch[at + 1..]) }
}

fn update(patch: &str) -> Option<Value> {
    hunks(patch).map(|p| json!({ "type": "update", "unified_diff": p }))
}

/// The line Claude Code writes when the owner presses Esc.
fn interrupted(content: &Value) -> bool {
    let text = content.as_str().or_else(|| content[0]["text"].as_str()).unwrap_or_default();
    text.starts_with("[Request interrupted by user")
}

/// Claude Code's structuredPatch as unified hunks.
fn claude_step(result: &Value) -> Option<Value> {
    let hunks = result["structuredPatch"].as_array()?;
    if result["type"] == "create" {
        return Some(json!({ "type": "add", "content": result["content"].as_str()?, "original": null }));
    }
    let mut patch = String::new();
    for h in hunks {
        patch += &format!("@@ -{},{} +{},{} @@\n", h["oldStart"].as_u64()?, h["oldLines"].as_u64()?, h["newStart"].as_u64()?, h["newLines"].as_u64()?);
        for line in h["lines"].as_array()? {
            patch.push_str(line.as_str()?);
            patch.push('\n');
        }
    }
    let mut step = update(&patch)?;
    if let Some(original) = result["originalFile"].as_str() {
        step["original"] = json!(original);
    }
    Some(step)
}

impl Journal {
    /// The last turn has begun and its end is not written yet, in a session started at `since`.
    pub(crate) fn working(&self, since: u64) -> bool {
        // A resumed session may start with a turn its earlier process never closed.
        !self.unasked && self.entries.last().is_some_and(|e| e.ended == 0 && e.started + 1000 >= since)
    }

    /// Only whether the last turn is open is kept (open_turn.rs).
    pub(super) fn forget_changes(&mut self) {
        let done = self.entries.len().saturating_sub(1);
        self.entries.drain(..done);
        self.entries.iter_mut().for_each(|e| e.changes.clear());
        self.calls.clear();
    }

    fn begin(&mut self, key: &str, at: u64) {
        self.finish(self.last_at);
        self.unasked = false;
        self.stopped = None;
        self.entries.push(Entry { key: key.to_owned(), started: at, ended: 0, changes: vec![], snapshot: false });
    }

    /// The open turn ends; one already ended keeps its end.
    fn finish(&mut self, at: u64) {
        if let Some(last) = self.entries.last_mut().filter(|e| e.ended == 0) {
            last.ended = at.max(last.started);
        }
    }

    fn changed(&mut self, path: &str, step: Value) {
        if let Some(last) = self.entries.last_mut() {
            last.changes.push(json!({ path: step }));
        }
    }

    /// One JSONL line of Claude Code or Pi.
    pub(super) fn record_line(&mut self, v: &Value, at: u64) {
        let message = &v["message"];
        if !message.is_object() || v["isSidechain"] == true {
            return;
        }
        match v["type"].as_str() {
            Some("user") => {
                let result = &v["toolUseResult"];
                if let (Some(path), Some(step)) = (result["filePath"].as_str(), claude_step(result)) {
                    self.changed(path, step);
                }
                let tool = message["content"].as_array().is_some_and(|c| c.iter().any(|i| i["type"] == "tool_result"));
                if interrupted(&message["content"]) {
                    self.finish(at);
                } else if !tool && v["isMeta"] != true && v["isCompactSummary"] != true {
                    self.begin(v["uuid"].as_str().unwrap_or_default(), at);
                    // Resuming, Claude Code notes a background command that is
                    // gone and may leave it at that: work only once it answers.
                    self.unasked = v["origin"]["kind"] == "task-notification";
                }
            }
            Some("assistant") => {
                self.unasked = false;
                // Claude Code writes a failed request as an answer of its own.
                self.stopped = (v["isApiErrorMessage"] == true).then(|| Stopped {
                    text: message["content"][0]["text"].as_str().unwrap_or_default().into(),
                    limit: v["apiError"] == "usage_limit_reached",
                    resets_ms: v["apiErrorParams"]["rate_limit_info"]["resetsAt"].as_u64().unwrap_or(0) * 1000,
                });
                if message["stop_reason"].as_str().is_some_and(|r| !matches!(r, "tool_use" | "pause_turn")) {
                    self.finish(at);
                }
            }
            Some("message") => self.pi(v, message, at),
            _ => {}
        }
        self.last_at = at;
    }

    fn pi(&mut self, v: &Value, message: &Value, at: u64) {
        match message["role"].as_str() {
            Some("user") => self.begin(v["id"].as_str().unwrap_or_default(), at),
            Some("assistant") => {
                for call in message["content"].as_array().into_iter().flatten().filter(|c| c["type"] == "toolCall") {
                    if let (Some("edit" | "write"), Some(id)) = (call["name"].as_str(), call["id"].as_str()) {
                        self.calls.insert(id.to_owned(), call["arguments"].clone());
                    }
                }
                self.stopped = (message["stopReason"] == "error").then(|| Stopped {
                    text: message["errorMessage"].as_str().unwrap_or_default().into(),
                    ..Default::default()
                });
                if message["stopReason"].as_str().is_some_and(|r| r != "toolUse") {
                    self.finish(at);
                }
            }
            Some("toolResult") => {
                let Some(input) = message["toolCallId"].as_str().and_then(|id| self.calls.remove(id)) else { return };
                let Some(path) = input["path"].as_str().or(input["file_path"].as_str()).filter(|_| message["isError"] != true) else { return };
                let step = match message["details"]["patch"].as_str() {
                    Some(patch) => update(patch),
                    None => input["content"].as_str().map(|text| json!({ "type": "add", "content": text })),
                };
                if let Some(step) = step {
                    self.changed(path, step);
                }
            }
            _ => {}
        }
    }

    /// One (message, part) of OpenCode, in order.
    pub(super) fn record_part(&mut self, message: &Value, part: &Value, key: &str) {
        let created = message["time"]["created"].as_u64().unwrap_or(0);
        if message["role"] == "user" {
            // A prompt in several parts is still one turn.
            if part["type"] == "text" && part["synthetic"] != true && self.entries.last().is_none_or(|e| e.started != created) {
                self.begin(key, created);
            }
            self.last_at = created;
            return;
        }
        let state = &part["state"];
        if part["type"] == "tool" && state["status"] == "completed" {
            let (input, meta) = (&state["input"], &state["metadata"]);
            match (part["tool"].as_str(), input["filePath"].as_str()) {
                (Some("edit"), Some(path)) => {
                    if let Some(step) = meta["diff"].as_str().and_then(update) {
                        self.changed(path, step);
                    }
                }
                (Some("write"), Some(path)) => {
                    if let Some(text) = input["content"].as_str() {
                        self.changed(path, json!({ "type": "add", "content": text }));
                    }
                }
                (Some("apply_patch"), _) => {
                    for file in meta["files"].as_array().into_iter().flatten() {
                        if let (Some(path), Some(step)) = (file["filePath"].as_str(), file["diff"].as_str().or(file["patch"].as_str()).and_then(update)) {
                            self.changed(path, step);
                        }
                    }
                }
                _ => {}
            }
        }
        if let Some(done) = message["time"]["completed"].as_u64() {
            self.last_at = done;
            if message["error"].is_object() || message["finish"].as_str().is_some_and(|f| f != "tool-calls") {
                self.finish(done);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn claude_edits_belong_to_the_prompt_they_answer() {
        let mut j = Journal::default();
        let user = |id: &str, text: &str| json!({ "type": "user", "uuid": id, "message": { "role": "user", "content": text } });
        let result = |r: Value| json!({ "type": "user", "uuid": "r", "toolUseResult": r, "message": { "role": "user", "content": [{ "type": "tool_result" }] } });
        j.record_line(&user("one", "fix it"), 1);
        j.record_line(&result(json!({ "type": "update", "filePath": "a.rs", "originalFile": "x\n", "structuredPatch": [{ "oldStart": 1, "oldLines": 1, "newStart": 1, "newLines": 1, "lines": ["-x", "+y"] }] })), 2);
        j.record_line(&result(json!({ "type": "create", "filePath": "b.rs", "content": "new\n", "originalFile": null, "structuredPatch": [] })), 3);
        j.record_line(&json!({ "type": "assistant", "message": { "role": "assistant", "stop_reason": "end_turn" } }), 4);
        j.record_line(&user("two", "thanks"), 9);
        assert_eq!((j.entries[0].key.as_str(), j.entries[0].started, j.entries[0].ended), ("one", 1, 4));
        assert_eq!(j.entries[0].changes[0]["a.rs"], json!({ "type": "update", "unified_diff": "@@ -1,1 +1,1 @@\n-x\n+y\n", "original": "x\n" }));
        assert_eq!(j.entries[0].changes[1]["b.rs"]["type"], "add");
        assert_eq!((j.entries.len(), j.entries[1].ended), (2, 0));
        assert!(j.working(5));
        assert!(!j.working(60_000), "left open by an earlier process");
        j.record_line(&json!({ "type": "user", "uuid": "i", "message": { "role": "user", "content": [{ "type": "text", "text": "[Request interrupted by user]" }] } }), 12);
        assert_eq!((j.entries.len(), j.working(5)), (2, false));
    }

    #[test]
    fn a_notification_is_a_turn_only_once_claude_answers_it() {
        let mut j = Journal::default();
        let user = |origin: &str| json!({ "type": "user", "uuid": origin, "origin": { "kind": origin }, "message": { "role": "user", "content": "x" } });
        let answer = |stop: &str| json!({ "type": "assistant", "message": { "role": "assistant", "stop_reason": stop } });
        j.record_line(&user("task-notification"), 1);
        assert!(!j.working(0), "left unanswered after a resume");
        j.record_line(&answer("tool_use"), 2);
        assert!(j.working(0));
        j.record_line(&answer("end_turn"), 3);
        assert!(!j.working(0));
        j.record_line(&user("task-notification"), 4);
        j.record_line(&user("human"), 5);
        assert!(j.working(0));
    }

    #[test]
    fn an_interrupted_turn_ends_at_its_last_step() {
        let mut j = Journal::default();
        let user = |id: &str| json!({ "type": "user", "uuid": id, "message": { "role": "user", "content": "go" } });
        j.record_line(&user("one"), 1);
        j.record_line(&json!({ "type": "assistant", "message": { "role": "assistant", "stop_reason": "tool_use" } }), 5);
        j.record_line(&user("two"), 60);
        assert_eq!(j.entries[0].ended, 5);
    }

    #[test]
    fn pi_takes_the_path_from_the_call_and_skips_failures() {
        let mut j = Journal::default();
        let line = |m: Value| json!({ "type": "message", "id": "p", "message": m });
        j.record_line(&line(json!({ "role": "user", "content": "go" })), 1);
        j.record_line(&line(json!({ "role": "assistant", "stopReason": "toolUse", "content": [
            { "type": "toolCall", "id": "1", "name": "edit", "arguments": { "path": "a.rs" } },
            { "type": "toolCall", "id": "2", "name": "write", "arguments": { "path": "b.rs", "content": "hi" } }] })), 2);
        j.record_line(&line(json!({ "role": "toolResult", "toolCallId": "1", "details": { "patch": "--- a.rs\n+++ a.rs\n@@ -1 +1 @@\n-x\n+y\n" } })), 3);
        j.record_line(&line(json!({ "role": "toolResult", "toolCallId": "2", "isError": true })), 4);
        j.record_line(&line(json!({ "role": "assistant", "stopReason": "stop", "content": [] })), 5);
        assert_eq!(j.entries[0].changes, [json!({ "a.rs": { "type": "update", "unified_diff": "@@ -1 +1 @@\n-x\n+y\n" } })]);
        assert_eq!(j.entries[0].ended, 5);
    }

    #[test]
    fn opencode_turn_closes_on_its_final_message() {
        let mut j = Journal::default();
        let ask = json!({ "role": "user", "time": { "created": 1 } });
        j.record_part(&ask, &json!({ "type": "text", "text": "go" }), "k1");
        j.record_part(&ask, &json!({ "type": "text", "text": "more" }), "k2");
        let step = |finish: &str, done: u64| json!({ "role": "assistant", "finish": finish, "time": { "created": 2, "completed": done } });
        let edit = json!({ "type": "tool", "tool": "edit", "state": { "status": "completed", "input": { "filePath": "a.rs" }, "metadata": { "diff": "Index: a.rs\n===\n--- a.rs\n+++ a.rs\n@@ -1 +1 @@\n-x\n+y\n" } } });
        j.record_part(&step("tool-calls", 3), &edit, "k3");
        assert_eq!((j.entries.len(), j.entries[0].ended), (1, 0));
        j.record_part(&step("stop", 7), &json!({ "type": "text", "text": "done" }), "k4");
        assert_eq!((j.entries[0].key.as_str(), j.entries[0].ended, j.entries[0].changes.len()), ("k1", 7, 1));
    }
}
