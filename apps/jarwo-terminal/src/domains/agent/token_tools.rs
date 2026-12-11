//! Setelan › Hemat token: two third-party tools that make the agents use
//! fewer tokens, each on or off for every agent CLI on this PC at once.
//! RTK (rtk-ai/rtk) shortens command output through a hook `rtk init` writes;
//! Ponytail (DietrichGebert/ponytail) is a plugin each CLI installs itself.
//! Whether one is on is read from what was written, never remembered.

use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::Duration;

use serde::Serialize;
use serde_json::{json, Value};

use super::{host, mcp_install, scan};

const AGENTS: [(&str, &str); 4] = [("claude", "Claude Code"), ("codex", "Codex"), ("opencode", "OpenCode"), ("pi", "Pi")];
const PONYTAIL_REPO: &str = "DietrichGebert/ponytail";
const PONYTAIL_PLUGIN: &str = "ponytail@ponytail";
const PONYTAIL_NPM: &str = "@dietrichgebert/ponytail";
const PONYTAIL_PI: &str = "git:github.com/DietrichGebert/ponytail";
const LEVELS: [&str; 3] = ["lite", "full", "ultra"];
/// Installing a plugin clones a repository.
const LIMIT: Duration = Duration::from_secs(180);

/// One change at a time: two would edit the same config files.
static BUSY: Mutex<()> = Mutex::new(());

#[derive(Serialize)]
pub struct AgentState {
    pub id: &'static str,
    pub name: &'static str,
    pub on: bool,
}

#[derive(Serialize)]
pub struct Tool {
    /// The tool can be turned on here (RTK: rtk.exe is on this PC).
    pub ready: bool,
    /// The agent CLIs on this PC.
    pub agents: Vec<AgentState>,
}

#[derive(Serialize)]
pub struct Status {
    pub rtk: Tool,
    pub ponytail: Tool,
    /// Tokens RTK says it saved (its own estimate).
    pub saved: u64,
    /// Ponytail's level for new sessions: lite, full or ultra ("off": set by hand).
    pub level: String,
    /// What went wrong in this change, per agent; the others still went through.
    pub errors: Vec<String>,
}

fn rtk_exe() -> Option<PathBuf> {
    host::find_on_path("rtk")
}

/// The CLIs on this PC, with where each is.
fn found() -> Vec<(&'static str, &'static str, PathBuf)> {
    if scan::all_cached().is_empty() {
        scan::scan();
    }
    AGENTS.iter().filter_map(|(id, name)| scan::cached(id).filter(|p| p.found).map(|p| (*id, *name, p.path))).collect()
}

pub fn status() -> Status {
    let clis = found();
    let home = crate::infra::platform::home().unwrap_or_default();
    let states = |has: fn(&str, &Path) -> bool| clis.iter().map(|(id, name, _)| AgentState { id, name, on: has(id, &home) }).collect();
    let rtk = rtk_exe();
    Status {
        saved: rtk.as_deref().and_then(saved).unwrap_or(0),
        rtk: Tool { ready: rtk.is_some(), agents: states(has_rtk) },
        ponytail: Tool { ready: !clis.is_empty(), agents: states(has_ponytail) },
        level: level_path().map(|p| read_level(&p)).unwrap_or_else(|| "full".into()),
        errors: Vec::new(),
    }
}

/// Turns a tool on or off in every CLI here. One CLI failing does not stop the rest.
pub fn set(tool: &str, on: bool) -> Result<Status, String> {
    let has: fn(&str, &Path) -> bool = match tool {
        "rtk" => has_rtk,
        "ponytail" => has_ponytail,
        _ => return Err(format!("alat tidak dikenal: {tool}")),
    };
    let _busy = BUSY.lock().unwrap_or_else(|e| e.into_inner());
    let home = crate::infra::platform::home().ok_or("Folder home tidak ditemukan")?;
    let mut errors = Vec::new();
    for (id, name, path) in found() {
        if has(id, &home) == on {
            continue;
        }
        let done = match tool {
            "rtk" => set_rtk(id, on),
            _ => set_ponytail(id, &path, on),
        };
        if let Err(e) = done {
            errors.push(format!("{name}: {e}"));
        } else if has(id, &home) != on {
            errors.push(format!("{name}: perintahnya selesai, tapi config-nya tidak berubah"));
        }
    }
    if tool == "ponytail" && on {
        // On, but told by hand to stay quiet: the switch means it speaks.
        if let Some(path) = level_path().filter(|p| read_level(p) == "off") {
            write_level(&path, "full")?;
        }
    }
    Ok(Status { errors, ..status() })
}

pub fn set_level(level: &str) -> Result<Status, String> {
    if !LEVELS.contains(&level) {
        return Err(format!("tingkat tidak dikenal: {level}"));
    }
    write_level(&level_path().ok_or("Folder home tidak ditemukan")?, level)?;
    Ok(status())
}

// ── RTK ─────────────────────────────────────────────────────────────────────

fn words(text: &str) -> Vec<String> {
    text.split(' ').map(String::from).collect()
}

/// `rtk init` for one agent. OpenCode's also sets up Claude Code, and Claude
/// Code's uninstall also takes OpenCode's plugin out: both are wanted here.
fn rtk_args(agent: &str, on: bool) -> Vec<String> {
    words(match (agent, on) {
        ("claude", true) => "init -g --auto-patch",
        ("codex", true) => "init -g --codex",
        ("opencode", true) => "init -g --opencode --auto-patch",
        ("pi", true) => "init -g --agent pi --auto-patch",
        ("codex", false) => "init -g --codex --uninstall",
        ("pi", false) => "init -g --agent pi --uninstall --auto-patch",
        _ => "init -g --uninstall --auto-patch",
    })
}

fn set_rtk(agent: &str, on: bool) -> Result<(), String> {
    let exe = rtk_exe().ok_or("RTK belum ada di PC ini")?;
    mcp_install::run_for(&exe, &rtk_args(agent, on), LIMIT).map(drop)
}

fn has_rtk(agent: &str, home: &Path) -> bool {
    let says = |path: PathBuf, text: &str| std::fs::read_to_string(path).is_ok_and(|t| t.contains(text));
    match agent {
        "claude" => says(home.join(".claude/settings.json"), "rtk hook claude"),
        "codex" => says(home.join(".codex/hooks.json"), "rtk hook codex"),
        "opencode" => home.join(".config/opencode/plugins/rtk.ts").is_file(),
        _ => home.join(".pi/agent/extensions/rtk.ts").is_file(),
    }
}

fn saved(exe: &Path) -> Option<u64> {
    let out = mcp_install::run_for(exe, &words("gain --format json"), Duration::from_secs(5)).ok()?;
    serde_json::from_str::<Value>(&out).ok()?["summary"]["total_saved"].as_u64()
}

// ── Ponytail ────────────────────────────────────────────────────────────────

/// The commands, in order. None: OpenCode has no command to remove a plugin.
fn ponytail_args(agent: &str, on: bool) -> Option<Vec<Vec<String>>> {
    let lines = match (agent, on) {
        ("claude", true) => vec![format!("plugin marketplace add {PONYTAIL_REPO}"), format!("plugin install {PONYTAIL_PLUGIN} --scope user")],
        ("claude", false) => vec![format!("plugin uninstall {PONYTAIL_PLUGIN} --scope user")],
        ("codex", true) => vec![format!("plugin marketplace add {PONYTAIL_REPO}"), format!("plugin add {PONYTAIL_PLUGIN}")],
        ("codex", false) => vec![format!("plugin remove {PONYTAIL_PLUGIN}")],
        ("opencode", true) => vec![format!("plugin {PONYTAIL_NPM} -g")],
        ("opencode", false) => return None,
        (_, true) => vec![format!("install {PONYTAIL_PI}")],
        (_, false) => vec![format!("remove {PONYTAIL_PI}")],
    };
    Some(lines.iter().map(|l| words(l)).collect())
}

fn set_ponytail(agent: &str, cli: &Path, on: bool) -> Result<(), String> {
    let Some(commands) = ponytail_args(agent, on) else {
        let path = mcp_install::opencode_config().ok_or("config OpenCode tidak ditemukan")?;
        let text = std::fs::read_to_string(&path).map_err(|e| e.to_string())?;
        let next = without_item(&text, PONYTAIL_NPM).ok_or("plugin-nya tidak ditemukan di config OpenCode")?;
        return mcp_install::write_backed_up(&path, &text, &next);
    };
    for args in commands {
        mcp_install::run_for(cli, &args, LIMIT)?;
    }
    Ok(())
}

fn has_ponytail(agent: &str, home: &Path) -> bool {
    let says = |path: PathBuf, text: &str| std::fs::read_to_string(path).is_ok_and(|t| t.to_lowercase().contains(text));
    match agent {
        "claude" => std::fs::read(home.join(".claude/plugins/installed_plugins.json"))
            .ok()
            .and_then(|b| serde_json::from_slice::<Value>(&b).ok())
            .is_some_and(|v| v["plugins"].get(PONYTAIL_PLUGIN).is_some()),
        "codex" => says(home.join(".codex/config.toml"), &format!("[plugins.\"{PONYTAIL_PLUGIN}\"]")),
        "opencode" => mcp_install::opencode_config().is_some_and(|p| says(p, &format!("\"{PONYTAIL_NPM}"))),
        _ => says(home.join(".pi/agent/settings.json"), "github.com/dietrichgebert/ponytail"),
    }
}

/// JSON or JSONC without the array's string that is `name` (or `name@version`)
/// and its comma; the rest stays as written. None: it is not there.
fn without_item(text: &str, name: &str) -> Option<String> {
    let start = text.find(&format!("\"{name}\"")).or_else(|| text.find(&format!("\"{name}@")))?;
    let end = start + 1 + text[start + 1..].find('"')? + 1;
    let after = text[end..].trim_start();
    if let Some(rest) = after.strip_prefix(',') {
        return Some(format!("{}{}", &text[..start], rest.trim_start()));
    }
    let head = text[..start].trim_end();
    match head.strip_suffix(',') {
        Some(head) => Some(format!("{head}{}", &text[end..])),
        None => Some(format!("{}{}", &text[..start], &text[end..])),
    }
}

/// Where Ponytail reads its default level (hooks/ponytail-config.js there).
fn level_path() -> Option<PathBuf> {
    let set = |var: &str| std::env::var_os(var).filter(|v| !v.is_empty()).map(PathBuf::from);
    let dir = match set("XDG_CONFIG_HOME") {
        Some(dir) => dir,
        None if cfg!(windows) => set("APPDATA")?,
        None => crate::infra::platform::home()?.join(".config"),
    };
    Some(dir.join("ponytail").join("config.json"))
}

fn read_level(path: &Path) -> String {
    let level = std::fs::read(path).ok().and_then(|b| serde_json::from_slice::<Value>(&b).ok()).and_then(|v| v["defaultMode"].as_str().map(str::to_lowercase));
    level.filter(|l| l == "off" || LEVELS.contains(&l.as_str())).unwrap_or_else(|| "full".into())
}

/// Sets the level, keeping what else is in the file.
fn write_level(path: &Path, level: &str) -> Result<(), String> {
    let mut config = match std::fs::read(path) {
        Ok(bytes) => serde_json::from_slice::<Value>(&bytes).ok().filter(Value::is_object).ok_or("config Ponytail tidak terbaca")?,
        Err(_) => json!({}),
    };
    config["defaultMode"] = json!(level);
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    let bytes = serde_json::to_vec_pretty(&config).map_err(|e| e.to_string())?;
    crate::infra::platform::atomic_write(path, &bytes, "ponytail")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn taking_a_plugin_out_keeps_the_rest_as_written() {
        let out = |t: &str| without_item(t, PONYTAIL_NPM);
        assert_eq!(out("{\"plugin\":[\"@dietrichgebert/ponytail\"]}").unwrap(), "{\"plugin\":[]}");
        assert_eq!(out("{\"plugin\":[\"a\", \"@dietrichgebert/ponytail@5.3.3\"] // x\n}").unwrap(), "{\"plugin\":[\"a\"] // x\n}");
        assert_eq!(out("{\"plugin\":[\"@dietrichgebert/ponytail\", \"b\"]}").unwrap(), "{\"plugin\":[\"b\"]}");
        // Another package whose name only starts the same is not it.
        assert!(out("{\"plugin\":[\"@dietrichgebert/ponytail-x\"]}").is_none());
    }

    #[test]
    fn the_level_is_set_without_losing_other_settings() {
        let dir = std::env::temp_dir().join(format!("jt-pony-{}", std::process::id()));
        let file = dir.join("ponytail").join("config.json");
        assert_eq!(read_level(&file), "full");
        write_level(&file, "ultra").unwrap();
        assert_eq!(read_level(&file), "ultra");
        std::fs::write(&file, "{\"defaultMode\":\"off\",\"band\":false}").unwrap();
        assert_eq!(read_level(&file), "off");
        write_level(&file, "lite").unwrap();
        assert!(std::fs::read_to_string(&file).unwrap().contains("\"band\": false"));
        // A file that cannot be read is the owner's to fix, not ours to replace.
        std::fs::write(&file, "{ broken").unwrap();
        assert!(write_level(&file, "lite").is_err());
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn on_is_read_from_the_agents_own_files() {
        let home = std::env::temp_dir().join(format!("jt-tok-{}", std::process::id()));
        for dir in [".claude/plugins", ".codex"] {
            std::fs::create_dir_all(home.join(dir)).unwrap();
        }
        assert!(!has_rtk("claude", &home) && !has_ponytail("claude", &home) && !has_ponytail("codex", &home));
        std::fs::write(home.join(".claude/settings.json"), "{\"command\":\"rtk hook claude\"}").unwrap();
        std::fs::write(home.join(".claude/plugins/installed_plugins.json"), "{\"plugins\":{\"ponytail@ponytail\":[]}}").unwrap();
        std::fs::write(home.join(".codex/config.toml"), "[plugins.\"ponytail@ponytail\"]\nenabled = true\n").unwrap();
        assert!(has_rtk("claude", &home) && has_ponytail("claude", &home) && has_ponytail("codex", &home));
        assert!(!has_rtk("codex", &home));
        let _ = std::fs::remove_dir_all(home);
    }

    #[test]
    fn unknown_tools_and_levels_are_refused() {
        assert!(set("nope", true).is_err());
        assert!(set_level("off").is_err());
    }
}
