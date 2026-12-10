//! Workspaces (project folders the owner works in), the explorer's folder
//! listing, and git: the branch and which files changed.
//!
//! A workspace can be a parent folder holding several repos (`repos`): one
//! agent session there works across all of them, and each repo is still
//! listed under it with its branch. `saved()` is the list without asking git
//! (guards call it often); `workspaces()` adds each folder's branch.

use std::path::{Path, PathBuf};
use std::time::Duration;

use serde::{Deserialize, Serialize};

#[derive(Serialize, Deserialize, Clone)]
pub struct Workspace {
    pub name: String,
    pub path: String,
    #[serde(default)]
    pub branch: String,
    /// A parent folder: the repos in it the owner kept (empty: the folder is one project).
    #[serde(default)]
    pub repos: Vec<Repo>,
}

/// A repo inside a parent folder.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct Repo {
    /// Its folder's name, relative to the parent.
    pub name: String,
    pub path: String,
    #[serde(default)]
    pub branch: String,
}

fn store_path() -> PathBuf {
    crate::infra::platform::config_dir().join("terminal-workspaces.json")
}

/// The saved workspaces as saved: no git asked (the path guards use it).
pub fn saved() -> Vec<Workspace> {
    let saved: Option<Vec<Workspace>> = std::fs::read(store_path()).ok().and_then(|b| serde_json::from_slice(&b).ok());
    let list = saved.unwrap_or_default();
    let mut seen: Vec<String> = Vec::new();
    list.into_iter()
        .map(|mut w| {
            // Saved long ago as \\?\D:\Dev: the same folder, in the form agents can use.
            w.path = crate::domains::workspace::files::plain_path(&w.path);
            w.repos.retain(|r| Path::new(&r.path).is_dir());
            w
        })
        .filter(|w| {
            let key = w.path.to_lowercase();
            let fresh = !seen.contains(&key);
            seen.push(key);
            fresh && Path::new(&w.path).is_dir()
        })
        .collect()
}

/// The saved workspaces with each folder's branch (a parent's repos too).
pub fn workspaces() -> Vec<Workspace> {
    saved()
        .into_iter()
        .map(|mut w| {
            w.branch = if w.repos.is_empty() { branch(Path::new(&w.path)) } else { String::new() };
            for r in w.repos.iter_mut() {
                r.branch = branch(Path::new(&r.path));
            }
            w
        })
        .collect()
}

/// A listed folder: a workspace, or a repo of a parent folder.
pub fn is_listed(path: &str) -> bool {
    saved().iter().any(|w| w.path.eq_ignore_ascii_case(path) || w.repos.iter().any(|r| r.path.eq_ignore_ascii_case(path)))
}

pub fn add(path: &Path) -> Result<Vec<Workspace>, String> {
    add_with(path, Vec::new())
}

/// A parent folder with the repos in it the owner kept (`names`, relative).
pub fn add_parent(path: &Path, names: &[String]) -> Result<Vec<Workspace>, String> {
    let repos = names
        .iter()
        .filter(|n| !n.is_empty() && !n.contains(['/', '\\']) && !n.contains(".."))
        .map(|n| Repo { name: n.clone(), path: crate::domains::workspace::files::plain_path(&path.join(n).display().to_string()), branch: String::new() })
        .filter(|r| Path::new(&r.path).join(".git").exists())
        .collect::<Vec<_>>();
    if repos.is_empty() {
        return Err("Pilih setidaknya satu repo".into());
    }
    add_with(path, repos)
}

/// Each chosen repo of a folder as a workspace of its own.
pub fn add_each(path: &Path, names: &[String]) -> Result<Vec<Workspace>, String> {
    for n in names.iter().filter(|n| !n.is_empty() && !n.contains(['/', '\\']) && !n.contains("..")) {
        add_with(&path.join(n), Vec::new())?;
    }
    Ok(workspaces())
}

fn add_with(path: &Path, repos: Vec<Repo>) -> Result<Vec<Workspace>, String> {
    if !path.is_dir() {
        return Err("Folder tidak ditemukan".into());
    }
    let mut list = saved();
    let text = crate::domains::workspace::files::plain_path(&path.display().to_string());
    match list.iter_mut().find(|w| w.path.eq_ignore_ascii_case(&text)) {
        Some(w) => w.repos = repos,
        None => list.push(Workspace { name: folder_name(path), path: text, branch: String::new(), repos }),
    }
    save(&list)?;
    Ok(workspaces())
}

pub fn remove(path: &str) -> Result<Vec<Workspace>, String> {
    let mut list = saved();
    list.retain(|w| !w.path.eq_ignore_ascii_case(path));
    save(&list)?;
    Ok(workspaces())
}

fn save(list: &[Workspace]) -> Result<(), String> {
    let path = store_path();
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    let bytes = serde_json::to_vec_pretty(list).map_err(|e| e.to_string())?;
    crate::infra::platform::atomic_write(&path, &bytes, "terminal-workspaces")
}

pub fn folder_name(path: &Path) -> String {
    path.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_else(|| path.display().to_string())
}

/// The workspace a folder belongs to (its name), else the folder's own name.
pub fn workspace_of(cwd: &Path) -> String {
    // A worktree Jarwo made belongs to its repo's workspace.
    if let Some(repo) = crate::domains::workspace::worktrees::repo_name(cwd) {
        return repo;
    }
    // So does one made elsewhere (beside the repo, by an agent or the owner).
    let main = crate::domains::workspace::worktrees::main_checkout(cwd);
    let cwd = main.as_deref().unwrap_or(cwd);
    let text = cwd.display().to_string().to_lowercase();
    saved()
        .into_iter()
        .filter(|w| text.starts_with(&w.path.to_lowercase()))
        .max_by_key(|w| w.path.len())
        .map(|w| w.name)
        .unwrap_or_else(|| folder_name(cwd))
}

// ── explorer ────────────────────────────────────────────────────────────────

#[derive(Serialize)]
pub struct Node {
    pub name: String,
    pub path: String,
    pub dir: bool,
}

/// Folders that would bury the tree; they are shown but never listed.
pub(crate) const HEAVY: &[&str] = &["node_modules", "target", ".git", "dist", "build", ".venv", "venv", "__pycache__"];

pub fn list(dir: &Path) -> Result<Vec<Node>, String> {
    if crate::infra::platform::refused(dir) {
        return Err("folder ini dilindungi".into());
    }
    let name = folder_name(dir);
    if HEAVY.contains(&name.as_str()) {
        return Ok(Vec::new());
    }
    let mut nodes: Vec<Node> = std::fs::read_dir(dir)
        .map_err(|e| e.to_string())?
        .flatten()
        .take(2000)
        .map(|e| Node {
            name: e.file_name().to_string_lossy().to_string(),
            path: e.path().display().to_string(),
            dir: e.file_type().map(|t| t.is_dir()).unwrap_or(false),
        })
        .collect();
    nodes.sort_by(|a, b| b.dir.cmp(&a.dir).then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase())));
    Ok(nodes)
}

// ── git ─────────────────────────────────────────────────────────────────────

#[derive(Serialize, Default)]
pub struct GitState {
    pub branch: String,
    /// Paths relative to the repo root, with git's two-letter code ("M", "A", "??").
    pub changes: Vec<(String, String)>,
    /// The repo root, to match explorer paths.
    pub root: String,
}

pub(crate) fn git(cwd: &Path, args: &[&str]) -> Option<String> {
    let git = crate::domains::agent::host::find_on_path("git")?;
    let mut all = vec!["-C".to_string(), cwd.display().to_string()];
    all.extend(args.iter().map(|a| a.to_string()));
    let mut cmd = crate::domains::agent::host::command(&git, &all);
    cmd.stdin(std::process::Stdio::null());
    let mut child = cmd.spawn().ok()?;
    let started = std::time::Instant::now();
    while child.try_wait().ok()?.is_none() {
        if started.elapsed() > Duration::from_secs(5) {
            let _ = child.kill();
            return None;
        }
        std::thread::sleep(Duration::from_millis(20));
    }
    let out = child.wait_with_output().ok()?;
    out.status.success().then(|| String::from_utf8_lossy(&out.stdout).to_string())
}

pub fn branch(cwd: &Path) -> String {
    git(cwd, &["rev-parse", "--abbrev-ref", "HEAD"]).map(|s| s.trim().to_string()).unwrap_or_default()
}

pub fn state(cwd: &Path) -> GitState {
    let Some(root) = git(cwd, &["rev-parse", "--show-toplevel"]) else { return GitState::default() };
    let changes = git(cwd, &["status", "--porcelain=v1", "-uall"])
        .unwrap_or_default()
        .lines()
        .filter(|l| l.len() > 3)
        .take(5000)
        .map(|l| {
            let code = l[..2].trim().to_string();
            let path = l[3..].rsplit(" -> ").next().unwrap_or(&l[3..]).trim_matches('"').to_string();
            (path, if code.is_empty() { "M".into() } else { code })
        })
        .collect();
    GitState { branch: branch(cwd), changes, root: root.trim().to_string() }
}

/// `git diff --stat` against HEAD, for a handoff ("" outside a repo).
pub fn diff_stat(cwd: &Path) -> String {
    git(cwd, &["diff", "--stat", "HEAD"]).unwrap_or_default()
}
