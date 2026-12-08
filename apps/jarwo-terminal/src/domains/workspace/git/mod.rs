//! The Git pane (ui: domains/workspace/components/git): a folder's changes
//! and commits, pushing and pulling, its history as a graph (history.rs),
//! pull requests with `gh` (pull_request.rs) and blame for the editor
//! (blame.rs). Every call names a folder inside a listed workspace or a
//! worktree Jarwo made; git runs in that repo's root.

pub mod blame;
pub mod history;
mod parse;
pub mod pull_request;
#[cfg(test)]
mod tests;

use std::path::{Path, PathBuf};

use serde::Serialize;

use super::worktrees::{self, git, git_ok, merge_stats, norm, FileChange};
use super::{files, projects};

/// The pane's header and the Perubahan tab.
#[derive(Serialize)]
pub struct Status {
    pub root: String,
    /// "" when HEAD is detached.
    pub branch: String,
    /// "origin/feat/x", or "" when the branch was never pushed.
    pub upstream: String,
    /// Commits not pushed yet (with no upstream: not on any remote).
    pub ahead: u32,
    /// Commits on the upstream not pulled yet.
    pub behind: u32,
    /// The repo's default branch ("main"), where a pull request goes.
    pub base: String,
    pub files: Vec<FileChange>,
}

/// The repo a folder belongs to, when the owner may run git there.
pub fn repo(path: &str) -> Result<PathBuf, String> {
    Ok(PathBuf::from(git_ok(&folder(path)?, &["rev-parse", "--show-toplevel"]).ok_or("Folder ini bukan repo git")?))
}

/// A folder inside a listed workspace, or a worktree Jarwo made.
pub fn folder(path: &str) -> Result<PathBuf, String> {
    let plain = files::plain_path(path);
    let dir = Path::new(&plain);
    if !dir.is_dir() {
        return Err("Folder tidak ada".into());
    }
    let at = norm(&plain);
    let listed = projects::saved().iter().any(|w| {
        let w = norm(&w.path);
        at == w || at.starts_with(&format!("{w}/"))
    });
    if !listed && !worktrees::is_ours(&plain) {
        return Err("Folder ini bukan workspace".into());
    }
    Ok(dir.to_path_buf())
}

/// A path git reports, safe to hand back to git as a pathspec.
fn plain_file(file: &str) -> Result<&str, String> {
    if file.is_empty() || file.contains("..") || file.starts_with(['/', '\\', '-']) || file.contains(':') {
        return Err("Path tidak sah".into());
    }
    Ok(file)
}

/// A name git accepts for a branch (and not one that reads as an option).
pub(crate) fn valid_branch(root: &Path, name: &str) -> Result<(), String> {
    if name.starts_with('-') || git(root, &["check-ref-format", "--branch", name], 15).is_err() {
        return Err(format!("Nama branch \"{name}\" tidak sah"));
    }
    Ok(())
}

pub fn status(path: &str) -> Result<Status, String> {
    let root = repo(path)?;
    let branch = git_ok(&root, &["symbolic-ref", "--short", "-q", "HEAD"]).unwrap_or_default();
    let upstream = git_ok(&root, &["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"]).unwrap_or_default();
    let (ahead, behind) = if upstream.is_empty() {
        let n = git_ok(&root, &["rev-list", "--count", "HEAD", "--not", "--remotes"]).and_then(|s| s.parse().ok()).unwrap_or(0);
        (n, 0)
    } else {
        git_ok(&root, &["rev-list", "--left-right", "--count", "HEAD...@{u}"]).map(|s| parse::ahead_behind(&s)).unwrap_or((0, 0))
    };
    let porcelain = git(&root, &["status", "--porcelain=v1", "-uall", "-z"], 30)?;
    let numstat = git(&root, &["diff", "HEAD", "--numstat", "-M"], 30).unwrap_or_default();
    let mut files = merge_stats(&parse::status_as_name_status(&porcelain), &numstat);
    for f in files.iter_mut().filter(|f| f.status == "A" && f.add == 0) {
        f.add = std::fs::metadata(root.join(&f.path)).ok().filter(|m| m.len() < 2_000_000).and_then(|_| std::fs::read(root.join(&f.path)).ok()).map(|b| String::from_utf8_lossy(&b).lines().count() as u32).unwrap_or(0);
    }
    Ok(Status { root: root.display().to_string(), branch, upstream, ahead, behind, base: default_branch(&root), files })
}

/// "main" from origin's HEAD, else a local main or master.
pub fn default_branch(root: &Path) -> String {
    if let Some(head) = git_ok(root, &["symbolic-ref", "--short", "-q", "refs/remotes/origin/HEAD"]) {
        return head.trim_start_matches("origin/").to_string();
    }
    ["main", "master"].iter().find(|b| git_ok(root, &["rev-parse", "--verify", "-q", &format!("refs/heads/{b}")]).is_some()).map(|b| b.to_string()).unwrap_or_default()
}

/// One changed file against HEAD (a new file: all its lines added).
pub fn diff(path: &str, file: &str, full: bool) -> Result<String, String> {
    let root = repo(path)?;
    let file = plain_file(file)?;
    let tracked = git(&root, &["cat-file", "-e", &format!("HEAD:{file}")], 15).is_ok();
    let text = if tracked {
        git(&root, &["diff", "HEAD", "-M", context(full), "--", file], 30)?
    } else {
        let body = std::fs::read(root.join(file)).map(|b| String::from_utf8_lossy(&b).to_string()).map_err(|e| e.to_string())?;
        body.lines().map(|l| format!("+{l}")).collect::<Vec<_>>().join("\n")
    };
    Ok(text.chars().take(200_000).collect())
}

/// The lines kept around each change: the whole file when `full` (the Git
/// pane's viewer folds it itself), else git's three.
pub(crate) fn context(full: bool) -> &'static str {
    if full { "-U100000" } else { "-U3" }
}

/// Commits the chosen files (only those), on a new branch first when one is named.
pub fn commit(path: &str, files: &[String], message: &str, branch: &str) -> Result<String, String> {
    let root = repo(path)?;
    let message = message.trim();
    if message.is_empty() {
        return Err("Tulis pesan commit dulu".into());
    }
    if files.is_empty() {
        return Err("Pilih file yang di-commit dulu".into());
    }
    let files = files.iter().map(|f| plain_file(f)).collect::<Result<Vec<_>, _>>()?;
    let branch = branch.trim();
    if !branch.is_empty() {
        valid_branch(&root, branch)?;
        git(&root, &["switch", "-c", branch], 30)?;
    }
    for chunk in files.chunks(200) {
        let mut add = vec!["add", "-A", "--"];
        add.extend(chunk);
        git(&root, &add, 60)?;
    }
    let mut args = vec!["commit", "-m", message];
    // Every changed file chosen: a plain commit (a long path list is not needed).
    let all = git(&root, &["status", "--porcelain", "-uall"], 30)?.lines().count() <= files.len();
    if !all {
        args.extend(["--only", "--"]);
        args.extend(&files);
    }
    git(&root, &args, 120)?;
    let head = git_ok(&root, &["log", "-1", "--format=%h %s"]).unwrap_or_default();
    Ok(head)
}

/// Pushes the branch (setting its upstream the first time).
pub fn push(path: &str) -> Result<String, String> {
    let root = repo(path)?;
    let branch = git_ok(&root, &["symbolic-ref", "--short", "-q", "HEAD"]).ok_or("Tidak sedang di branch mana pun")?;
    let has_upstream = git_ok(&root, &["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"]).is_some();
    if has_upstream {
        git(&root, &["push"], 180)?;
    } else {
        git(&root, &["push", "-u", "origin", &branch], 180)?;
    }
    Ok(branch)
}

/// Brings the upstream's commits in (fast-forward only: nothing is merged by surprise).
pub fn pull(path: &str) -> Result<String, String> {
    let root = repo(path)?;
    git(&root, &["pull", "--ff-only"], 180).map_err(|e| if e.contains("Not possible to fast-forward") || e.contains("diverged") { "Branch ini dan upstream-nya sama-sama punya commit baru. Gabungkan dari terminal.".into() } else { e })?;
    Ok(git_ok(&root, &["log", "-1", "--format=%h %s"]).unwrap_or_default())
}

/// The branches to switch to or to open a pull request into (local first, then remote-only ones).
pub fn branches(path: &str) -> Result<Vec<String>, String> {
    let root = repo(path)?;
    let local = git(&root, &["for-each-ref", "--sort=-committerdate", "--format=%(refname:short)", "refs/heads"], 15)?;
    let remote = git(&root, &["for-each-ref", "--sort=-committerdate", "--format=%(refname:short)", "refs/remotes/origin"], 15).unwrap_or_default();
    let mut out: Vec<String> = local.lines().map(str::to_string).collect();
    for r in remote.lines().filter_map(|r| r.strip_prefix("origin/")).filter(|r| *r != "HEAD" && !r.is_empty()) {
        if !out.iter().any(|b| b == r) {
            out.push(r.to_string());
        }
    }
    Ok(out)
}

/// Switches the folder to another branch (git refuses when changes would be lost).
pub fn switch(path: &str, branch: &str) -> Result<(), String> {
    let root = repo(path)?;
    valid_branch(&root, branch)?;
    git(&root, &["switch", branch], 60).map(|_| ())
}
