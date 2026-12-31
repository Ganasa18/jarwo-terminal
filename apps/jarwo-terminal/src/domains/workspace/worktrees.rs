//! Isolated workspaces: a git worktree per session, so agents work side by
//! side in one repo without touching each other's files.
//!
//! A worktree lives in `~/.jarwo/worktrees/<repo>/<branch>` on a new branch;
//! the branch it came from is kept in the repo's own config
//! (`branch.<name>.jarwobase`). After it is made, the repo's `.env` files are
//! copied in and its setup command (`pnpm install`…) runs in the background
//! (`<repo>/.jarwo/worktree.json`, guessed from the lockfile when unset).
//! When the work is done it is merged into its base, pushed as a pull
//! request (`gh`), or thrown away.

use std::collections::HashMap;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};

use crate::domains::agent::host;
use crate::domains::plugin::{events, hooks};

/// What runs after a worktree is made.
#[derive(Serialize, Deserialize, Clone, Default, PartialEq, Debug)]
pub struct Setup {
    /// Files copied from the repo (ignored by git, so not in the worktree): `.env`, `.env.local`…
    #[serde(default)]
    pub copy: Vec<String>,
    /// A shell command run in the new worktree ("" = none).
    #[serde(default)]
    pub command: String,
}

/// What the new-session dialog needs to offer a worktree.
#[derive(Serialize)]
pub struct Plan {
    /// The repo's root ("" when the folder is not in a git repo).
    pub root: String,
    pub current: String,
    pub branches: Vec<String>,
    pub setup: Setup,
    /// Where worktrees of this repo go.
    pub folder: String,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct FileChange {
    pub path: String,
    /// "M", "A", "D", "R"…
    pub status: String,
    pub add: u32,
    pub del: u32,
}

#[derive(Serialize)]
pub struct Worktree {
    pub path: String,
    pub branch: String,
    pub base: String,
    pub files: usize,
    pub add: u32,
    pub del: u32,
    /// "" done, "running", or what went wrong.
    pub setup: String,
}

#[derive(Serialize)]
pub struct Changes {
    pub branch: String,
    pub base: String,
    pub commits: u32,
    pub files: Vec<FileChange>,
}

const CONFIG: &str = ".jarwo/worktree.json";

// ── git ─────────────────────────────────────────────────────────────────────

/// Runs a program with fixed arguments in `cwd`; its output, or its error text.
pub(crate) fn exec(program: &Path, args: &[String], cwd: &Path, secs: u64) -> Result<String, String> {
    exec_input(program, args, None, cwd, secs)
}

/// The same with something to read on its stdin.
pub(crate) fn exec_input(program: &Path, args: &[String], input: Option<Vec<u8>>, cwd: &Path, secs: u64) -> Result<String, String> {
    let mut cmd = host::command(program, args);
    cmd.current_dir(cwd).stdin(if input.is_some() { Stdio::piped() } else { Stdio::null() }).stdout(Stdio::piped()).stderr(Stdio::piped());
    let mut child = cmd.spawn().map_err(|e| e.to_string())?;
    let (mut out, mut err) = (child.stdout.take().unwrap(), child.stderr.take().unwrap());
    let reader = std::thread::spawn(move || {
        let mut s = Vec::new();
        let _ = out.read_to_end(&mut s);
        s
    });
    let reader_err = std::thread::spawn(move || {
        let mut s = Vec::new();
        let _ = err.read_to_end(&mut s);
        s
    });
    if let (Some(input), Some(mut pipe)) = (input, child.stdin.take()) {
        // Its own thread: a program may answer before it read everything.
        std::thread::spawn(move || pipe.write_all(&input));
    }
    let started = Instant::now();
    let status = loop {
        if let Some(status) = child.try_wait().map_err(|e| e.to_string())? {
            break status;
        }
        if started.elapsed() > Duration::from_secs(secs) {
            let _ = child.kill();
            return Err(format!("{} tidak selesai dalam {secs} detik", program.file_stem().map(|s| s.to_string_lossy().to_string()).unwrap_or_default()));
        }
        std::thread::sleep(Duration::from_millis(25));
    };
    let stdout = String::from_utf8_lossy(&reader.join().unwrap_or_default()).to_string();
    let stderr = String::from_utf8_lossy(&reader_err.join().unwrap_or_default()).trim().to_string();
    if status.success() {
        Ok(stdout)
    } else {
        Err(if stderr.is_empty() { stdout.trim().to_string() } else { stderr })
    }
}

pub(crate) fn git(cwd: &Path, args: &[&str], secs: u64) -> Result<String, String> {
    let program = host::find_on_path("git").ok_or("git tidak ada di PC ini")?;
    exec(&program, &args.iter().map(|a| a.to_string()).collect::<Vec<_>>(), cwd, secs)
}

pub(crate) fn git_ok(cwd: &Path, args: &[&str]) -> Option<String> {
    git(cwd, args, 15).ok().map(|s| s.trim().to_string())
}

// ── where ───────────────────────────────────────────────────────────────────

/// `~/.jarwo/worktrees` (`JARWO_WORKTREES` moves it: the tests).
pub fn home_dir() -> PathBuf {
    if let Some(dir) = std::env::var_os("JARWO_WORKTREES") {
        return PathBuf::from(dir);
    }
    crate::infra::platform::home().unwrap_or_else(std::env::temp_dir).join(".jarwo").join("worktrees")
}

pub(crate) fn norm(path: &str) -> String {
    let text = crate::domains::workspace::files::plain_path(path).replace('\\', "/");
    let text = text.trim_end_matches('/').to_string();
    if cfg!(windows) { text.to_lowercase() } else { text }
}

/// A folder name from a branch: "jarwo/rapikan-batch" → "jarwo-rapikan-batch".
pub fn slug(branch: &str) -> String {
    let s: String = branch.chars().map(|c| if c.is_ascii_alphanumeric() || c == '-' || c == '_' || c == '.' { c } else { '-' }).collect();
    s.trim_matches(|c| c == '-' || c == '.').to_string()
}

fn repo_root(cwd: &Path) -> Result<PathBuf, String> {
    git_ok(cwd, &["rev-parse", "--show-toplevel"]).map(PathBuf::from).ok_or_else(|| "Folder ini bukan repo git".to_string())
}

/// The main checkout of the repo a worktree belongs to.
fn main_root(worktree: &Path) -> Result<PathBuf, String> {
    let list = git(worktree, &["worktree", "list", "--porcelain"], 15)?;
    list.lines().find_map(|l| l.strip_prefix("worktree ")).map(PathBuf::from).ok_or_else(|| "Repo utama tidak ditemukan".to_string())
}

/// A path the owner may act on: a worktree Jarwo made.
fn ours(path: &str) -> Result<PathBuf, String> {
    let p = PathBuf::from(crate::domains::workspace::files::plain_path(path));
    if !norm(&p.display().to_string()).starts_with(&format!("{}/", norm(&home_dir().display().to_string()))) || !p.is_dir() {
        return Err("Bukan worktree dari Jarwo".into());
    }
    Ok(p)
}

pub fn is_ours(path: &str) -> bool {
    ours(path).is_ok()
}

/// The repo a worktree of ours belongs to, by its folder (`<home>/<repo>/<branch>`): the session's workspace.
pub fn repo_name(cwd: &Path) -> Option<String> {
    let text = norm(&cwd.display().to_string());
    let rest = text.strip_prefix(&format!("{}/", norm(&home_dir().display().to_string())))?;
    let repo = rest.split('/').next().filter(|s| !s.is_empty())?;
    // Back to the folder's own spelling.
    let real = cwd.display().to_string().replace('\\', "/");
    let at = real.to_lowercase().find(&format!("/{repo}/")).map(|i| i + 1)?;
    Some(real[at..at + repo.len()].to_string())
}

fn folder_of(root: &Path) -> PathBuf {
    home_dir().join(crate::domains::workspace::projects::folder_name(root))
}

// ── setup ───────────────────────────────────────────────────────────────────

/// The setup saved for a repo, else a guess: the `.env` files it has and the install its lockfile calls for.
pub fn setup_of(root: &Path) -> Setup {
    if let Some(saved) = std::fs::read(root.join(CONFIG)).ok().and_then(|b| serde_json::from_slice::<Setup>(&b).ok()) {
        return saved;
    }
    let copy = std::fs::read_dir(root)
        .map(|dir| {
            let mut names: Vec<String> = dir
                .flatten()
                .filter(|e| e.file_type().is_ok_and(|t| t.is_file()))
                .map(|e| e.file_name().to_string_lossy().to_string())
                .filter(|n| n == ".env" || (n.starts_with(".env.") && !n.ends_with(".example") && !n.ends_with(".sample")))
                .collect();
            names.sort();
            names
        })
        .unwrap_or_default();
    let command = [("pnpm-lock.yaml", "pnpm install"), ("bun.lockb", "bun install"), ("bun.lock", "bun install"), ("yarn.lock", "yarn install"), ("package-lock.json", "npm install")]
        .iter()
        .find(|(lock, _)| root.join(lock).is_file())
        .map(|(_, c)| c.to_string())
        .unwrap_or_default();
    Setup { copy, command }
}

pub fn setup_save(root: &Path, setup: Setup) -> Result<Setup, String> {
    if setup.copy.iter().any(|f| f.contains("..") || f.contains('/') || f.contains('\\')) {
        return Err("Hanya nama file di folder utama repo".into());
    }
    let path = root.join(CONFIG);
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    let bytes = serde_json::to_vec_pretty(&setup).map_err(|e| e.to_string())?;
    crate::infra::platform::atomic_write(&path, &bytes, "worktree-setup")?;
    Ok(setup)
}

/// Setups running or failed, by worktree (normalised path): "running" or the error.
fn setups() -> &'static Mutex<HashMap<String, String>> {
    static MAP: OnceLock<Mutex<HashMap<String, String>>> = OnceLock::new();
    MAP.get_or_init(|| Mutex::new(HashMap::new()))
}

fn run_setup(path: PathBuf, command: String) {
    let key = norm(&path.display().to_string());
    setups().lock().unwrap().insert(key.clone(), "running".into());
    std::thread::spawn(move || {
        let (shell, args) = if cfg!(windows) { ("cmd.exe", vec!["/d".to_string(), "/c".to_string(), command.clone()]) } else { ("sh", vec!["-c".to_string(), command.clone()]) };
        let program = host::find_on_path(shell).unwrap_or_else(|| PathBuf::from(shell));
        let result = exec(&program, &args, &path, 15 * 60);
        let mut map = setups().lock().unwrap();
        match result {
            Ok(_) => {
                map.remove(&key);
            }
            Err(e) => {
                let last = e.lines().rev().find(|l| !l.trim().is_empty()).unwrap_or("gagal").trim().to_string();
                map.insert(key, format!("{command}: {last}"));
            }
        }
    });
}

// ── the calls ───────────────────────────────────────────────────────────────

pub fn plan(cwd: &Path) -> Plan {
    let Ok(root) = repo_root(cwd) else {
        return Plan { root: String::new(), current: String::new(), branches: Vec::new(), setup: Setup::default(), folder: String::new() };
    };
    let branches = git_ok(&root, &["for-each-ref", "--format=%(refname:short)", "--sort=-committerdate", "refs/heads"])
        .map(|s| s.lines().map(str::to_string).take(40).collect())
        .unwrap_or_default();
    Plan {
        current: crate::domains::workspace::projects::branch(&root),
        branches,
        setup: setup_of(&root),
        folder: folder_of(&root).display().to_string(),
        root: root.display().to_string(),
    }
}

pub fn create(cwd: &Path, branch: &str, base: &str) -> Result<Worktree, String> {
    let root = repo_root(cwd)?;
    let (branch, base) = hooks::workspace(&root.display().to_string(), branch, base)?;
    let (branch, base) = (branch.trim(), base.as_str());
    if branch.is_empty() || git(&root, &["check-ref-format", "--branch", branch], 15).is_err() {
        return Err(format!("Nama branch \"{branch}\" tidak sah"));
    }
    if git(&root, &["rev-parse", "--verify", "--quiet", &format!("refs/heads/{branch}")], 15).is_ok() {
        return Err(format!("Branch {branch} sudah ada"));
    }
    let base = if base.trim().is_empty() { crate::domains::workspace::projects::branch(&root) } else { base.trim().to_string() };
    let path = folder_of(&root).join(slug(branch));
    if path.exists() {
        return Err(format!("Folder {} sudah ada", path.display()));
    }
    std::fs::create_dir_all(folder_of(&root)).map_err(|e| e.to_string())?;
    let target = path.display().to_string();
    git(&root, &["worktree", "add", "-b", branch, &target, &base], 180)?;
    let _ = git(&root, &["config", &format!("branch.{branch}.jarwobase"), &base], 15);
    let running = prepare(&root, &path);
    events::workspace_created(&target, branch);
    hooks::observe("workspace.create.after", serde_json::json!({ "workspaceId": target, "kind": "worktree", "path": target, "branch": branch }));
    Ok(Worktree { setup: if running { "running".into() } else { String::new() }, path: target, branch: branch.to_string(), base, files: 0, add: 0, del: 0 })
}

/// The repo's `.env` files copied in and its setup command started; true while it runs.
fn prepare(root: &Path, path: &Path) -> bool {
    let setup = setup_of(root);
    for name in &setup.copy {
        let from = root.join(name);
        if from.is_file() {
            let _ = std::fs::copy(&from, path.join(name));
        }
    }
    if setup.command.trim().is_empty() {
        return false;
    }
    run_setup(path.to_path_buf(), setup.command.clone());
    true
}

/// The folder `branch` is checked out in; else a worktree of ours on it, the
/// branch made from `base` when it does not exist yet (the pipeline: a card's
/// issue branch, a blueprint's dev branch). No folder beside the project.
pub fn checkout(cwd: &Path, branch: &str, base: &str) -> Result<PathBuf, String> {
    let root = repo_root(cwd)?;
    // A folder deleted by hand leaves its worktree registered.
    let _ = git(&root, &["worktree", "prune"], 30);
    if let Some(text) = git_ok(&root, &["worktree", "list", "--porcelain"]) {
        if let Some((path, _)) = on_branches(&text).into_iter().find(|(_, b)| b == branch) {
            return Ok(PathBuf::from(path));
        }
    }
    let mut path = folder_of(&root).join(slug(branch));
    // The folder went on with another branch (`rebranch`): this one gets its own beside it.
    for n in 2..10 {
        let moved = git_ok(&path, &["config", &format!("branch.{}.jarwobase", crate::domains::workspace::projects::branch(&path))]).is_some_and(|base| !base.is_empty());
        if !path.exists() || !moved {
            break;
        }
        path = folder_of(&root).join(format!("{}-{n}", slug(branch)));
    }
    if path.exists() {
        return Err(format!("Folder {} sudah ada tapi bukan worktree branch {branch}", path.display()));
    }
    std::fs::create_dir_all(folder_of(&root)).map_err(|e| e.to_string())?;
    let target = path.display().to_string();
    if git(&root, &["rev-parse", "--verify", "--quiet", &format!("refs/heads/{branch}")], 15).is_ok() {
        git(&root, &["worktree", "add", &target, branch], 180)?;
    } else {
        git(&root, &["worktree", "add", "-b", branch, &target, base], 180)?;
        let _ = git(&root, &["config", &format!("branch.{branch}.jarwobase"), base], 15);
    }
    prepare(&root, &path);
    Ok(path)
}

/// A worktree of ours goes on with a new `branch`, made from `base`: what git
/// does not track (builds, packages, .env files) stays. Refused with changes in it.
pub fn rebranch(path: &Path, branch: &str, base: &str) -> Result<(), String> {
    let path = ours(&path.display().to_string())?;
    if !git(&path, &["status", "--porcelain"], 30)?.is_empty() || rebasing(&path).is_some() {
        return Err(format!("{} masih berisi pekerjaan", path.display()));
    }
    git(&path, &["switch", "--no-track", "-c", branch, base], 120)?;
    let _ = git(&path, &["config", &format!("branch.{branch}.jarwobase"), base], 15);
    Ok(())
}

/// Whether `branch` exists in the repo of `cwd`.
pub fn has_branch(cwd: &Path, branch: &str) -> bool {
    git(cwd, &["rev-parse", "--verify", "--quiet", &format!("refs/heads/{branch}")], 15).is_ok()
}

/// The folder `branch` is checked out in, if any.
pub fn checked_out(cwd: &Path, branch: &str) -> Option<PathBuf> {
    let text = git_ok(cwd, &["worktree", "list", "--porcelain"])?;
    on_branches(&text).into_iter().find(|(_, b)| b == branch).map(|(p, _)| PathBuf::from(p))
}

/// The branch a worktree is rebasing: git lists it detached, yet keeps the
/// branch checked out there (`git worktree add` of it is refused).
pub fn rebasing(path: &Path) -> Option<String> {
    ["rebase-merge/head-name", "rebase-apply/head-name"].iter().find_map(|name| {
        let file = path.join(git_ok(path, &["rev-parse", "--git-path", name])?);
        let head = std::fs::read_to_string(file).ok()?;
        head.trim().strip_prefix("refs/heads/").map(String::from)
    })
}

/// `parse_list`, plus each detached worktree that is in the middle of
/// rebasing a branch, under that branch.
fn on_branches(text: &str) -> Vec<(String, String)> {
    let mut found = parse_list(text);
    for block in text.split("\n\n").filter(|b| b.lines().any(|l| l.trim() == "detached")) {
        let Some(path) = block.lines().find_map(|l| l.strip_prefix("worktree ")) else { continue };
        if let Some(branch) = rebasing(Path::new(path.trim())) {
            found.push((path.trim().to_string(), branch));
        }
    }
    found
}

#[derive(Debug, PartialEq)]
pub enum MergeFail {
    /// The files both sides changed; the merge was undone.
    Conflict(Vec<String>),
    Error(String),
}

/// `branch` merged into the branch checked out at `into` (what the branch's
/// own folder left uncommitted is committed first). On a conflict the merge
/// is undone and the files are named.
pub fn merge_branch(into: &Path, branch: &str, message: &str) -> Result<(), MergeFail> {
    if let Some(from) = checked_out(into, branch) {
        // Committing in the middle of a rebase would land on a detached head.
        if rebasing(&from).is_some() {
            return Err(MergeFail::Error(format!("{branch} masih di tengah rebase di {}", from.display())));
        }
        commit_all(&from, message).map_err(MergeFail::Error)?;
    }
    if let Err(e) = git(into, &["merge", "--no-ff", "-m", message, branch], 120) {
        let conflicts: Vec<String> = git_ok(into, &["diff", "--name-only", "--diff-filter=U"]).unwrap_or_default().lines().map(String::from).collect();
        let _ = git(into, &["merge", "--abort"], 30);
        return Err(if conflicts.is_empty() { MergeFail::Error(e) } else { MergeFail::Conflict(conflicts) });
    }
    Ok(())
}

/// Removes a worktree's folder. On Windows git empties the folder behind a
/// junction too (an agent links `node_modules` to the owner's checkout to save
/// an install), so the links go first; one that cannot be removed stops it.
fn take_away(root: &Path, path: &Path) -> Result<(), String> {
    unlink(path).map_err(|e| format!("Link di {} tidak bisa dilepas: {e}", path.display()))?;
    git(root, &["worktree", "remove", "--force", &path.display().to_string()], 120).map(|_| ())
}

/// Removes every folder link (junction, symlink) under `dir`, never what it points to.
fn unlink(dir: &Path) -> std::io::Result<()> {
    for entry in std::fs::read_dir(dir)? {
        let entry = entry?;
        let kind = entry.file_type()?;
        if kind.is_symlink() {
            let at = entry.path();
            std::fs::remove_dir(&at).or_else(|_| std::fs::remove_file(&at))?;
        } else if kind.is_dir() {
            unlink(&entry.path())?;
        }
    }
    Ok(())
}

/// A worktree of ours goes; its branch stays. Folders not made by Jarwo are left alone.
pub fn release(path: &Path) -> Result<(), String> {
    let path = ours(&path.display().to_string())?;
    let root = main_root(&path)?;
    take_away(&root, &path)?;
    setups().lock().unwrap().remove(&norm(&path.display().to_string()));
    Ok(())
}

/// The main checkout behind a linked git worktree: one of ours, or one an agent
/// or the owner made beside the repo (a session there belongs to that workspace).
pub fn main_checkout(cwd: &Path) -> Option<PathBuf> {
    // A linked worktree has a .git file at its top, a main checkout a .git
    // folder: git runs only for the first.
    let linked = cwd.ancestors().find_map(|dir| {
        let dot = dir.join(".git");
        dot.exists().then(|| dot.is_file())
    })?;
    if !linked {
        return None;
    }
    let main = main_root(cwd).ok()?;
    (norm(&main.display().to_string()) != norm(&repo_root(cwd).ok()?.display().to_string())).then_some(main)
}

/// The worktrees Jarwo made for a repo, with how much each changed.
pub fn list(cwd: &Path) -> Vec<Worktree> {
    let Ok(root) = repo_root(cwd) else { return Vec::new() };
    let Some(text) = git_ok(&root, &["worktree", "list", "--porcelain"]) else { return Vec::new() };
    let mine = format!("{}/", norm(&home_dir().display().to_string()));
    let running = setups().lock().unwrap().clone();
    parse_list(&text)
        .into_iter()
        .filter(|(path, _)| norm(path).starts_with(&mine))
        .map(|(path, branch)| {
            let files = changes(Path::new(&path)).map(|c| c.files).unwrap_or_default();
            Worktree {
                base: base_of(&root, &branch),
                setup: running.get(&norm(&path)).cloned().unwrap_or_default(),
                add: files.iter().map(|f| f.add).sum(),
                del: files.iter().map(|f| f.del).sum(),
                files: files.len(),
                path,
                branch,
            }
        })
        .collect()
}

/// `git worktree list --porcelain` → (path, branch) for each one on a branch.
pub fn parse_list(text: &str) -> Vec<(String, String)> {
    text.split("\n\n")
        .filter_map(|block| {
            let path = block.lines().find_map(|l| l.strip_prefix("worktree "))?;
            let branch = block.lines().find_map(|l| l.strip_prefix("branch refs/heads/"))?;
            Some((path.trim().to_string(), branch.trim().to_string()))
        })
        .collect()
}

fn base_of(root: &Path, branch: &str) -> String {
    git_ok(root, &["config", &format!("branch.{branch}.jarwobase")]).filter(|s| !s.is_empty()).unwrap_or_else(|| "main".into())
}

/// What a worktree changed since it left its base, committed or not (new files too).
pub fn changes(path: &Path) -> Result<Changes, String> {
    let branch = crate::domains::workspace::projects::branch(path);
    let root = main_root(path)?;
    let base = base_of(&root, &branch);
    let since = git_ok(path, &["merge-base", &base, "HEAD"]).ok_or_else(|| format!("Branch asal {base} tidak ditemukan"))?;
    let status = git(path, &["diff", "--name-status", "-M", &since], 30)?;
    let numstat = git(path, &["diff", "--numstat", "-M", &since], 30)?;
    let mut files = merge_stats(&status, &numstat);
    for new in git(path, &["ls-files", "--others", "--exclude-standard"], 30)?.lines().filter(|l| !l.is_empty()).take(500) {
        let add = std::fs::read(path.join(new)).map(|b| String::from_utf8_lossy(&b).lines().count() as u32).unwrap_or(0);
        files.push(FileChange { path: new.to_string(), status: "A".into(), add, del: 0 });
    }
    let commits = git_ok(path, &["rev-list", "--count", &format!("{since}..HEAD")]).and_then(|s| s.parse().ok()).unwrap_or(0);
    Ok(Changes { branch, base, commits, files })
}

/// `--name-status` and `--numstat` of one diff, joined by path.
pub fn merge_stats(status: &str, numstat: &str) -> Vec<FileChange> {
    let counts: HashMap<String, (u32, u32)> = numstat
        .lines()
        .filter_map(|l| {
            let mut parts = l.splitn(3, '\t');
            let add = parts.next()?.parse().unwrap_or(0);
            let del = parts.next()?.parse().unwrap_or(0);
            let path = parts.next()?;
            // A rename: "old => new" or "dir/{old => new}"; the new name counts.
            let path = if let (Some(a), Some(b)) = (path.find('{'), path.find('}')) {
                let inner = &path[a + 1..b];
                format!("{}{}{}", &path[..a], inner.rsplit(" => ").next().unwrap_or(inner), &path[b + 1..]).replace("//", "/")
            } else {
                path.rsplit(" => ").next().unwrap_or(path).to_string()
            };
            Some((path, (add, del)))
        })
        .collect();
    status
        .lines()
        .filter_map(|l| {
            let mut parts = l.split('\t');
            let code = parts.next()?;
            let path = parts.last()?.to_string();
            let (add, del) = counts.get(&path).copied().unwrap_or((0, 0));
            Some(FileChange { status: code.chars().next().unwrap_or('M').to_string(), path, add, del })
        })
        .collect()
}

/// One file's diff against the base (a new file: all its lines added).
pub fn file_diff(path: &str, file: &str) -> Result<String, String> {
    let path = ours(path)?;
    if file.contains("..") {
        return Err("Path tidak sah".into());
    }
    let branch = crate::domains::workspace::projects::branch(&path);
    let base = base_of(&main_root(&path)?, &branch);
    let since = git_ok(&path, &["merge-base", &base, "HEAD"]).unwrap_or(base);
    let tracked = git(&path, &["ls-files", "--error-unmatch", file], 15).is_ok() || git(&path, &["cat-file", "-e", &format!("{since}:{file}")], 15).is_ok();
    let text = if tracked {
        git(&path, &["diff", "-M", &since, "--", file], 30)?
    } else {
        let body = std::fs::read(path.join(file)).map(|b| String::from_utf8_lossy(&b).to_string()).map_err(|e| e.to_string())?;
        body.lines().map(|l| format!("+{l}")).collect::<Vec<_>>().join("\n")
    };
    Ok(text.chars().take(200_000).collect())
}

/// Commits what is not committed yet, with the session's title as the message.
pub(crate) fn commit_all(path: &Path, message: &str) -> Result<(), String> {
    if git(path, &["status", "--porcelain"], 30)?.trim().is_empty() {
        return Ok(());
    }
    git(path, &["add", "-A"], 60)?;
    // The `.env` files copied in when the worktree was made stay out of the commit.
    if let Ok(root) = main_root(path) {
        for name in setup_of(&root).copy {
            let _ = git(path, &["reset", "-q", "--", &name], 15);
        }
    }
    if git(path, &["diff", "--cached", "--quiet"], 30).is_ok() {
        return Ok(());
    }
    git(path, &["commit", "-m", if message.trim().is_empty() { "Perubahan dari agen" } else { message.trim() }], 60).map(|_| ())
}

/// Into its base in the main checkout, then the worktree and its branch go.
pub fn merge(path: &str, message: &str) -> Result<String, String> {
    let path = ours(path)?;
    let root = main_root(&path)?;
    let branch = crate::domains::workspace::projects::branch(&path);
    let base = base_of(&root, &branch);
    let on = crate::domains::workspace::projects::branch(&root);
    if on != base {
        return Err(format!("Folder utama sedang di branch {on}, bukan {base}. Pindah ke {base} dulu."));
    }
    let dirty = git(&root, &["status", "--porcelain", "--untracked-files=no"], 30)?;
    if !dirty.trim().is_empty() {
        let n = dirty.lines().count();
        return Err(format!("Folder utama punya {n} file yang belum di-commit. Simpan atau commit dulu sebelum menggabung."));
    }
    commit_all(&path, message)?;
    if let Err(e) = git(&root, &["merge", "--no-ff", "-m", &format!("Gabung {branch}"), &branch], 120) {
        let conflicts = git_ok(&root, &["diff", "--name-only", "--diff-filter=U"]).unwrap_or_default();
        let _ = git(&root, &["merge", "--abort"], 30);
        return Err(if conflicts.is_empty() { e } else { format!("Konflik di {}. Penggabungan dibatalkan; worktree tetap ada.", conflicts.lines().collect::<Vec<_>>().join(", ")) });
    }
    remove_at(&root, &path, &branch)?;
    Ok(format!("{branch} digabung ke {base}"))
}

/// Pushes the branch and opens a pull request with `gh`; its link.
pub fn pull_request(path: &str, title: &str) -> Result<String, String> {
    let path = ours(path)?;
    let root = main_root(&path)?;
    let branch = crate::domains::workspace::projects::branch(&path);
    let base = base_of(&root, &branch);
    commit_all(&path, title)?;
    git(&path, &["push", "-u", "origin", &branch], 180)?;
    let gh = host::find_on_path("gh").ok_or("GitHub CLI (gh) tidak ada di PC ini. Branch sudah di-push; buat PR dari GitHub.")?;
    let title = if title.trim().is_empty() { branch.clone() } else { title.trim().to_string() };
    let args = ["pr", "create", "--base", &base, "--head", &branch, "--title", &title, "--body", "Dibuat dari worktree Jarwo Terminal."].map(String::from);
    let out = exec(&gh, &args, &path, 120)?;
    Ok(out.lines().rev().find(|l| l.starts_with("http")).unwrap_or(out.trim()).to_string())
}

/// Throws a worktree and its branch away.
pub fn remove(path: &str) -> Result<(), String> {
    let path = ours(path)?;
    let root = main_root(&path)?;
    let branch = crate::domains::workspace::projects::branch(&path);
    remove_at(&root, &path, &branch)?;
    events::workspace_removed(&path.display().to_string());
    Ok(())
}

fn remove_at(root: &Path, path: &Path, branch: &str) -> Result<(), String> {
    take_away(root, path)?;
    let _ = git(root, &["branch", "-D", branch], 30);
    let _ = git(root, &["config", "--unset", &format!("branch.{branch}.jarwobase")], 15);
    setups().lock().unwrap().remove(&norm(&path.display().to_string()));
    Ok(())
}

#[cfg(test)]
#[path = "worktrees_tests.rs"]
mod tests;
