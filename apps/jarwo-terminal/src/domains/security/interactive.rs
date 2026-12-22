//! A successful edit hook marks a turn. Stop consumes it exactly once.
use super::*;
use crate::domains::{session::sessions, workspace::files::workspace_root};
use std::collections::HashSet;
use std::sync::LazyLock;

pub fn hook(event: &str, p: &serde_json::Value) {
    static DIRTY: LazyLock<Mutex<HashSet<String>>> = LazyLock::new(Default::default);
    if !matches!(
        event,
        "PostToolUse" | "Stop" | "SessionEnd" | "UserPromptSubmit" | "StopFailure" | "Interrupt"
    ) {
        return;
    }
    let Some(id) = p["jarwo_terminal"].as_str() else {
        return;
    };
    if event == "PostToolUse" {
        if matches!(
            p["tool_name"].as_str(),
            Some(
                "Edit"
                    | "Write"
                    | "MultiEdit"
                    | "apply_patch"
                    | "NotebookEdit"
                    | "write"
                    | "edit"
                    | "write_file"
                    | "replace"
            )
        ) && sessions::get(id).is_some_and(|s| s.alive && !s.managed)
            && matches!(mode(), Ok(Mode::Advisory | Mode::Enforce))
        {
            DIRTY.lock().unwrap().insert(id.into());
        }
        return;
    }
    if !DIRTY.lock().unwrap().remove(id) || event != "Stop" {
        return;
    }
    let Some(s) = sessions::get(id) else { return };
    let id = id.to_owned();
    tauri::async_runtime::spawn_blocking(move || {
        let Ok(root) = workspace_root(&s.cwd) else {
            return;
        };
        let cancelled = || {
            sessions::stopped_by_owner(&id)
                || sessions::get(&id).is_none_or(|v| {
                    !v.alive
                        || v.turns != s.turns
                        || v.state != "idle"
                        || v.started_ms != s.started_ms
                })
                || !matches!(mode(), Ok(Mode::Advisory | Mode::Enforce))
        };
        let report = scan(&root, cancelled);
        if !cancelled()
            && !report.reused
            && !matches!(
                report.status,
                Status::Stale | Status::Cancelled | Status::Busy
            )
        {
            sessions::update(&id, |v| {
                if v.turns == s.turns && v.state == "idle" && v.started_ms == s.started_ms {
                    v.detail = report.summary();
                }
            });
        }
    });
}
