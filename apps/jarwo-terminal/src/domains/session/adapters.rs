//! What Jarwo Terminal knows about each agent CLI: how it is called, where
//! its login and transcripts live, and how to resume it or hand it a first
//! message. Anything not listed here can still run as a plain terminal tab
//! (domains/agent/scan.rs: "CLI umum").

/// Where a CLI keeps its sessions, for the handoff transcript (domains/session/transcript.rs).
#[derive(Clone, Copy)]
pub enum Transcripts {
    /// JSONL files under this folder of the home directory; the session's
    /// file is the newest one that mentions its working folder.
    Jsonl(&'static str),
    /// Not readable (yet): the handoff uses the terminal's own scrollback.
    Screen,
}

/// How the first message of a session (a handoff) reaches the CLI.
#[derive(Clone, Copy)]
pub enum FirstPrompt {
    /// As the last positional argument (claude "…", codex "…", pi "…").
    Positional,
    /// After a flag (opencode --prompt "…", gemini -i "…").
    Flag(&'static str),
    /// Typed into the terminal once it is up.
    Typed,
}

pub struct Adapter {
    pub id: &'static str,
    pub name: &'static str,
    pub short: &'static str,
    pub color: &'static str,
    /// Executable names to look for, without extension.
    pub exe: &'static [&'static str],
    /// Files under the home directory whose presence means "logged in". Only
    /// their existence is checked; they are never read.
    pub login_files: &'static [&'static str],
    /// Environment variables that also count as a login (API keys).
    pub login_env: &'static [&'static str],
    /// Arguments that resume a given CLI session id ("{id}" is replaced).
    pub resume_id: &'static [&'static str],
    /// Arguments that continue the latest session in the folder.
    pub resume_last: &'static [&'static str],
    pub first_prompt: FirstPrompt,
    pub transcripts: Transcripts,
    /// A shell, not an agent: no login, no handoff target.
    pub shell: bool,
}

pub const ADAPTERS: &[Adapter] = &[
    Adapter {
        id: "claude", name: "Claude Code", short: "CC", color: "#d9775a", exe: &["claude"],
        login_files: &[".claude/.credentials.json"], login_env: &["ANTHROPIC_API_KEY"],
        resume_id: &["--resume", "{id}"], resume_last: &["--continue"],
        first_prompt: FirstPrompt::Positional, transcripts: Transcripts::Jsonl(".claude/projects"), shell: false,
    },
    Adapter {
        id: "codex", name: "Codex", short: "CX", color: "#e6e6ea", exe: &["codex"],
        login_files: &[".codex/auth.json"], login_env: &["OPENAI_API_KEY"],
        resume_id: &["resume", "{id}"], resume_last: &["resume", "--last"],
        first_prompt: FirstPrompt::Positional, transcripts: Transcripts::Jsonl(".codex/sessions"), shell: false,
    },
    Adapter {
        id: "opencode", name: "OpenCode", short: "OC", color: "#49b386", exe: &["opencode"],
        login_files: &[".local/share/opencode/auth.json"], login_env: &[],
        resume_id: &["--session", "{id}"], resume_last: &["--continue"],
        first_prompt: FirstPrompt::Flag("--prompt"), transcripts: Transcripts::Screen, shell: false,
    },
    Adapter {
        id: "pi", name: "Pi", short: "π", color: "#7b93f5", exe: &["pi"],
        login_files: &[".pi/agent/auth.json"], login_env: &["ANTHROPIC_API_KEY", "OPENAI_API_KEY"],
        resume_id: &["--session", "{id}"], resume_last: &["--continue"],
        first_prompt: FirstPrompt::Positional, transcripts: Transcripts::Jsonl(".pi/agent/sessions"), shell: false,
    },
    Adapter {
        id: "gemini", name: "Gemini CLI", short: "GM", color: "#4b8cf5", exe: &["gemini"],
        login_files: &[".gemini/oauth_creds.json"], login_env: &["GEMINI_API_KEY"],
        resume_id: &[], resume_last: &[],
        first_prompt: FirstPrompt::Flag("-i"), transcripts: Transcripts::Screen, shell: false,
    },
    Adapter {
        id: "cursor", name: "Cursor Agent", short: "CU", color: "#9a9aa6", exe: &["cursor-agent"],
        login_files: &[".cursor/cli-config.json"], login_env: &["CURSOR_API_KEY"],
        resume_id: &["--resume", "{id}"], resume_last: &[],
        first_prompt: FirstPrompt::Positional, transcripts: Transcripts::Screen, shell: false,
    },
    Adapter {
        id: "pwsh", name: "PowerShell", short: "PS", color: "#5b7fb8", exe: &["pwsh", "powershell"],
        login_files: &[], login_env: &[],
        resume_id: &[], resume_last: &[],
        first_prompt: FirstPrompt::Typed, transcripts: Transcripts::Screen, shell: true,
    },
];

/// Other CLIs worth offering when found on PATH; they run as plain tabs.
pub const GENERIC: &[(&str, &str)] = &[("aider", "aider"), ("amp", "Amp"), ("qwen", "Qwen Code"), ("goose", "Goose")];

pub fn find(id: &str) -> Option<&'static Adapter> {
    // Profiles of one CLI under several nvm versions are "opencode@20.18.1".
    let base = id.split('@').next().unwrap_or(id);
    ADAPTERS.iter().find(|a| a.id == base)
}

/// The arguments that start a session: resume, a first message, or nothing.
pub fn start_args(adapter: Option<&Adapter>, resume: Option<&Resume>, prompt: Option<&str>) -> Vec<String> {
    let Some(a) = adapter else { return Vec::new() };
    let mut args = Vec::new();
    match resume {
        Some(Resume::Id(id)) if !a.resume_id.is_empty() => args.extend(a.resume_id.iter().map(|x| x.replace("{id}", id))),
        Some(_) if !a.resume_last.is_empty() => args.extend(a.resume_last.iter().map(|x| x.to_string())),
        _ => {}
    }
    if let Some(text) = prompt {
        match a.first_prompt {
            FirstPrompt::Positional => args.push(text.to_string()),
            FirstPrompt::Flag(flag) => {
                args.push(flag.to_string());
                args.push(text.to_string());
            }
            FirstPrompt::Typed => {}
        }
    }
    args
}

pub enum Resume {
    Id(String),
    Last,
}

/// A first message only goes through argv when it cannot be misread by
/// cmd.exe (npm shims run under it): ours are built from fixed words and a
/// relative path, and this guards that they stay so.
pub fn safe_for_argv(text: &str) -> bool {
    !text.is_empty() && text.len() < 600 && !text.chars().any(|c| matches!(c, '"' | '%' | '^' | '&' | '|' | '<' | '>' | '!' | '\r' | '\n' | '`'))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn resume_by_id_wins_and_the_prompt_goes_where_the_cli_wants_it() {
        let claude = find("claude");
        assert_eq!(start_args(claude, Some(&Resume::Id("abc".into())), None), ["--resume", "abc"]);
        assert_eq!(start_args(find("opencode@20.18.1"), None, Some("baca x")), ["--prompt", "baca x"]);
        assert_eq!(start_args(find("codex"), Some(&Resume::Last), None), ["resume", "--last"]);
        assert!(start_args(find("pwsh"), None, Some("x")).is_empty());
        assert!(start_args(None, None, Some("x")).is_empty());
    }

    #[test]
    fn only_plain_prompts_go_through_argv() {
        assert!(safe_for_argv("Lanjutkan. Baca dulu .jarwo/handoff/2026-10-25-1214.md"));
        assert!(!safe_for_argv("a & del x"));
        assert!(!safe_for_argv("100%"));
        assert!(!safe_for_argv(""));
    }
}
