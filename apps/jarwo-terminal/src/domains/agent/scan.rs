//! Which agent CLIs this PC has: on PATH (npm globals, ~\.local\bin, …) and
//! in every nvm-windows version, each with its version, runtime and whether
//! it is logged in (a file exists — never read). The owner's choices (which
//! ones show in "Sesi baru", extra CLIs) are kept in terminal-agents.json.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, Instant, SystemTime};

use serde::{Deserialize, Serialize};

use crate::domains::session::adapters::{Adapter, ADAPTERS, GENERIC, Transcripts};

#[derive(Serialize, Clone)]
pub struct Login {
    /// "ok", "missing" or "unchecked".
    pub state: &'static str,
    pub label: String,
}

#[derive(Serialize, Clone)]
pub struct Profile {
    pub id: String,
    pub name: String,
    pub short: String,
    pub color: String,
    /// "known" (an adapter) or "generic" (a plain tab).
    pub kind: &'static str,
    /// Where it was found, shortened for display.
    pub command: String,
    #[serde(skip)]
    pub path: PathBuf,
    pub version: String,
    pub runtime: String,
    pub nvm: bool,
    /// The nvm folder put first on this session's PATH.
    #[serde(skip)]
    pub node_dir: Option<PathBuf>,
    pub login: Login,
    pub transcript: bool,
    pub enabled: bool,
    pub found: bool,
    pub shell: bool,
}

#[derive(Serialize, Deserialize, Default)]
pub struct Prefs {
    #[serde(default)]
    pub disabled: Vec<String>,
    #[serde(default)]
    pub custom: Vec<Custom>,
}

#[derive(Serialize, Deserialize, Clone)]
pub struct Custom {
    pub id: String,
    pub name: String,
    pub path: String,
}

fn prefs_path() -> PathBuf {
    crate::infra::platform::config_dir().join("terminal-agents.json")
}

pub fn prefs() -> Prefs {
    std::fs::read(prefs_path()).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default()
}

pub fn save_prefs(prefs: &Prefs) -> Result<(), String> {
    let path = prefs_path();
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    let bytes = serde_json::to_vec_pretty(prefs).map_err(|e| e.to_string())?;
    crate::infra::platform::atomic_write(&path, &bytes, "terminal-agents")
}

/// The last scan, so a session can be started without scanning again.
static LAST: Mutex<Vec<Profile>> = Mutex::new(Vec::new());

pub fn cached(id: &str) -> Option<Profile> {
    LAST.lock().unwrap().iter().find(|p| p.id == id).cloned()
}

pub fn all_cached() -> Vec<Profile> {
    LAST.lock().unwrap().clone()
}

pub fn scan() -> Vec<Profile> {
    let home = crate::infra::platform::home();
    let prefs = prefs();
    let system_node = node_version(Path::new("node"));
    let mut found: Vec<Profile> = Vec::new();

    for adapter in ADAPTERS {
        let path = adapter.exe.iter().find_map(|exe| locate(exe));
        match path {
            Some(path) => {
                let runtime = if is_script(&path) { system_node.as_deref().map(|v| format!("node {v} · sistem")).unwrap_or_else(|| "node".into()) } else { "native".into() };
                found.push(known(adapter, adapter.id.to_string(), path, runtime, None, home.as_deref()));
            }
            None => found.push(missing(adapter)),
        }
    }
    // Every nvm version that has its own copy of a CLI is a profile of its own.
    for (version, dir) in nvm_versions() {
        for adapter in ADAPTERS.iter().filter(|a| !a.shell) {
            let Some(path) = adapter.exe.iter().map(|exe| dir.join(format!("{exe}.cmd"))).find(|p| p.is_file()) else { continue };
            if found.iter().any(|p| same_file(&p.path, &path)) {
                continue;
            }
            let id = format!("{}@{version}", adapter.id);
            found.push(known(adapter, id, path, format!("node {version}"), Some(dir.clone()), home.as_deref()));
        }
    }
    for (exe, name) in GENERIC {
        if let Some(path) = locate(exe) {
            found.push(generic(exe, name, path));
        }
    }
    for custom in &prefs.custom {
        let path = PathBuf::from(&custom.path);
        let path = if path.is_file() { Some(path) } else { locate(&custom.path) };
        let mut p = generic(&custom.id, &custom.name, path.clone().unwrap_or_default());
        p.found = path.is_some();
        found.push(p);
    }

    fill_versions(&mut found);
    for p in &mut found {
        p.enabled = p.found && !prefs.disabled.contains(&p.id);
    }
    *LAST.lock().unwrap() = found.clone();
    found
}

fn known(a: &Adapter, id: String, path: PathBuf, runtime: String, node_dir: Option<PathBuf>, home: Option<&Path>) -> Profile {
    Profile {
        id,
        name: a.name.into(),
        short: a.short.into(),
        color: a.color.into(),
        kind: "known",
        command: display_path(&path),
        nvm: node_dir.is_some(),
        node_dir,
        path,
        version: String::new(),
        runtime,
        login: login(a, home),
        transcript: matches!(a.transcripts, Transcripts::Jsonl(_)),
        enabled: true,
        found: true,
        shell: a.shell,
    }
}

fn missing(a: &Adapter) -> Profile {
    Profile {
        id: a.id.into(), name: a.name.into(), short: a.short.into(), color: "#555560".into(), kind: "known",
        command: "—".into(), path: PathBuf::new(), version: "—".into(), runtime: "—".into(), nvm: false, node_dir: None,
        login: Login { state: "unchecked", label: "—".into() }, transcript: false, enabled: false, found: false, shell: a.shell,
    }
}

fn generic(id: &str, name: &str, path: PathBuf) -> Profile {
    let short: String = name.chars().filter(|c| c.is_alphanumeric()).take(2).collect::<String>().to_uppercase();
    Profile {
        id: id.into(), name: name.into(), short, color: "#7a7a86".into(), kind: "generic",
        command: display_path(&path), path, version: String::new(), runtime: "—".into(), nvm: false, node_dir: None,
        login: Login { state: "unchecked", label: "tidak diperiksa".into() }, transcript: false, enabled: true, found: true, shell: false,
    }
}

/// Only whether a credential file exists or an API key is set — the files
/// are never opened.
fn login(a: &Adapter, home: Option<&Path>) -> Login {
    if a.shell {
        return Login { state: "unchecked", label: "—".into() };
    }
    let file = home.is_some_and(|h| a.login_files.iter().any(|f| h.join(f).is_file()));
    if file {
        return Login { state: "ok", label: "login".into() };
    }
    if a.login_env.iter().any(|v| std::env::var_os(v).is_some_and(|x| !x.is_empty())) {
        return Login { state: "ok", label: "API key".into() };
    }
    Login { state: "missing", label: "belum login · buka untuk login".into() }
}

fn locate(name: &str) -> Option<PathBuf> {
    if let Some(found) = crate::domains::agent::host::find_on_path(name) {
        return Some(found);
    }
    // A process started at logon can miss the npm folder on PATH.
    let npm = std::env::var_os("APPDATA").map(|a| PathBuf::from(a).join("npm"))?;
    ["cmd", "exe"].iter().map(|ext| npm.join(format!("{name}.{ext}"))).find(|p| p.is_file())
}

fn is_script(path: &Path) -> bool {
    path.extension().is_some_and(|e| ["cmd", "bat", "ps1"].iter().any(|x| e.eq_ignore_ascii_case(x)))
}

fn same_file(a: &Path, b: &Path) -> bool {
    match (a.canonicalize(), b.canonicalize()) {
        (Ok(x), Ok(y)) => x == y,
        _ => a == b,
    }
}

/// nvm-windows keeps each Node version in `%NVM_HOME%\v<version>`, with that
/// version's global npm CLIs beside node.exe.
fn nvm_versions() -> Vec<(String, PathBuf)> {
    let roots = [
        std::env::var_os("NVM_HOME").map(PathBuf::from),
        std::env::var_os("APPDATA").map(|a| PathBuf::from(a).join("nvm")),
        std::env::var_os("LOCALAPPDATA").map(|a| PathBuf::from(a).join("nvm")),
    ];
    let Some(root) = roots.into_iter().flatten().find(|r| r.is_dir()) else { return Vec::new() };
    let mut out: Vec<(String, PathBuf)> = std::fs::read_dir(root)
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|e| {
            let name = e.file_name().to_string_lossy().to_string();
            let version = name.strip_prefix('v')?;
            (version.starts_with(|c: char| c.is_ascii_digit()) && e.path().join("node.exe").is_file()).then(|| (version.to_string(), e.path()))
        })
        .collect();
    out.sort();
    out
}

/// `C:\Users\x\AppData\Roaming\npm\codex.cmd` → `%APPDATA%\npm\codex.cmd`.
fn display_path(path: &Path) -> String {
    let text = path.display().to_string();
    for (var, label) in [("NVM_HOME", "%NVM_HOME%"), ("APPDATA", "%APPDATA%"), ("LOCALAPPDATA", "%LOCALAPPDATA%"), ("USERPROFILE", "~")] {
        if let Some(value) = std::env::var_os(var).map(|v| v.to_string_lossy().to_string()).filter(|v| !v.is_empty()) {
            if text.to_lowercase().starts_with(&value.to_lowercase()) {
                return format!("{label}{}", &text[value.len()..]);
            }
        }
    }
    text
}

// ── versions ────────────────────────────────────────────────────────────────

#[derive(Serialize, Deserialize, Default)]
struct VersionCache(HashMap<String, (u64, String)>);

fn cache_path() -> PathBuf {
    crate::infra::platform::state_dir().join("terminal").join("versions.json")
}

fn modified(path: &Path) -> u64 {
    path.metadata().and_then(|m| m.modified()).ok().and_then(|t| t.duration_since(SystemTime::UNIX_EPOCH).ok()).map(|d| d.as_secs()).unwrap_or(0)
}

/// `--version` for every profile not cached for its file's current date,
/// all at once (node CLIs take a second or two each).
fn fill_versions(profiles: &mut [Profile]) {
    let mut cache: VersionCache = std::fs::read(cache_path()).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default();
    let mut todo: Vec<(usize, PathBuf)> = Vec::new();
    for (i, p) in profiles.iter_mut().enumerate().filter(|(_, p)| p.found && p.version.is_empty()) {
        match cache.0.get(&p.path.display().to_string()) {
            Some((stamp, version)) if *stamp == modified(&p.path) => p.version = version.clone(),
            _ => todo.push((i, p.path.clone())),
        }
    }
    if todo.is_empty() {
        return;
    }
    let results: Vec<(usize, PathBuf, Option<String>)> = std::thread::scope(|s| {
        let handles: Vec<_> = todo.into_iter().map(|(i, path)| s.spawn(move || {
            let version = version_of(&path);
            (i, path, version)
        })).collect();
        handles.into_iter().filter_map(|h| h.join().ok()).collect()
    });
    for (i, path, version) in results {
        let version = version.unwrap_or_else(|| "?".into());
        cache.0.insert(path.display().to_string(), (modified(&path), version.clone()));
        profiles[i].version = version;
    }
    if let Some(dir) = cache_path().parent() {
        let _ = std::fs::create_dir_all(dir);
    }
    if let Ok(bytes) = serde_json::to_vec(&cache) {
        let _ = std::fs::write(cache_path(), bytes);
    }
}

fn version_of(path: &Path) -> Option<String> {
    let name = path.file_stem()?.to_string_lossy().to_lowercase();
    // Windows PowerShell has no --version (it would open a shell).
    if name == "powershell" {
        return Some("5.1".into());
    }
    let out = run(path, &["--version"], Duration::from_secs(6))?;
    pick_version(&out)
}

fn node_version(node: &Path) -> Option<String> {
    let path = if node.is_absolute() { node.to_path_buf() } else { crate::domains::agent::host::find_on_path("node")? };
    run(&path, &["--version"], Duration::from_secs(4)).and_then(|o| pick_version(&o))
}

/// The first word that looks like a version: "codex-cli 0.162.0" → 0.162.0,
/// "v22.11.0" → 22.11.0, "PowerShell 7.5.0" → 7.5.0.
pub fn pick_version(text: &str) -> Option<String> {
    text.split(|c: char| c.is_whitespace() || c == '(' || c == ')' || c == ',')
        .map(|w| w.trim_start_matches(['v', 'V']))
        .find(|w| w.contains('.') && w.starts_with(|c: char| c.is_ascii_digit()))
        .map(|w| w.trim_end_matches('.').to_string())
}

/// Runs a CLI briefly (no window), its stdout, or None after `limit`.
fn run(path: &Path, args: &[&str], limit: Duration) -> Option<String> {
    let args: Vec<String> = args.iter().map(|a| a.to_string()).collect();
    let mut cmd = crate::domains::agent::host::command(path, &args);
    cmd.stdin(std::process::Stdio::null());
    let mut child = cmd.spawn().ok()?;
    let started = Instant::now();
    loop {
        match child.try_wait() {
            Ok(Some(_)) => break,
            Ok(None) if started.elapsed() < limit => std::thread::sleep(Duration::from_millis(50)),
            _ => {
                let _ = child.kill();
                return None;
            }
        }
    }
    let out = child.wait_with_output().ok()?;
    let text = String::from_utf8_lossy(&out.stdout).to_string() + &String::from_utf8_lossy(&out.stderr);
    Some(text)
}

#[cfg(test)]
mod tests {
    use super::pick_version;

    #[test]
    fn versions_are_read_from_what_clis_print() {
        assert_eq!(pick_version("codex-cli 0.162.0").as_deref(), Some("0.162.0"));
        assert_eq!(pick_version("2.4.12 (Claude Code)").as_deref(), Some("2.4.12"));
        assert_eq!(pick_version("v22.11.0\r\n").as_deref(), Some("22.11.0"));
        assert_eq!(pick_version("PowerShell 7.5.0").as_deref(), Some("7.5.0"));
        assert_eq!(pick_version("no version here"), None);
    }
}
