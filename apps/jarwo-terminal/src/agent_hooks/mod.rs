//! Claude Code / Codex hook events (after Coucou's hooks, MIT — see
//! ../../../jarwo-terminal-hook/NOTICE.md).
//!
//! jarwo-terminal-hook (apps/jarwo-terminal-hook) is installed into the agent's own hook
//! config (install.rs) and forwards each event over a named pipe (pipe.rs).
//! Events from a CLI running in one of our sessions drive its tab's status;
//! a permission request from one is shown in that session's Chat view. Nothing
//! is ever allowed without a click: no answer or a timeout hands the question
//! back to the CLI itself.

mod install;
pub(crate) mod pipe;
#[cfg(windows)]
mod win;

use std::path::PathBuf;

use serde::Serialize;
use tauri::AppHandle;

use install::Agent;

/// The relay the agents run; scripts/build-windows.ps1 builds and copies it.
pub fn relay_path() -> PathBuf {
    crate::platform::state_dir().join(if cfg!(windows) { "jarwo-terminal-hook.exe" } else { "jarwo-terminal-hook" })
}

fn home() -> Result<PathBuf, String> {
    crate::platform::home().ok_or_else(|| "Folder home tidak ditemukan".to_string())
}

fn now() -> u64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0)
}

pub fn start(app: AppHandle) {
    #[cfg(windows)]
    pipe::start(app);
    #[cfg(not(windows))]
    let _ = app;
}

fn agent(id: &str) -> Result<Agent, String> {
    Agent::from_id(id).ok_or_else(|| format!("Agen tidak dikenal: {id}"))
}

fn from_terminal(window: &tauri::WebviewWindow) -> Result<(), String> {
    if window.label() == crate::terminal::LABEL { Ok(()) } else { Err("Jendela ini tidak boleh memutuskan untuk agen".into()) }
}

/// The window has the request; the long wait for a click may begin.
#[tauri::command]
pub fn agent_hook_ack(window: tauri::WebviewWindow, request_id: String) -> Result<bool, String> {
    from_terminal(&window)?;
    Ok(pipe::acknowledge(&request_id))
}

/// Izinkan / Tolak in a session's Chat view. Anything but `allow` is a deny.
#[tauri::command]
pub fn agent_hook_answer(window: tauri::WebviewWindow, request_id: String, decision: String) -> Result<bool, String> {
    from_terminal(&window)?;
    Ok(pipe::answer(&request_id, &decision))
}

// ── Settings: MCP › Hook agen ───────────────────────────────────────────────

#[derive(Serialize)]
pub struct AgentRow {
    id: &'static str,
    name: &'static str,
    file: String,
    installed: bool,
    /// The config could not be read or parsed: nothing will be written.
    error: Option<String>,
}

#[derive(Serialize)]
pub struct Status {
    relay: String,
    relay_ready: bool,
    agents: Vec<AgentRow>,
}

pub fn status() -> Result<Status, String> {
    let home = home()?;
    let agents = [Agent::Claude, Agent::Codex]
        .into_iter()
        .map(|a| {
            let state = install::status(a, &home);
            AgentRow {
                id: a.id(),
                name: a.name(),
                file: a.file(std::path::Path::new("~")).display().to_string().replace('\\', "/"),
                installed: *state.as_ref().unwrap_or(&false),
                error: state.err(),
            }
        })
        .collect();
    let relay = relay_path();
    Ok(Status { relay_ready: relay.is_file(), relay: relay.display().to_string(), agents })
}

/// The diff the owner reviews before Pasang / Lepas. Nothing is written.
pub fn preview(agent_id: &str, install: bool) -> Result<install::Plan, String> {
    let agent = agent(agent_id)?;
    if install && !relay_path().is_file() {
        return Err(format!("Relay belum ada di {} — jalankan scripts/build-windows.ps1 dulu.", relay_path().display()));
    }
    install::preview(agent, &home()?, &relay_path().to_string_lossy(), install, now())
}

/// Writes exactly what was previewed (`fingerprint`), after a backup.
/// Returns the backup's path ("" when there was no file).
pub fn apply(agent_id: &str, install: bool, fingerprint: &str) -> Result<String, String> {
    let agent = agent(agent_id)?;
    install::apply(agent, &home()?, &relay_path().to_string_lossy(), install, fingerprint, now())
}
