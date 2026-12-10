//! A branch per issue without folders beside the project (orchestration
//! `branch_per_issue`).
//!
//! One branch gathers a blueprint's work: `dev/<blueprint>`, made from the
//! branch the main checkout is on. Each card works on `issue/<id>`, made from
//! that dev branch, in a worktree Jarwo makes under `~/.jarwo/worktrees/<repo>/`
//! (workspace/worktrees.rs), so workers run side by side without switching
//! each other's branch and the owner's checkout is never touched. A card that
//! passes review is merged into the dev branch; a conflict sends it back to
//! its worker. Once a card is done its folder goes and its branch stays. QA
//! runs the app from the dev branch, so it tests every merged card together,
//! and the owner opens one pull request from it (the Worktree panel).
//!
//! Off, or in a folder that is not a git repo's own: everyone works in the
//! workspace, as before.

use super::*;
use crate::domains::workspace::worktrees::{self, MergeFail};

pub fn dev_branch(p: &Pipeline) -> String {
    format!("dev/{}", worktrees::slug(&spec::slug(&p.name)))
}

pub fn issue_branch(c: &Card) -> String {
    format!("issue/{}", c.id)
}

/// Branches are used: asked for, and the workspace is a git repo's own folder.
/// The commit the card's work is at now: its branch, else the workspace's
/// HEAD (empty outside git), for a re-review's diff.
pub(super) fn head(root: &Path, s: &Orchestration, c: &Card) -> String {
    let at = if s.branch_per_issue && worktrees::has_branch(root, &issue_branch(c)) { issue_branch(c) } else { "HEAD".to_string() };
    worktrees::git_ok(root, &["rev-parse", "--short=12", &at]).unwrap_or_default()
}

pub(super) fn active(root: &Path, s: &Orchestration) -> bool {
    s.branch_per_issue
        && worktrees::git_ok(root, &["rev-parse", "--show-toplevel"]).is_some_and(|top| worktrees::norm(&top) == worktrees::norm(&root.display().to_string()))
}

/// The dev branch's folder, the branch made from the main checkout's the first time.
fn dev_dir(root: &Path, p: &Pipeline) -> Result<PathBuf, String> {
    let base = crate::domains::workspace::projects::branch(root);
    worktrees::checkout(root, &dev_branch(p), if base.is_empty() { "HEAD" } else { &base }).map_err(|e| format!("branch {}: {e}", dev_branch(p)))
}

/// Where a card's worker and reviewer work: the folder of its issue branch
/// (made from the dev branch), or the workspace when branches are off.
pub(super) fn card_dir(root: &Path, s: &Orchestration, p: &Pipeline, c: &Card) -> Result<PathBuf, String> {
    if !active(root, s) {
        return Ok(root.to_path_buf());
    }
    dev_dir(root, p)?;
    worktrees::checkout(root, &issue_branch(c), &dev_branch(p)).map_err(|e| format!("branch {}: {e}", issue_branch(c)))
}

/// Where QA starts the app: the dev branch's folder, or the workspace.
pub(super) fn qa_dir(root: &Path, s: &Orchestration, p: &Pipeline) -> Result<PathBuf, String> {
    if !active(root, s) {
        return Ok(root.to_path_buf());
    }
    dev_dir(root, p)
}

/// Why a card that passed could not be merged.
#[derive(Debug, PartialEq)]
pub enum Unmerged {
    /// Its worker merges the dev branch in and resolves these files.
    Conflict(Vec<String>),
    /// Git could not do it; the owner looks.
    Failed(String),
}

/// A card that passed: its branch merged into the dev branch. The line for
/// the log, empty when there was nothing to merge.
pub(super) fn merge(root: &Path, s: &Orchestration, p: &Pipeline, c: &Card) -> Result<String, Unmerged> {
    if !active(root, s) || !worktrees::has_branch(root, &issue_branch(c)) {
        return Ok(String::new());
    }
    let dev = dev_dir(root, p).map_err(Unmerged::Failed)?;
    match worktrees::merge_branch(&dev, &issue_branch(c), &format!("{}: {}", c.id, c.title)) {
        Ok(()) => Ok(format!("{} digabung ke {}", issue_branch(c), dev_branch(p))),
        Err(MergeFail::Conflict(files)) => Err(Unmerged::Conflict(files)),
        Err(MergeFail::Error(e)) => Err(Unmerged::Failed(e)),
    }
}

/// What the card's branch changed against the dev branch (before it is merged).
pub(super) fn changed_files(root: &Path, s: &Orchestration, p: &Pipeline, c: &Card) -> Option<Vec<String>> {
    if !active(root, s) {
        return None;
    }
    let range = format!("{}...{}", dev_branch(p), issue_branch(c));
    let out = worktrees::git(root, &["diff", "--name-only", &range], 15).ok()?;
    Some(out.lines().map(str::trim).filter(|l| !l.is_empty()).map(String::from).collect())
}

/// The worker's rules about where it works.
pub(super) fn work_rule(root: &Path, s: &Orchestration, p: &Pipeline, c: &Card, english: bool) -> String {
    if !active(root, s) {
        return String::new();
    }
    let (issue, dev) = (issue_branch(c), dev_branch(p));
    if english {
        format!(" This folder is a git worktree Jarwo made for this issue, on branch {issue} (made from {dev}, which holds the issues already done). Commit your work here on {issue}. Do not switch branches, do not create another git worktree, and do not copy the repo into another folder.")
    } else {
        format!(" Folder ini adalah git worktree yang dibuat Jarwo untuk issue ini, di branch {issue} (dari {dev}, yang berisi issue yang sudah selesai). Commit pekerjaanmu di sini, di {issue}. Jangan pindah branch, jangan membuat git worktree lain, dan jangan menyalin repo ke folder lain.")
    }
}

/// What a worker is told when its branch conflicts with the dev branch.
pub(super) fn conflict_note(p: &Pipeline, c: &Card, files: &[String]) -> String {
    let (issue, dev) = (issue_branch(c), dev_branch(p));
    let files = files.join(", ");
    say(
        format!("Branch {issue} lolos review tapi bentrok dengan {dev} di: {files}. Kalau git status bilang folder ini masih di tengah rebase, selesaikan (git rebase --continue) atau batalkan (git rebase --abort) dulu. Lalu gabungkan {dev} ke {issue} di folder ini dengan git merge {dev}, bukan rebase, dan selesaikan konfliknya. Lockfile (Cargo.lock, package-lock.json…): ambil versi {dev} (git checkout --theirs) lalu biarkan build menulisnya ulang. Jalankan tes, commit, lalu lapor selesai lagi."),
        format!("Branch {issue} passed review but conflicts with {dev} in: {files}. If git status says this folder is in the middle of a rebase, finish it (git rebase --continue) or abort it (git rebase --abort) first. Then merge {dev} into {issue} in this folder with git merge {dev}, not a rebase, and resolve the conflicts. Lockfiles (Cargo.lock, package-lock.json…): take the {dev} version (git checkout --theirs) and let the build rewrite it. Run the tests, commit, then report selesai again."),
    )
}

/// A done card's folder goes once no session works in it (its own sessions
/// are stopped first); its branch stays. True when the card changed.
pub(super) fn tidy(p: &mut Pipeline) -> bool {
    let mut dirty = false;
    let mut lines = Vec::new();
    for c in p.cards.iter_mut().filter(|c| c.status == "selesai" && !c.folder.is_empty()) {
        let folder = PathBuf::from(&c.folder);
        if !folder.is_dir() || !worktrees::is_ours(&c.folder) {
            c.folder.clear();
            dirty = true;
            continue;
        }
        let inside = worktrees::norm(&c.folder);
        let live: Vec<String> = sessions::list()
            .into_iter()
            .filter(|x| x.alive && (worktrees::norm(&x.cwd) == inside || worktrees::norm(&x.cwd).starts_with(&format!("{inside}/"))))
            .map(|x| x.id)
            .collect();
        if !live.is_empty() {
            // The card is done: the sessions it started there have nothing left to do.
            for id in live {
                if let Some(s) = sessions::live(&id) {
                    s.pty.kill();
                }
            }
            continue;
        }
        // Tried once: a folder something else still holds is left for the owner (Worktree panel).
        lines.push(match worktrees::release(&folder) {
            Ok(()) => format!("{}: folder kerja dihapus, branch {} tetap ada", c.id, issue_branch(c)),
            Err(e) => format!("{}: folder {} belum bisa dihapus ({e}); hapus dari panel Worktree", c.id, c.folder),
        });
        c.folder.clear();
        dirty = true;
    }
    for line in lines {
        p.log(line);
    }
    dirty
}

/// The worktree of ours the card's branch is in, kept so it can go once the
/// card is done ("" for a folder Jarwo did not make).
pub(super) fn folder(root: &Path, c: &Card) -> String {
    let Some(dir) = worktrees::checked_out(root, &issue_branch(c)) else { return String::new() };
    let text = dir.display().to_string();
    if worktrees::is_ours(&text) { text } else { String::new() }
}

/// The last line once every card is done: where the work is.
pub(super) fn done_line(root: &Path, s: &Orchestration, p: &Pipeline) -> Option<String> {
    if !active(root, s) || !worktrees::has_branch(root, &dev_branch(p)) {
        return None;
    }
    let base = worktrees::git_ok(root, &["config", &format!("branch.{}.jarwobase", dev_branch(p))]).unwrap_or_default();
    let into = if base.is_empty() { String::new() } else { format!(" ke {base}") };
    Some(format!("Semua issue ada di branch {}. Buat satu PR dari branch itu{into} (panel Worktree).", dev_branch(p)))
}
