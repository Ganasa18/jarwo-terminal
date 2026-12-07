//! Claude Code / Codex hooks (after Coucou's hooks, MIT — see
//! apps/jarwo-terminal-hook/NOTICE.md): installing jarwo-terminal-hook into
//! the agent's own hook config (domains/agent/hooks/install.rs). The relay forwards each event
//! over a named pipe (infra/hook_pipe); routes/hook handles what arrives.
//! Events from a CLI running in one of our sessions drive its tab's status;
//! a permission request from one is shown in that session's Chat view. Nothing
//! is ever allowed without a click: no answer or a timeout hands the question
//! back to the CLI itself.

mod install;

use std::path::PathBuf;

use serde::Serialize;

use install::Agent;

/// The relay the agents run; scripts/build-windows.ps1 builds and copies it.
pub fn relay_path() -> PathBuf {
    crate::infra::platform::state_dir().join(if cfg!(windows) { "jarwo-terminal-hook.exe" } else { "jarwo-terminal-hook" })
}

fn home() -> Result<PathBuf, String> {
    crate::infra::platform::home().ok_or_else(|| "Folder home tidak ditemukan".to_string())
}

fn now() -> u64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0)
}

fn agent(id: &str) -> Result<Agent, String> {
    Agent::from_id(id).ok_or_else(|| format!("Agen tidak dikenal: {id}"))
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
