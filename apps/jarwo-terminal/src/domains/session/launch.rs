//! Starting a CLI in a new session, resuming one, or starting the target of
//! a handoff with its first message.

use std::path::Path;
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use super::{adapters, sessions};
use super::adapters::{FirstPrompt, Resume};
use super::pty::{Pty, Spawn};
use super::sessions::SessionInfo;
use crate::helpers::time::now_ms;
use crate::domains::agent::{mcp_install, scan};
use crate::domains::agent::scan::Profile;
use crate::domains::plugin::hooks;
use crate::domains::workspace::projects;

pub struct Start {
    pub agent: String,
    pub cwd: String,
    pub title: Option<String>,
    pub cols: u16,
    pub rows: u16,
    pub resume: Option<Resume>,
    /// The first message (a handoff): argv when the CLI takes one, else typed.
    pub prompt: Option<String>,
    pub chain: Vec<String>,
    /// Resuming keeps the session's id (and its place in the sidebar).
    pub id: Option<String>,
}

static COUNTER: AtomicU32 = AtomicU32::new(0);

pub(crate) fn new_id() -> String {
    format!("t{:x}{:x}", now_ms(), COUNTER.fetch_add(1, Ordering::Relaxed))
}

fn profile(id: &str) -> Result<Profile, String> {
    scan::cached(id)
        .or_else(|| scan::scan().into_iter().find(|p| p.id == id))
        .filter(|p| p.found)
        .ok_or_else(|| format!("Agen {id} tidak ditemukan di PC ini — pindai ulang di Agen di host."))
}

pub fn start(s: Start) -> Result<SessionInfo, String> {
    start_with(s, &[])
}

/// `start` with arguments put before the CLI's own (a model and its effort,
/// pipeline/levels.rs). Not for a machine on the tailnet.
pub fn start_with(s: Start, extra: &[String]) -> Result<SessionInfo, String> {
    spawn_session(s, extra, false)
}

/// A card has its own persisted recovery policy. A second restart from the
/// CLI exit callback would race the ticker and escape that allowance.
pub(crate) fn start_managed(s: Start, extra: &[String]) -> Result<SessionInfo, String> {
    spawn_session(s, extra, true)
}

fn codex_session(id: &str) -> String {
    format!("mcp_servers.{}.env.JARWO_TERMINAL_SESSION={}", mcp_install::NAME, serde_json::json!(id))
}

fn spawn_session(mut s: Start, extra: &[String], managed: bool) -> Result<SessionInfo, String> {
    // Whatever form the folder came in (a saved session, a canonical path).
    s.cwd = crate::domains::workspace::files::plain_path(&s.cwd);
    // A machine on the tailnet: `tailscale ssh` instead of a CLI found here.
    let (profile, ssh_args) = match crate::domains::remote::tailnet::profile(&s.agent) {
        Some((p, args)) => (p, Some(args)),
        None if s.agent.starts_with(crate::domains::remote::tailnet::PREFIX) => return Err("Tailscale tidak ada di PC ini, atau nama mesinnya tidak sah.".into()),
        None => (profile(&s.agent)?, None),
    };
    let cwd = Path::new(&s.cwd);
    if !cwd.is_dir() {
        return Err(format!("Folder {} tidak ada", s.cwd));
    }
    let id = s.id.clone().unwrap_or_else(new_id);
    let mut env = vec![("JARWO_TERMINAL_SESSION".to_string(), id.clone()), ("TERM_PROGRAM".to_string(), "JarwoTerminal".to_string())];
    // Keys of MCP servers added in Setelan › MCP: their configs name only the variable.
    env.extend(crate::domains::agent::mcp_servers::session_env());
    // Plugins may stop an agent's start, add to its environment, or change its first message.
    if s.resume.is_none() && !profile.shell && ssh_args.is_none() {
        env.extend(hooks::launch(&profile.id, &s.cwd, &id, &profile.path.display().to_string())?);
        if let Some(text) = s.prompt.take() {
            s.prompt = Some(hooks::prompt(&profile.id, &id, &text, "launch")?);
        }
    }
    let env: Vec<(&str, String)> = env.iter().map(|(k, v)| (k.as_str(), v.clone())).collect();
    let adapter = (profile.kind == "known").then(|| adapters::find(&profile.id)).flatten();
    let (argv_prompt, typed_prompt) = match (&s.prompt, adapter.map(|a| a.first_prompt)) {
        (Some(p), Some(FirstPrompt::Positional | FirstPrompt::Flag(_))) if adapters::safe_for_argv(p) => (Some(p.as_str()), None),
        (Some(p), _) => (None, Some(p.clone())),
        _ => (None, None),
    };
    let args = ssh_args.unwrap_or_else(|| {
        let mut args = extra.to_vec();
        // Codex filters the environment of MCP children. Bind each launch,
        // including resume, without creating a server for users without it.
        if adapter.is_some_and(|a| a.id == "codex") && mcp_install::installed_named("codex", mcp_install::NAME) {
            args.extend(["-c".into(), codex_session(&id)]);
        }
        if cfg!(windows) && adapter.is_some_and(|a| a.id == "codex") {
            // On ConPTY, Codex can treat Enter after typing or a paste as part
            // of a paste burst. Jarwo already frames pastes and sends Enter separately.
            args.extend(["-c".to_string(), "tui.disable_paste_burst=true".to_string()]);
        }
        args.extend(adapters::start_args(adapter, s.resume.as_ref(), argv_prompt));
        args
    });

    // Output can arrive before the session is registered: held until then.
    let pending: Arc<Mutex<Option<Vec<u8>>>> = Arc::new(Mutex::new(Some(Vec::new())));
    let (out_id, out_pending) = (id.clone(), pending.clone());
    let exit_id = id.clone();
    // Codex that updated itself is started again (self_update.rs).
    let (exit_program, exit_cols, exit_rows) = (profile.path.clone(), s.cols, s.rows);
    let pty = Pty::spawn(
        Spawn { program: &profile.path, args: &args, cwd, node_dir: profile.node_dir.as_deref(), env: &env, cols: s.cols, rows: s.rows },
        move |bytes| {
            let mut held = out_pending.lock().unwrap();
            if let Some(buf) = held.as_mut() {
                buf.extend_from_slice(bytes);
                return;
            }
            drop(held);
            if let Some(live) = sessions::live(&out_id) {
                sessions::output(&out_id, &live, bytes);
            }
        },
        move |code| {
            sessions::exited(&exit_id, code);
            if !managed && !sessions::stopped_by_owner(&exit_id) {
                super::self_update::after_exit(&exit_id, &exit_program, exit_cols, exit_rows);
            }
        },
    )?;

    let previous = s.id.as_deref().and_then(sessions::get);
    let now = now_ms();
    let info = SessionInfo {
        managed,
        id: id.clone(),
        title: s.title.clone().or_else(|| previous.as_ref().map(|p| p.title.clone())).unwrap_or_else(|| format!("{} baru", profile.name)),
        agent: profile.id.clone(),
        workspace: projects::workspace_of(cwd),
        cwd: s.cwd.clone(),
        branch: projects::branch(cwd),
        state: "idle".into(),
        detail: if s.resume.is_some() { "dilanjutkan".into() } else if profile.nvm { profile.runtime.clone() } else { "baru dibuka".into() },
        started_ms: previous.as_ref().map(|p| p.started_ms).unwrap_or(now),
        last_ms: now,
        chain: if s.chain.is_empty() { vec![profile.id.clone()] } else { s.chain.clone() },
        turns: previous.as_ref().map(|p| p.turns).unwrap_or(0),
        alive: true,
        cli_session: match &s.resume {
            Some(Resume::Id(cli)) => Some(cli.clone()),
            _ => previous.as_ref().and_then(|p| p.cli_session.clone()),
        },
        transcript: previous.as_ref().and_then(|p| p.transcript.clone()),
        hooks_seen: false,
        named: s.title.is_some() || previous.as_ref().is_some_and(|p| p.named),
        model: previous.as_ref().map(|p| p.model.clone()).unwrap_or_default(),
        level: previous.as_ref().map(|p| p.level.clone()).unwrap_or_default(),
        effort: previous.as_ref().map(|p| p.effort.clone()).unwrap_or_default(),
    };
    let live = sessions::insert(info.clone(), pty);
    if let Some(early) = pending.lock().unwrap().take() {
        if !early.is_empty() {
            sessions::output(&id, &live, &early);
        }
    }
    if let Some(text) = typed_prompt {
        type_when_ready(id.clone(), text);
    }
    // Arguments are not logged: a handoff prompt is in them.
    let conpty = if crate::domains::session::pty::sideloaded() { "Microsoft (sideloaded)" } else { "Windows built-in" };
    tracing::info!(agent = %profile.id, program = %profile.path.display(), args = args.len(), cwd = %s.cwd, conpty, "Jarwo Terminal: session started");
    watch_blank(id.clone(), profile.id.clone());
    Ok(info)
}

/// A CLI that shows nothing for 10 s (owner 2026-10-25: Claude Code in a
/// folder on the P: SSHFS drive stayed blank): what it sent is logged, so
/// "slow", "stuck" and "only escape codes" can be told apart in Lihat log.
fn watch_blank(id: String, agent: String) {
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_secs(10));
        let Some((seq, text)) = sessions::snapshot(&id) else { return };
        if !crate::domains::session::transcript::strip_ansi(&text).trim().is_empty() {
            return;
        }
        let head: String = text.chars().take(300).collect();
        tracing::warn!(%agent, bytes = seq, head = ?head, "Jarwo Terminal: no visible output after 10 s");
    });
}

/// For CLIs that take no first message on the command line: typed once the
/// TUI has drawn and gone quiet for a moment (or after 8 s at most).
fn type_when_ready(id: String, text: String) {
    std::thread::spawn(move || {
        let started = now_ms();
        let mut last_seq = 0;
        let mut quiet_since = now_ms();
        loop {
            std::thread::sleep(Duration::from_millis(250));
            let Some((seq, _)) = sessions::snapshot(&id) else { return };
            if seq != last_seq {
                last_seq = seq;
                quiet_since = now_ms();
            }
            let quiet = now_ms() - quiet_since > 900;
            if (seq > 0 && quiet) || now_ms() - started > 8000 {
                break;
            }
        }
        if let Err(error) = submit_prompt(&id, &text) {
            tracing::warn!(%id, %error, "Initial prompt delivery failed");
        }
    });
}

/// A prompt Jarwo or a plugin sends to an agent (the owner's own go straight
/// to `submit_prompt`): plugins may change or stop it.
pub fn send_prompt(id: &str, text: &str, kind: &str) -> Result<(), String> {
    let agent = sessions::get(id).map(|s| s.agent).unwrap_or_default();
    submit_prompt(id, &hooks::prompt(&agent, id, text, kind)?)
}

/// A prompt typed into an agent's session, then made sure of: a CLI with
/// hooks reports UserPromptSubmit when it took the prompt. When it has not
/// (the Enter fell into the paste and the text stayed in the box, as pipeline
/// prompts did), Enter is pressed again, twice at most; in an empty box Enter
/// does nothing. CLIs without hooks cannot tell, so they get the one Enter.
pub fn submit_prompt(id: &str, text: &str) -> Result<(), String> {
    let live = sessions::live(id).ok_or("Sesi agen itu tidak berjalan.")?;
    let before = sessions::get(id).map(|s| s.turns).unwrap_or(0);
    sessions::asked(id);
    live.pty.submit(text)?;
    if is_command(text) {
        return Ok(());
    }
    let id = id.to_string();
    std::thread::spawn(move || confirm_submit(&id, before));
    Ok(())
}

/// A message the owner typed on the phone, pasted and submitted here in one
/// step: the phone no longer waits for the whole text to show on its screen
/// before Enter (a long one never did, it scrolled out of view). [paste]:
/// framed as a bracketed paste with its line breaks, else on one line.
pub fn submit_typed(id: &str, text: &str, paste: bool) -> Result<(), String> {
    let live = sessions::live(id).ok_or("Sesi agen itu tidak berjalan.")?;
    let before = sessions::get(id).map(|s| s.turns).unwrap_or(0);
    sessions::asked(id);
    live.pty.submit_typed(text, paste)?;
    if is_command(text) {
        return Ok(());
    }
    let id = id.to_string();
    std::thread::spawn(move || confirm_submit(&id, before));
    Ok(())
}

/// "/usage": the CLI runs it without starting a turn, and a second Enter
/// would choose something in the panel it opened.
fn is_command(text: &str) -> bool {
    let text = text.trim();
    let name = text.strip_prefix('/').and_then(|rest| rest.split_whitespace().next());
    !text.contains('\n') && name.is_some_and(|n| n.chars().all(|c| c.is_ascii_alphanumeric() || "-_:".contains(c)))
}

fn confirm_submit(id: &str, before: u32) {
    for attempt in 1..=2 {
        std::thread::sleep(Duration::from_millis(2500));
        let Some(info) = sessions::get(id) else { return };
        if !info.alive || !info.hooks_seen || info.turns > before || info.state == "ask" {
            return;
        }
        let Some(live) = sessions::live(id) else { return };
        tracing::info!(%id, attempt, "Prompt not taken yet: Enter again");
        if live.pty.write_keys(&["\r".to_string()]).is_err() {
            return;
        }
    }
}

/// Never let the CLI choose another conversation when reopening an old tab.
fn resume_target(info: &SessionInfo) -> Result<Resume, String> {
    let Some(adapter) = adapters::find(&info.agent).filter(|a| !a.resume_id.is_empty()) else {
        // Shells and CLIs without session selection retain their launch behavior.
        return Ok(Resume::Last);
    };
    let found = match adapter.transcripts {
        adapters::Transcripts::Jsonl(_) => super::handoff::jsonl_path(info)
            .and_then(|p| super::transcript::log_identity(&p, &info.cwd, adapter.id == "codex")),
        adapters::Transcripts::Screen if adapter.id == "opencode" => super::opencode::resume_id(info),
        _ => info.cli_session.clone(),
    };
    checked_resume(info.cli_session.as_deref(), found)
}

fn checked_resume(saved: Option<&str>, found: Option<String>) -> Result<Resume, String> {
    let id = found.filter(|id| {
        !id.is_empty() && id.len() <= 256 && !id.starts_with('-')
            && id.bytes().all(|c| c.is_ascii_alphanumeric() || matches!(c, b'-' | b'_'))
            && saved.filter(|s| !s.is_empty()).is_none_or(|expected| id == expected)
    }).ok_or("Identitas percakapan tidak dapat dipastikan. Gunakan handoff atau buka sesi baru.")?;
    Ok(Resume::Id(id))
}

#[test]
fn reopening_a_tab_requires_one_consistent_thread() {
    assert!(checked_resume(None, None).is_err());
    assert!(checked_resume(Some("old"), Some("new".into())).is_err());
    for invalid in ["", "--last", "session & cmd", "../other"] {
        assert!(checked_resume(None, Some(invalid.into())).is_err());
    }
    let target = checked_resume(None, Some("ses_123-45".into())).unwrap();
    assert_eq!(adapters::start_args(adapters::find("codex"), Some(&target), None), ["resume", "ses_123-45"]);
}

/// An orchestrator session that ended with Jarwo: the same conversation goes on
/// under the same id, with a new message. Its card keeps the recovery policy.
pub(crate) fn resume_managed(info: &SessionInfo, prompt: &str, extra: &[String]) -> Result<SessionInfo, String> {
    let target = match resume_target(info)? {
        Resume::Last => return Err("Agen ini tidak bisa membuka percakapan tertentu.".into()),
        id => id,
    };
    start_managed(Start {
        agent: info.agent.clone(),
        cwd: info.cwd.clone(),
        title: None,
        cols: 120,
        rows: 32,
        resume: Some(target),
        prompt: Some(prompt.into()),
        chain: info.chain.clone(),
        id: Some(info.id.clone()),
    }, extra)
}

pub fn resume(id: &str, cols: u16, rows: u16) -> Result<SessionInfo, String> {
    let info = sessions::get(id).ok_or("Sesi tidak ditemukan")?;
    if info.alive {
        return Ok(info);
    }
    let resume = resume_target(&info)?;
    start(Start {
        agent: info.agent.clone(),
        cwd: info.cwd.clone(),
        title: None,
        cols,
        rows,
        resume: Some(resume),
        prompt: None,
        chain: info.chain.clone(),
        id: Some(info.id.clone()),
    })
}

#[cfg(test)]
mod command_tests {
    use super::is_command;

    #[test]
    fn only_a_bare_command_goes_without_the_second_enter() {
        assert!(is_command("/usage") && is_command(" /mcp verbose ") && is_command("/plugin:skill"));
        assert!(!is_command("/home/me/a.txt is broken") && !is_command("fix /usage") && !is_command("/review\nand more") && !is_command("/"));
    }
}
