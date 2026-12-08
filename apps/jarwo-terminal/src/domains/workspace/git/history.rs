//! The Riwayat tab: commits as a graph (lanes are drawn by the UI), one
//! commit's files and diffs, and what can be done from a commit.

use serde::Serialize;

use super::parse::{self, Commit};
use super::{plain_file, repo, valid_branch};
use crate::domains::workspace::worktrees::{git, git_ok, merge_stats, FileChange};

/// Commits of every branch (or only the current one), newest first by date.
pub fn log(path: &str, all: bool, skip: u32, limit: u32) -> Result<Vec<Commit>, String> {
    let root = repo(path)?;
    // No commit yet: an empty history, not an error.
    if git_ok(&root, &["rev-parse", "-q", "--verify", "HEAD"]).is_none() {
        return Ok(Vec::new());
    }
    let skip = format!("--skip={skip}");
    let limit = format!("-n{}", limit.clamp(1, 1000));
    let mut args = vec!["log", "--date-order", parse::LOG_FORMAT, &skip, &limit];
    if all {
        args.extend(["--branches", "--remotes", "--tags", "HEAD"]);
    }
    Ok(parse::commits(&git(&root, &args, 30)?))
}

#[derive(Serialize)]
pub struct Detail {
    #[serde(flatten)]
    pub commit: Commit,
    /// The message after its first line.
    pub body: String,
    pub files: Vec<FileChange>,
}

fn hash(text: &str) -> Result<&str, String> {
    if (4..=40).contains(&text.len()) && text.bytes().all(|b| b.is_ascii_hexdigit()) {
        Ok(text)
    } else {
        Err("Hash commit tidak sah".into())
    }
}

/// One commit: its message and the files it changed (a merge: against its first parent).
pub fn show(path: &str, at: &str) -> Result<Detail, String> {
    let root = repo(path)?;
    let at = hash(at)?;
    let commit = parse::commits(&git(&root, &["log", "-1", parse::LOG_FORMAT, at], 15)?).pop().ok_or("Commit tidak ditemukan")?;
    let body = git(&root, &["log", "-1", "--format=%b", at], 15)?.trim().to_string();
    let (status, numstat) = if let Some(parent) = commit.parents.first() {
        (git(&root, &["diff", "--name-status", "-M", parent, at], 30)?, git(&root, &["diff", "--numstat", "-M", parent, at], 30)?)
    } else {
        (git(&root, &["diff-tree", "--root", "--no-commit-id", "-r", "--name-status", at], 30)?, git(&root, &["diff-tree", "--root", "--no-commit-id", "-r", "--numstat", at], 30)?)
    };
    Ok(Detail { commit, body, files: merge_stats(&status, &numstat) })
}

/// One file's change in a commit.
pub fn commit_diff(path: &str, at: &str, file: &str, full: bool) -> Result<String, String> {
    let root = repo(path)?;
    let at = hash(at)?;
    let file = plain_file(file)?;
    let parent = git_ok(&root, &["rev-parse", "-q", "--verify", &format!("{at}^1")]);
    let text = match parent {
        Some(parent) => git(&root, &["diff", "-M", super::context(full), &parent, at, "--", file], 30)?,
        None => git(&root, &["show", "--format=", super::context(full), at, "--", file], 30)?,
    };
    Ok(text.chars().take(200_000).collect())
}

/// Takes a commit onto the current branch; a conflict is undone, not left half-done.
pub fn cherry_pick(path: &str, at: &str) -> Result<String, String> {
    let root = repo(path)?;
    let at = hash(at)?;
    if let Err(e) = git(&root, &["cherry-pick", at], 60) {
        let _ = git(&root, &["cherry-pick", "--abort"], 30);
        return Err(conflict_or(e));
    }
    Ok(git_ok(&root, &["log", "-1", "--format=%h %s"]).unwrap_or_default())
}

/// A new commit that undoes one.
pub fn revert(path: &str, at: &str) -> Result<String, String> {
    let root = repo(path)?;
    let at = hash(at)?;
    if let Err(e) = git(&root, &["revert", "--no-edit", at], 60) {
        let _ = git(&root, &["revert", "--abort"], 30);
        return Err(conflict_or(e));
    }
    Ok(git_ok(&root, &["log", "-1", "--format=%h %s"]).unwrap_or_default())
}

/// A new branch at a commit, switched to.
pub fn branch_from(path: &str, at: &str, name: &str) -> Result<(), String> {
    let root = repo(path)?;
    let at = hash(at)?;
    valid_branch(&root, name)?;
    git(&root, &["switch", "-c", name, at], 60).map(|_| ())
}

fn conflict_or(e: String) -> String {
    if e.contains("conflict") || e.contains("CONFLICT") {
        "Ada konflik, jadi dibatalkan. Selesaikan dari terminal bila tetap mau.".into()
    } else if e.contains("would be overwritten") || e.contains("local changes") {
        "Commit atau simpan perubahan yang belum di-commit dulu.".into()
    } else {
        e
    }
}
