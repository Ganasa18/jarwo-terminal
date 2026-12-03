//! Jarwo Terminal: a separate window that runs the agent CLIs already
//! installed and logged in on this PC (Claude Code, Codex, OpenCode, Pi, …)
//! in tabs and splits, and passes a session's context from one CLI to
//! another. Plan: docs/buddy/JARWO_TERMINAL.md.
//!
//! The window is made when opened and destroyed when closed; the sessions
//! belong to the app (tray) and keep running without it. Solid, not glass:
//! it is a terminal.
//!
//!   adapters.rs   what each known CLI needs (login files, resume, prompt)
//!   scan.rs       which CLIs this PC has (PATH, npm, nvm versions)
//!   pty.rs        one ConPTY running a CLI
//!   sessions.rs   the session list, output ring, hook/activity state
//!   launch.rs     start / resume / start with a first message
//!   transcript.rs + handoff.rs   context carried to another CLI
//!   projects.rs   workspaces, explorer listing, git
//!   commands.rs   the window's calls (one Tauri command)
//!   remote.rs + remote_config.rs   the phone's session server (loopback,
//!                 reached through `tailscale serve`), pairing, Tailscale
//!   remote_transcript.rs   the conversation as turns for the phone's chat view
//!
//! None of it needs the Orange Pi: Jarwo Terminal works standalone.

mod adapters;
pub mod commands;
mod design_capture;
mod spec;
pub mod pipeline;
mod design_review;
mod design_server;
pub mod design_tool;
pub mod draw_tool;
mod draw_images;
mod design_assets;
mod design_refs;
mod handoff;
mod ide_files;
mod import_graph;
mod jev;
mod launch;
mod mcp_install;
mod project_docs;
mod project_files;
mod projects;
mod pty;
pub(crate) mod remote;
pub(crate) mod remote_permissions;
mod remote_review;
mod remote_config;
mod remote_folders;
mod remote_handoff;
mod remote_opencode;
mod remote_pipeline;
mod remote_tokens;
mod remote_transcript;
mod remote_usage;
mod scan;
mod sessions;
mod tailnet;
mod transcript;
mod ui_language;

use std::sync::Once;

use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindowBuilder};


pub const LABEL: &str = "terminal";

static STARTED: Once = Once::new();

/// The saved session list and the activity ticker, on first use (the window
/// or a hook event) — nothing runs while Jarwo Terminal was never used.
pub fn ensure_started(app: &AppHandle) {
    STARTED.call_once(|| sessions::start(app.clone()));
    pipeline::init(app);
}

/// At app start: the phone link comes back if the owner left it on.
pub fn autostart(app: &AppHandle) {
    // The reference bank from sync-windows.ps1 comes into the library by itself.
    design_refs::watch_sync();
    if remote_config::load().enabled {
        ensure_started(app);
        remote::start_if_enabled();
    }
}

/// A hook event from jarwo-terminal-hook (agent_hooks pipe). Only events from a CLI
/// running in one of our sessions carry `jarwo_terminal`.
/// The agent's spec tools (rencana_spec, tanya_pengguna) from the hook pipe.
pub async fn spec_tool(app: &AppHandle, payload: &serde_json::Value) -> String {
    spec::handle(app, payload).await
}

pub fn hook(app: &AppHandle, event: &str, payload: &serde_json::Value) {
    if payload.get("jarwo_terminal").and_then(serde_json::Value::as_str).is_some_and(|s| !s.is_empty()) {
        ensure_started(app);
        sessions::on_hook(event, payload);
    }
}

/// Opens (or brings back) the window.
pub fn show(handle: &AppHandle) -> tauri::Result<()> {
    ensure_started(handle);
    if let Some(window) = handle.get_webview_window(LABEL) {
        window.unminimize()?;
        window.show()?;
        return window.set_focus();
    }
    // Off the calling thread: WebView2 deadlocks when a window is built
    // inside a sync command or an event handler (see files::show).
    let handle = handle.clone();
    tauri::async_runtime::spawn(async move {
        if let Err(error) = build(&handle) {
            tracing::warn!(%error, "Jarwo Terminal window not created");
        }
    });
    Ok(())
}

fn build(handle: &AppHandle) -> tauri::Result<()> {
    WebviewWindowBuilder::new(handle, LABEL, WebviewUrl::App("terminal.html".into()))
        .title("Jarwo Terminal")
        .inner_size(1360.0, 820.0)
        .min_inner_size(860.0, 520.0)
        .decorations(false)
        .shadow(true)
        .resizable(true)
        .center()
        // Tauri's own drop handler swallows HTML drops on Windows (the canvas showed a "no drop"
        // cursor for library pictures and components): the page handles drops itself.
        .disable_drag_drop_handler()
        .build()?;
    Ok(())
}

#[tauri::command]
pub fn terminal_open_window(handle: AppHandle) -> Result<(), String> {
    show(&handle).map_err(|e| e.to_string())
}

