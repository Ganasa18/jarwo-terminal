//! Calls that arrive through the hook pipe (infra/hook_pipe) from
//! jarwo-terminal-hook: the agents' MCP tools (design, canvas, spec,
//! pipeline) and the CLIs' own hook events.
// The pipe only exists on Windows.
#![cfg_attr(not(windows), allow(dead_code))]

mod permissions;

use serde_json::Value;
use tauri::AppHandle;

use crate::app::lifecycle::ensure_started;
use crate::domains::{design, diagram, pipeline, session, spec};

/// An MCP tool call: one request, one reply line. `None` when `event` is not a tool.
pub async fn tool(app: &AppHandle, event: &str, payload: &Value) -> Option<String> {
    Some(match event {
        // rencana_spec, tanya_pengguna
        "JarwoSpec" => spec::handle(app, payload).await,
        // kanvas_*
        "JarwoDraw" => design::draw_tool::handle(app, payload).await,
        // diagram_baca, diagram_tulis
        "JarwoDiagram" => diagram::handle(app, payload).await,
        // kanban_*, issue_tulis
        "JarwoFlow" => {
            ensure_started(app);
            pipeline::handle(payload).await
        }
        // tampilkan_desain, review_kirim
        "JarwoDesign" => design::tool::handle(payload).await,
        _ => return None,
    })
}

/// The product the session's repo belongs to. A managed session has it in its prompt.
fn known_at_start(payload: &Value) -> Option<String> {
    use crate::domains::knowledge::{prompt_rule, Role};
    let s = session::sessions::get(payload["jarwo_terminal"].as_str()?).filter(|s| !s.managed)?;
    let english = crate::domains::settings::ui_language::agent_language().english();
    let text = prompt_rule(std::path::Path::new(&s.cwd), Role::Chat, "", english);
    (!text.is_empty()).then(|| format!("context: {text}"))
}

/// A hook event from a CLI. Only events from a CLI running in one of our
/// sessions carry `jarwo_terminal`; its tab's status follows them. Returns
/// the decision to write back for a `PermissionRequest`, what a session that
/// starts should know for a `SessionStart`, `None` otherwise.
pub async fn event(app: &AppHandle, event: &str, payload: Value) -> Option<String> {
    let in_terminal = payload.get("jarwo_terminal").and_then(Value::as_str).is_some_and(|s| !s.is_empty());
    if !in_terminal {
        // Any other CLI asks in its own terminal.
        return None;
    }
    ensure_started(app);
    session::sessions::on_hook(event, &payload);
    crate::domains::security::interactive::hook(event, &payload);
    crate::domains::plugin::hooks::tool(event, &payload);
    if event == "SessionStart" {
        return known_at_start(&payload);
    }
    if event != "PermissionRequest" {
        return None;
    }
    permissions::request(app, payload).await
}
