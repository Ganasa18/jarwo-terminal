//! Putting the design tools into the agents' own MCP config — through each
//! CLI's `mcp add` / `mcp remove`, the way the owner would type it, not by
//! editing their config files, where the CLI can do it. Two exceptions:
//! OpenCode has `mcp add` but no remove, so removing takes its entry out of
//! the config (keeping the rest as written); Pi has no MCP, so an extension
//! (pi_bridge.ts) brings the same server in. The MCP view shows what will be
//! done before it runs. Whether it is installed is read from what was written.

use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use serde::Serialize;

use super::scan;

pub const NAME: &str = "jarwo-terminal";
/// The extension for Pi; the relay's path goes in its place.
const PI_BRIDGE: &str = include_str!("pi_bridge.ts");

#[derive(Serialize)]
pub struct Target {
    pub agent: &'static str,
    pub name: &'static str,
    /// The CLI is on this PC.
    pub found: bool,
    pub installed: bool,
    /// Where the CLI keeps it, as shown.
    pub config: &'static str,
    pub add: String,
    pub remove: String,
}

#[derive(Serialize)]
pub struct Status {
    /// jarwo-terminal-hook.exe is where the config will point.
    pub relay: bool,
    pub relay_path: String,
    pub targets: Vec<Target>,
}

fn relay() -> PathBuf {
    crate::domains::agent::hooks::relay_path()
}

fn add_args(agent: &str) -> Vec<String> {
    let relay = relay().display().to_string();
    match agent {
        "claude" => vec!["mcp".into(), "add".into(), "--scope".into(), "user".into(), NAME.into(), "--".into(), relay, "mcp-design".into()],
        _ => vec!["mcp".into(), "add".into(), NAME.into(), "--".into(), relay, "mcp-design".into()],
    }
}

fn remove_args(agent: &str) -> Vec<String> {
    remove_named(agent, NAME)
}

fn remove_named(agent: &str, name: &str) -> Vec<String> {
    match agent {
        "claude" => vec!["mcp".into(), "remove".into(), "--scope".into(), "user".into(), name.into()],
        _ => vec!["mcp".into(), "remove".into(), name.into()],
    }
}

/// OpenCode's global config, as it is on disk (it takes either name).
pub(super) fn opencode_config() -> Option<PathBuf> {
    let home = crate::infra::platform::home()?;
    let dir = std::env::var_os("XDG_CONFIG_HOME").map(PathBuf::from).unwrap_or_else(|| home.join(".config")).join("opencode");
    ["opencode.json", "opencode.jsonc"].iter().map(|n| dir.join(n)).find(|p| p.is_file())
}

fn pi_extension() -> Option<PathBuf> {
    let dir = std::env::var_os("PI_CODING_AGENT_DIR").map(PathBuf::from).or_else(|| Some(crate::infra::platform::home()?.join(".pi").join("agent")))?;
    Some(dir.join("extensions").join(format!("{NAME}.ts")))
}

fn shown(agent: &str, args: &[String]) -> String {
    let quoted: Vec<String> = args.iter().map(|a| if a.contains(' ') { format!("\"{a}\"") } else { a.clone() }).collect();
    format!("{agent} {}", quoted.join(" "))
}

fn installed(agent: &str) -> bool {
    installed_named(agent, NAME)
}

pub fn installed_named(agent: &str, name: &str) -> bool {
    let Some(home) = crate::infra::platform::home() else { return false };
    match agent {
        "opencode" => opencode_config().and_then(|p| std::fs::read_to_string(p).ok()).is_some_and(|t| t.contains(&format!("\"{name}\""))),
        "pi" => pi_extension().is_some_and(|p| p.is_file()),
        "claude" => std::fs::read(home.join(".claude.json"))
            .ok()
            .and_then(|b| serde_json::from_slice::<serde_json::Value>(&b).ok())
            .is_some_and(|v| v["mcpServers"].get(name).is_some()),
        _ => std::fs::read_to_string(home.join(".codex").join("config.toml"))
            .is_ok_and(|t| t.contains(&format!("[mcp_servers.{name}]")) || t.contains(&format!("[mcp_servers.\"{name}\"]"))),
    }
}

pub fn status() -> Status {
    let targets = [
        ("claude", "Claude Code", "~/.claude.json"),
        ("codex", "Codex", "~/.codex/config.toml"),
        ("opencode", "OpenCode", "~/.config/opencode/opencode.json"),
        ("pi", "Pi", "~/.pi/agent/extensions/jarwo-terminal.ts"),
    ]
    .into_iter()
    .map(|(agent, name, config)| Target {
        agent,
        name,
        found: scan::cached(agent).is_some_and(|p| p.found),
        installed: installed(agent),
        config,
        add: match agent {
            "pi" => format!("Tulis extension ke {config}"),
            _ => shown(agent, &add_args(agent)),
        },
        remove: match agent {
            "pi" => format!("Hapus {config}"),
            "opencode" => format!("Hapus \"{NAME}\" dari {config}"),
            _ => shown(agent, &remove_args(agent)),
        },
    })
    .collect();
    Status { relay: relay().is_file(), relay_path: relay().display().to_string(), targets }
}

/// Installs or removes, each agent its own way.
pub fn set(agent: &str, on: bool) -> Result<Status, String> {
    if !["claude", "codex", "opencode", "pi"].contains(&agent) {
        return Err("hanya Claude Code, Codex, OpenCode, dan Pi".into());
    }
    if on && !relay().is_file() {
        return Err("jarwo-terminal-hook.exe belum ada — jalankan scripts/build-windows.ps1 dulu".into());
    }
    let profile = scan::cached(agent).filter(|p| p.found).ok_or("CLI ini tidak ditemukan di PC")?;
    if on {
        // An entry under the old name would give the agent every tool twice.
        remove_legacy_mcp();
    }
    match (agent, on) {
        ("pi", true) => write_pi_extension()?,
        ("pi", false) => {
            remove_legacy_pi();
            if let Some(path) = pi_extension() {
                std::fs::remove_file(path).map_err(|e| e.to_string())?;
            }
        }
        ("opencode", false) => remove_from_opencode(NAME)?,
        // Its `mcp add` replaces an entry of the same name.
        ("opencode", true) => run(&profile.path, &add_args(agent))?,
        _ => {
            if on && installed(agent) {
                // Replaced, so the path follows Buddy's current relay.
                let _ = run(&profile.path, &remove_args(agent));
            }
            run(&profile.path, &if on { add_args(agent) } else { remove_args(agent) })?;
        }
    }
    Ok(status())
}

/// Another server's entry (a plugin's) put into an agent; one of the same name is replaced.
pub fn add_entry(agent: &str, name: &str, args: &[String]) -> Result<(), String> {
    let profile = scan::cached(agent).filter(|p| p.found).ok_or("CLI ini tidak ditemukan di PC")?;
    if installed_named(agent, name) {
        remove_entry(agent, name)?;
    }
    run(&profile.path, args)
}

pub fn remove_entry(agent: &str, name: &str) -> Result<(), String> {
    if agent == "opencode" {
        return remove_from_opencode(name);
    }
    let profile = scan::cached(agent).filter(|p| p.found).ok_or("CLI ini tidak ditemukan di PC")?;
    run(&profile.path, &remove_named(agent, name))
}

/// The name the design tools had before they were jarwo-terminal. Left beside
/// the new entry, every agent gets each tool twice.
const LEGACY_NAME: &str = "jarwo-desain";

/// Takes the old-named entry out of each agent that has it, each its own way
/// (the CLI's `mcp remove`, OpenCode's config); the agents cleaned.
pub fn remove_legacy_mcp() -> Vec<&'static str> {
    let mut cleaned = Vec::new();
    for agent in ["claude", "codex", "opencode"] {
        if !installed_named(agent, LEGACY_NAME) {
            continue;
        }
        let done = match agent {
            "opencode" => opencode_config()
                .and_then(|path| {
                    let text = std::fs::read_to_string(&path).ok()?;
                    let next = without_entry(&text, LEGACY_NAME)?;
                    write_backed_up(&path, &text, &next).ok()
                })
                .is_some(),
            _ => scan::cached(agent).filter(|p| p.found).is_some_and(|p| run(&p.path, &remove_named(agent, LEGACY_NAME)).is_ok()),
        };
        if done {
            cleaned.push(agent);
        }
    }
    cleaned
}

/// Names the Pi bridge had before it was jarwo-terminal.ts. Left beside the
/// new one, every tool is registered twice and Pi refuses the extension.
const LEGACY_PI: &[&str] = &["jarwo-desain.ts"];
/// How a bridge Jarwo wrote starts: only those are removed.
const PI_BRIDGE_HEAD: &str = "// Jarwo Buddy's design tools in Pi";

/// Removes bridges left under an old name (only files Jarwo wrote); the names removed.
pub fn remove_legacy_pi() -> Vec<String> {
    let Some(dir) = pi_extension().and_then(|p| p.parent().map(Path::to_path_buf)) else { return Vec::new() };
    LEGACY_PI
        .iter()
        .map(|name| dir.join(name))
        .filter(|path| std::fs::read_to_string(path).is_ok_and(|t| t.starts_with(PI_BRIDGE_HEAD)))
        .filter(|path| std::fs::remove_file(path).is_ok())
        .map(|path| path.display().to_string())
        .collect()
}

fn write_pi_extension() -> Result<(), String> {
    remove_legacy_pi();
    let path = pi_extension().ok_or("folder Pi tidak ditemukan")?;
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    // Inside a JS string: the path's backslashes and quotes escaped.
    let relay = serde_json::to_string(&relay().display().to_string()).map_err(|e| e.to_string())?;
    std::fs::write(path, PI_BRIDGE.replace("\"__JARWO_RELAY__\"", &relay)).map_err(|e| e.to_string())
}

fn remove_from_opencode(name: &str) -> Result<(), String> {
    let path = opencode_config().ok_or("config OpenCode tidak ditemukan")?;
    let text = std::fs::read_to_string(&path).map_err(|e| e.to_string())?;
    let Some(next) = without_entry(&text, name) else { return Ok(()) };
    write_backed_up(&path, &text, &next)
}

pub(super) fn write_backed_up(path: &Path, before: &str, after: &str) -> Result<(), String> {
    std::fs::write(path.with_extension("json.jarwo-bak"), before).map_err(|e| e.to_string())?;
    std::fs::write(path, after).map_err(|e| e.to_string())
}

/// JSON or JSONC without `"name": { ... }` and its comma; everything else,
/// comments and order included, stays as written. None: it is not there.
pub(super) fn without_entry(text: &str, name: &str) -> Option<String> {
    let bytes = text.as_bytes();
    let quoted = format!("\"{name}\"");
    let start = text.find(&quoted)?;
    let mut i = start + quoted.len();
    while bytes.get(i)?.is_ascii_whitespace() || *bytes.get(i)? == b':' {
        i += 1;
    }
    if *bytes.get(i)? != b'{' {
        return None;
    }
    let (mut depth, mut in_string, mut escaped) = (0usize, false, false);
    let end = loop {
        let c = *bytes.get(i)?;
        if in_string {
            match c {
                _ if escaped => escaped = false,
                b'\\' => escaped = true,
                b'"' => in_string = false,
                _ => {}
            }
        } else if c == b'"' {
            in_string = true;
        } else if c == b'{' {
            depth += 1;
        } else if c == b'}' {
            depth -= 1;
            if depth == 0 {
                break i + 1;
            }
        }
        i += 1;
    };
    let after = text[end..].trim_start();
    if let Some(rest) = after.strip_prefix(',') {
        // Followed by another: its comma goes with it.
        return Some(format!("{}{}", text[..start].trim_end_matches([' ', '\t']), rest.trim_start()));
    }
    // The last one: the comma before it goes, if any.
    let head = text[..start].trim_end();
    let head = head.strip_suffix(',').unwrap_or(head);
    Some(format!("{head}{}", &text[end..]))
}

fn run(program: &Path, args: &[String]) -> Result<(), String> {
    run_for(program, args, Duration::from_secs(30)).map(drop)
}

/// Runs a CLI for at most `limit`; its stdout, or what it said went wrong.
pub(super) fn run_for(program: &Path, args: &[String], limit: Duration) -> Result<String, String> {
    let mut child = crate::domains::agent::host::command(program, args).spawn().map_err(|e| e.to_string())?;
    drop(child.stdin.take());
    let started = Instant::now();
    while child.try_wait().map_err(|e| e.to_string())?.is_none() {
        if started.elapsed() > limit {
            let _ = child.kill();
            return Err(format!("CLI tidak selesai dalam {} detik", limit.as_secs()));
        }
        std::thread::sleep(Duration::from_millis(50));
    }
    let out = child.wait_with_output().map_err(|e| e.to_string())?;
    if out.status.success() {
        Ok(String::from_utf8_lossy(&out.stdout).into_owned())
    } else {
        let err = String::from_utf8_lossy(&out.stderr);
        let msg = if err.trim().is_empty() { String::from_utf8_lossy(&out.stdout).to_string() } else { err.to_string() };
        Err(msg.trim().chars().take(400).collect())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_old_bridges_jarwo_wrote_are_removed() {
        let dir = std::env::temp_dir().join(format!("jarwo-pi-{}", std::process::id()));
        let ext = dir.join("extensions");
        std::fs::create_dir_all(&ext).unwrap();
        std::env::set_var("PI_CODING_AGENT_DIR", &dir);
        std::fs::write(ext.join("jarwo-desain.ts"), format!("{PI_BRIDGE_HEAD} in Pi\n")).unwrap();
        assert_eq!(remove_legacy_pi().len(), 1);
        assert!(!ext.join("jarwo-desain.ts").exists());
        // A file of the owner's under that name stays.
        std::fs::write(ext.join("jarwo-desain.ts"), "// my own extension\n").unwrap();
        assert!(remove_legacy_pi().is_empty());
        assert!(ext.join("jarwo-desain.ts").exists());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn taking_an_entry_out_keeps_the_rest_as_written() {
        let only = "{\n  // mine\n  \"theme\": \"x\",\n  \"mcp\": {\n    \"jarwo-terminal\": { \"command\": [\"a}b\"] }\n  }\n}\n";
        let out = without_entry(only, NAME).unwrap();
        assert!(out.contains("// mine") && !out.contains(NAME), "{out}");
        let first = "{\"mcp\":{\"jarwo-terminal\":{\"x\":1},\"other\":{\"y\":2}}}";
        assert_eq!(without_entry(first, NAME).unwrap(), "{\"mcp\":{\"other\":{\"y\":2}}}");
        let last = "{\"mcp\":{\"other\":{\"y\":2},\"jarwo-terminal\":{\"x\":1}}}";
        assert_eq!(without_entry(last, NAME).unwrap(), "{\"mcp\":{\"other\":{\"y\":2}}}");
        assert!(without_entry("{}", NAME).is_none());
    }
}
