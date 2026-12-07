//! Jarwo Terminal: the agent CLIs already installed and logged in on this PC
//! (Claude Code, Codex, OpenCode, Pi, …) in tabs and splits, with the
//! canvas, spec, IDE and phone views around them. One window; the sessions
//! keep running in the tray while it is closed.
//!
//! Layout (docs/ARCHITECTURE.md):
//!   app/      the Tauri shell: bootstrap, tray, window, lifecycle
//!   routes/   the API, thin: window IPC (ipc/), phone WebSocket (ws/), hook tools (hook/)
//!   domains/  the business logic, one folder per bounded context
//!   infra/    OS and I/O: platform paths, folder picker, hook pipe, event bus
//!   helpers/  pure functions shared across modules
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod app;
mod domains;
mod helpers;
mod infra;
mod routes;

fn main() {
    app::run();
}
