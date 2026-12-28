//! The window's calls, through one Tauri command (`terminal_call`) with a
//! method name. Only the Jarwo Terminal window may call it. One module per
//! area; each `route` answers the methods it owns and returns `None` for the
//! rest.
//!
//!   window        window (drag/minimize/maximize/close), window_theme, pick_folder, plugin_folder_pick, pick_files, design_export_pick
//!   sessions      state, spawn, resume, write, attach_keep, submit, resize, snapshot, stop, forget, rename, transcript, edits, edit_diff, edit_decide
//!   agents        agents, agent_enabled, agent_add, local_models
//!   handoff       handoff_preview, handoff_start
//!   workspace     workspace_add, workspace_remove, tree, git, import_graph, worktree_*
//!   git           git_* (the Git pane, pull requests, blame)
//!   files         file_read/stat/write/head/list/search, dir_create
//!   design        designs, design_doc_*, design_*, shot, chat_image, draw_reply, design_present
//!   design_refs   design_refs, design_ref_*, design_asset_*, design_attach
//!   diagram       diagrams, diagram_load/save/export/remove, diagram_reply
//!   spec          spec_list/open/create/delete/doc/answer
//!   pipeline      flow_*
//!   jev           jev_*
//!   knowledge     knowledge_* (Pengetahuan produk)
//!   integrations  mcp_status, mcp_install, hooks_status/preview/apply, token_tools, token_tool_set, ponytail_level_set, skills, skill_set/check/install, skill_source_remove, mcp_servers, mcp_server_set/add/remove
//!   plugins       plugins, plugin_*
//!   production    production_* (Produksi Video)
//!   remote        remote_*, tailnet, ssh_open
//!   settings      ui_language_set, usage
//!
//! `agent_hooks` holds the two other Tauri commands (permission cards).

pub mod agent_hooks;
mod agents;
mod design;
mod design_refs;
mod diagram;
mod files;
mod git;
mod handoff;
mod integrations;
mod jev;
mod knowledge;
mod pipeline;
mod plugins;
mod production;
mod qa;
mod remote;
mod sessions;
mod settings;
mod spec;
mod window;
mod workspace;

use std::path::PathBuf;

use serde_json::Value;
use tauri::{AppHandle, WebviewWindow};

use crate::app::window::LABEL;
use crate::domains::workspace::files::workspace_root;
use crate::helpers::params::arg;

/// What a module answers: `None` when the method is not one of its own.
type Routed = Option<Result<Value, String>>;

/// The workspace folder a call works in (`root`): one the owner listed.
fn root(p: &Value) -> Result<PathBuf, String> {
    workspace_root(&arg::<String>(p, "root")?)
}

#[tauri::command]
pub async fn terminal_call(app: AppHandle, window: WebviewWindow, method: String, params: Value) -> Result<Value, String> {
    if window.label() != LABEL {
        return Err("tidak diizinkan dari jendela ini".into());
    }
    crate::app::lifecycle::ensure_started(&app);
    // Calls that need the window or must not block a thread.
    if let Some(result) = window::route(&window, &method, &params).await {
        return result;
    }
    if method == "design_present" {
        return design::present(&params).await;
    }
    tauri::async_runtime::spawn_blocking(move || call(&method, &params)).await.map_err(|e| e.to_string())?
}

fn call(method: &str, p: &Value) -> Result<Value, String> {
    const ROUTES: [fn(&str, &Value) -> Routed; 19] = [
        sessions::route,
        agents::route,
        handoff::route,
        workspace::route,
        git::route,
        files::route,
        design::route,
        design_refs::route,
        diagram::route,
        spec::route,
        pipeline::route,
        knowledge::route,
        qa::route,
        jev::route,
        integrations::route,
        remote::route,
        settings::route,
        plugins::route,
        production::route,
    ];
    ROUTES.iter().find_map(|route| route(method, p)).unwrap_or_else(|| Err(format!("metode tidak dikenal: {method}")))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn language_command_validates_both_language_choices() {
        for params in [json!({"ui": "fr", "agent": "follow"}), json!({"ui": "en", "agent": "fr"})] {
            let error = call("ui_language_set", &params).unwrap_err();
            assert!(error.starts_with(if params["ui"] == "fr" { "ui:" } else { "agent:" }), "{error}");
        }
    }

    #[test]
    fn unknown_methods_are_refused() {
        assert_eq!(call("nope", &json!({})).unwrap_err(), "metode tidak dikenal: nope");
    }
}
