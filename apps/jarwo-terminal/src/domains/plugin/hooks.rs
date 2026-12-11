//! Plugins that change or stop what Jarwo is about to do (`contributes.hooks`).
//! Each has 2 seconds; one that fails or is too slow is passed by.

use std::sync::Mutex;
use std::time::Duration;

use serde_json::{json, Value};

use super::active::{self, Active};
use super::{log, worker};

const WAIT: Duration = Duration::from_secs(2);

/// (hook, plugin) in the order they run.
static HOOKS: Mutex<Vec<(String, String)>> = Mutex::new(Vec::new());

pub fn set(active: &[Active]) {
    let names = |p: &Active| p.manifest.list("hooks").iter().filter_map(|h| h["event"].as_str().or(h.as_str())).map(|h| (h.to_string(), p.id.clone())).collect::<Vec<_>>();
    *HOOKS.lock().unwrap() = active.iter().filter(|p| p.manifest.main.is_some()).flat_map(names).collect();
}

fn plugins(hook: &str) -> Vec<String> {
    HOOKS.lock().unwrap().iter().filter(|(h, _)| h == hook).map(|(_, p)| p.clone()).collect()
}

/// Some plugin waits for this hook.
pub fn wanted(hook: &str) -> bool {
    HOOKS.lock().unwrap().iter().any(|(h, _)| h == hook)
}

/// Runs a hook: the event as the plugins left it, or why one stopped it.
pub fn run(hook: &str, event: Value) -> Result<Value, String> {
    let mut event = event;
    for id in plugins(hook) {
        let Ok(p) = active::one(&id) else { continue };
        match worker::ask(&p, "hook", hook, event.clone(), Value::Null, WAIT) {
            Ok(answer) => {
                if let Some(why) = answer["stop"]["deny"].as_str() {
                    return Err(format!("Dihentikan plugin {}: {why}", p.manifest.name));
                }
                if answer["event"].is_object() {
                    event = answer["event"].clone();
                }
            }
            Err(e) => {
                log::add(&id, "warn", &format!("hook {hook}: {}", e.message));
                // A guard that asks to fail closed.
                if p.manifest.list("hooks").iter().any(|h| h["event"] == hook && h["onError"] == "deny") {
                    return Err(format!("Dihentikan: plugin {} tidak menjawab", p.manifest.name));
                }
            }
        }
    }
    Ok(event)
}

/// A hook that only watches: nobody waits for it.
pub fn observe(hook: &'static str, event: Value) {
    if wanted(hook) {
        std::thread::spawn(move || run(hook, event));
    }
}

/// An agent is about to run a tool, or ran one (its CLI's own hook).
pub fn tool(event: &str, payload: &Value) {
    let hook = match event {
        "PreToolUse" => "agent.tool.before",
        "PostToolUse" => "agent.tool.after",
        _ => return,
    };
    if !wanted(hook) {
        return;
    }
    let session = payload["jarwo_terminal"].as_str().and_then(crate::domains::session::sessions::get);
    let mut what = json!({
        "agent": session.as_ref().map(|s| s.agent.clone()).unwrap_or_default(),
        "workspaceId": session.as_ref().map(|s| super::context::workspace_id(&s.cwd)),
        "terminalId": payload["jarwo_terminal"],
        "tool": payload["tool_name"],
        "input": payload["tool_input"],
    });
    if hook == "agent.tool.after" {
        what["output"] = payload["tool_response"].clone();
    }
    observe(hook, what);
}

/// A prompt Jarwo is about to send to an agent, as the plugins leave it.
pub fn prompt(agent: &str, terminal: &str, text: &str, kind: &str) -> Result<String, String> {
    if !wanted("agent.prompt.before") {
        return Ok(text.into());
    }
    let event = run("agent.prompt.before", json!({ "agent": agent, "terminalId": terminal, "prompt": text, "inputKind": kind }))?;
    Ok(event["prompt"].as_str().unwrap_or(text).to_string())
}

/// An agent's CLI is about to start: the environment plugins add to it.
pub fn launch(agent: &str, cwd: &str, terminal: &str, command: &str) -> Result<Vec<(String, String)>, String> {
    if !wanted("agent.launch.before") {
        return Ok(Vec::new());
    }
    let event = run("agent.launch.before", json!({ "agent": agent, "workspaceId": super::context::workspace_id(cwd), "workspaceKind": "folder", "terminalId": terminal, "command": command, "env": {} }))?;
    let env = event["env"].as_object().into_iter().flatten();
    Ok(env.filter_map(|(k, v)| Some((k.clone(), v.as_str()?.to_string()))).filter(|(k, _)| !k.is_empty() && !k.contains(['=', '\0'])).collect())
}

/// A worktree is about to be made: its branch and base as the plugins leave them.
pub fn workspace(root: &str, branch: &str, base: &str) -> Result<(String, String), String> {
    if !wanted("workspace.create.before") {
        return Ok((branch.into(), base.into()));
    }
    let event = run("workspace.create.before", json!({ "kind": "worktree", "projectId": root, "name": branch, "branch": branch, "base": base }))?;
    let word = |k: &str, or: &str| event[k].as_str().unwrap_or(or).to_string();
    Ok((word("branch", branch), word("base", base)))
}

/// The owner saves a file: its text as the plugins leave it.
pub fn save(workspace: &str, path: &str, text: &str) -> Result<String, String> {
    if !wanted("editor.save.before") {
        return Ok(text.into());
    }
    let event = run("editor.save.before", json!({ "workspaceId": workspace, "path": path, "text": text }))?;
    Ok(event["text"].as_str().unwrap_or(text).to_string())
}
