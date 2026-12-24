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
    // The same program as a test runner, in an agent's shell: no window.
    let args: Vec<String> = std::env::args().skip(1).collect();
    if args.first().is_some_and(|a| a == domains::qa::auto::COMMAND) {
        std::process::exit(domains::qa::auto::main(&args[1..]));
    }
    app::run();
}
