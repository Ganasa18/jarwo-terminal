//! Finding and starting the CLIs installed on this PC (git, node, claude,
//! codex, tailscale, …). Every argument passed here is ours, never the
//! owner's text.
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Agent {
    Claude,
    Codex,
    Pi,
}

impl Agent {
    fn command(self) -> &'static str {
        match self {
            Self::Claude => "claude",
            Self::Codex => "codex",
            Self::Pi => "pi",
        }
    }
}

pub struct Available {
    pub agent: Agent,
    pub path: String,
}

/// The agent CLIs on PATH.
pub fn detect() -> Vec<Available> {
    [Agent::Claude, Agent::Codex, Agent::Pi]
        .into_iter()
        .filter_map(|agent| find_on_path(agent.command()).map(|p| Available { agent, path: p.display().to_string() }))
        .collect()
}

pub(crate) fn find_on_path(name: &str) -> Option<PathBuf> {
    let exts: Vec<String> = if cfg!(windows) {
        std::env::var("PATHEXT")
            .unwrap_or_else(|_| ".EXE;.CMD;.BAT".into())
            .split(';')
            .map(|e| e.to_ascii_lowercase())
            .collect()
    } else {
        vec![String::new()]
    };
    let mut dirs: Vec<PathBuf> = std::env::var_os("PATH").map(|p| std::env::split_paths(&p).collect()).unwrap_or_default();
    // Claude Code's native installer puts it here; not always on PATH for
    // a process started at logon.
    if let Some(home) = crate::infra::platform::home() {
        dirs.push(home.join(".local").join("bin"));
    }
    for dir in dirs {
        for ext in &exts {
            let candidate = dir.join(format!("{name}{ext}"));
            #[cfg(unix)]
            let executable = {
                use std::os::unix::fs::PermissionsExt;
                candidate.metadata().is_ok_and(|meta| meta.permissions().mode() & 0o111 != 0)
            };
            #[cfg(not(unix))]
            let executable = true;
            if candidate.is_file() && executable {
                return Some(candidate);
            }
        }
    }
    None
}

/// Builds the process for `program` with fixed arguments. `.cmd`/`.bat`
/// shims go through cmd.exe, which is safe here only because every argument
/// is ours.
pub(crate) fn command(program: &Path, args: &[String]) -> Command {
    let is_script = program
        .extension()
        .is_some_and(|e| e.eq_ignore_ascii_case("cmd") || e.eq_ignore_ascii_case("bat"));
    let mut cmd = if is_script {
        let mut c = Command::new("cmd.exe");
        c.arg("/d").arg("/c").arg(program).args(args);
        c
    } else {
        let mut c = Command::new(program);
        c.args(args);
        c
    };
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        cmd.process_group(0);
    }
    if let Some(home) = crate::infra::platform::home() {
        cmd.current_dir(home);
    }
    cmd.stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped());
    cmd
}
