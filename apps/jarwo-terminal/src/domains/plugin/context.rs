//! Jarwo's workspaces and sessions as plugins see them: a workspace's id is
//! its folder, a terminal's id is its session.

use std::path::Path;

use serde_json::{json, Value};

use super::events;
use crate::domains::agent::scan;
use crate::domains::session::sessions::{self, SessionInfo};
use crate::domains::workspace::{projects, worktrees};

fn norm(path: &str) -> String {
    path.replace('/', "\\").trim_end_matches('\\').to_lowercase()
}

fn within(path: &str, folder: &str) -> bool {
    let (path, folder) = (norm(path), norm(folder));
    path == folder || path.strip_prefix(&folder).is_some_and(|r| r.starts_with('\\'))
}

pub fn is_shell(info: &SessionInfo) -> bool {
    scan::cached(&info.agent).is_some_and(|p| p.shell)
}

/// Orca's word for a session's state.
pub fn agent_state(info: &SessionInfo) -> &'static str {
    match info.state.as_str() {
        _ if !info.alive => "done",
        "busy" => "working",
        "ask" => "blocked",
        _ => "done",
    }
}

/// The workspace a folder is in: the deepest one listed, else the folder itself.
pub fn workspace_id(cwd: &str) -> String {
    let saved = projects::saved();
    let all = saved.iter().flat_map(|w| std::iter::once(&w.path).chain(w.repos.iter().map(|r| &r.path)));
    all.filter(|p| within(cwd, p)).max_by_key(|p| p.len()).cloned().unwrap_or_else(|| cwd.to_string())
}

/// A workspace plugins may name: one listed, one of its repos, or a worktree Jarwo made.
pub fn known(id: &str) -> Result<String, String> {
    if projects::is_listed(id) || worktrees::is_ours(id) {
        return Ok(id.into());
    }
    Err("workspace ini tidak ada di Jarwo".into())
}

/// The sessions running in a workspace.
pub fn running(workspace: &str) -> Vec<SessionInfo> {
    sessions::list().into_iter().filter(|s| s.alive && norm(&workspace_id(&s.cwd)) == norm(workspace)).collect()
}

pub fn terminals(workspace: &str) -> Vec<Value> {
    running(workspace).iter().take(50).map(|s| json!({ "id": s.id, "title": s.title })).collect()
}

/// The workspace the window shows (`workspace.readContext`), null for none.
pub fn read() -> Value {
    let Some(path) = events::focused() else { return Value::Null };
    json!({
        "workspaceId": path,
        "branch": projects::branch(Path::new(&path)),
        "displayName": projects::folder_name(Path::new(&path)),
        "terminals": terminals(&path),
    })
}

fn status(path: &str) -> Value {
    let list = running(path);
    let agents: Vec<&SessionInfo> = list.iter().filter(|s| !is_shell(s)).collect();
    let state = if agents.iter().any(|s| s.state == "ask") {
        "permission"
    } else if agents.iter().any(|s| s.state == "busy") {
        "working"
    } else if !agents.is_empty() {
        "done"
    } else if !list.is_empty() {
        "active"
    } else {
        "inactive"
    };
    json!({ "state": state, "unread": false, "terminalCount": list.len(), "lastActivityAt": list.iter().map(|s| s.last_ms).max() })
}

/// Every folder listed, the repos in a parent folder one by one.
fn folders() -> Vec<(String, String)> {
    let mut out = Vec::new();
    for w in projects::saved() {
        if w.repos.is_empty() {
            out.push((w.name, w.path));
        } else {
            out.extend(w.repos.into_iter().map(|r| (r.name, r.path)));
        }
    }
    out
}

pub fn projects_list() -> Value {
    let one = |(name, path): (String, String)| json!({ "id": path, "name": name, "kind": if Path::new(&path).join(".git").exists() { "git" } else { "folder" }, "hostId": "local", "path": path });
    json!({ "projects": folders().into_iter().map(one).collect::<Vec<_>>(), "truncated": false })
}

pub fn workspaces(with_status: bool) -> Value {
    let mut out = Vec::new();
    let mut add = |kind: &str, name: &str, project: &str, project_id: &str, path: &str, branch: String| {
        let mut row = json!({ "id": path, "kind": kind, "name": name, "project": project, "projectId": project_id, "path": path, "branch": branch, "hostId": "local" });
        if with_status {
            row["status"] = status(path);
        }
        out.push(row);
    };
    for (name, path) in folders() {
        let dir = Path::new(&path);
        let git = dir.join(".git").exists();
        add(if git { "worktree" } else { "folder" }, &name, &name, &path, &path, projects::branch(dir));
        if git {
            for w in worktrees::list(dir) {
                add("worktree", &w.branch, &name, &path, &w.path, w.branch.clone());
            }
        }
    }
    json!({ "workspaces": out, "truncated": false })
}

/// The agents at work in a workspace.
pub fn agents(workspace: &str) -> Value {
    let one = |s: &SessionInfo| json!({ "terminalId": s.id, "title": s.title, "agent": s.agent.split('@').next(), "state": agent_state(s), "stateStartedAt": s.last_ms, "sessionId": s.cli_session, "task": null });
    json!({ "agents": running(workspace).iter().filter(|s| !is_shell(s)).map(one).collect::<Vec<_>>() })
}
