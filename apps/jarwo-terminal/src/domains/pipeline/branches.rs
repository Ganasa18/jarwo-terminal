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

/// The card's branch: in a chain, the one its first card began (chain.rs),
/// also after the chain was merged and QA sends one of its cards back.
pub fn issue_branch(c: &Card) -> String {
    let merged = (!c.on_branch.is_empty()).then_some(&c.on_branch);
    format!("issue/{}", c.chain.first().or(merged).unwrap_or(&c.id))
}

/// The commit the card's work is at now: its branch, else the workspace's
/// HEAD (empty outside git), for a re-review's diff.
pub(super) fn head(root: &Path, s: &Orchestration, c: &Card) -> String {
    let at = if s.branch_per_issue && worktrees::has_branch(root, &issue_branch(c)) { issue_branch(c) } else { "HEAD".to_string() };
    worktrees::git_ok(root, &["rev-parse", "--short=12", &at]).unwrap_or_default()
}

/// Use managed worktrees only at the root of an opted-in repository.
pub(super) fn active(root: &Path, s: &Orchestration) -> bool {
    s.branch_per_issue
        && root.join(".git").exists()
        && worktrees::git_ok(root, &["rev-parse", "--show-toplevel"]).is_some_and(|top| worktrees::norm(&top) == worktrees::norm(&root.display().to_string()))
}

/// The fallback checkout has no isolation. Do not start a second writer
/// there or modify a revision another session is checking.
pub(super) fn shared_busy(root: &Path, s: &Orchestration, p: &Pipeline) -> bool {
    busy(p) > 0 && !active(root, s)
}

/// A commit identifies a verdict. Its tree also catches empty commits and A→B→A.
/// A shared checkout may contain uncommitted work. Include local edits, excluding
/// the board's own writes. Never stage, stash or modify the user's index here.
pub(super) fn snapshot(here: &Path) -> Result<(String, String), String> {
    use sha2::{Digest, Sha256};
    if !here.ancestors().any(|p| p.join(".git").exists()) {
        return Ok(Default::default());
    }
    let log = worktrees::git(here, &["log", "-1", "--format=%H:%T"], 15)?;
    let (head, tree) = log.trim().split_once(':').ok_or("HEAD tidak terbaca")?;
    let exclude = ":(exclude)docs/spec/*/pipeline.json";
    let status = worktrees::git(here, &["status", "--porcelain", "--no-renames", "-z", "-uall", "--", ".", exclude], 15)?;
    if status.is_empty() {
        return Ok((head.into(), tree.into()));
    }
    let mut hash = Sha256::new();
    hash.update(tree);
    hash.update(&status);
    // Stream changed files rather than materializing a binary patch. Deleted
    // paths and their original contents are covered by status and HEAD.
    for entry in status.split_terminator('\0') {
        let file = entry.get(3..).ok_or("Status git tidak valid")?;
        let path = here.join(file);
        if entry[..2].contains('D') && !path.exists() { continue; }
        let meta = path.symlink_metadata().map_err(|e| e.to_string())?;
        if !meta.is_file() {
            return Err(format!("Tidak dapat memeriksa {file}"));
        }
        hash.update(meta.len().to_le_bytes());
        let mut input = std::fs::File::open(path).map_err(|e| e.to_string())?;
        std::io::copy(&mut input, &mut hash).map_err(|e| e.to_string())?;
    }
    Ok((head.into(), format!("dirty-{:x}", hash.finalize())))
}

/// The folder a card's work is in now; never made here.
pub(super) fn work_dir(root: &Path, s: &Orchestration, c: &Card) -> Result<PathBuf, String> {
    if !active(root, s) {
        return Ok(root.to_path_buf());
    }
    let branch = issue_branch(c);
    worktrees::checked_out(root, &branch).ok_or_else(|| format!("Worktree {branch} tidak tersedia"))
}

pub(super) fn current(root: &Path, s: &Orchestration, p: &Pipeline, c: &Card, qa: bool) -> Result<(String, String), String> {
    let here = if active(root, s) {
        let branch = if qa { dev_branch(p) } else { issue_branch(c) };
        worktrees::checked_out(root, &branch).ok_or_else(|| format!("Worktree {branch} tidak tersedia"))?
    } else {
        root.to_path_buf()
    };
    snapshot(&here)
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
pub(super) fn merge(root: &Path, s: &Orchestration, p: &Pipeline, c: &Card, approved: Option<&str>) -> Result<String, Unmerged> {
    if approved.is_none() && (!active(root, s) || !worktrees::has_branch(root, &issue_branch(c))) {
        return Ok(String::new());
    }
    let dev = dev_dir(root, p).map_err(Unmerged::Failed)?;
    // Merging a moving branch would also auto-commit later, unreviewed edits.
    let from = approved.map(str::to_string).unwrap_or_else(|| issue_branch(c));
    match worktrees::merge_branch(&dev, &from, &format!("{}: {}", c.id, c.title)) {
        Ok(()) => Ok(format!("{} digabung ke {}", issue_branch(c), dev_branch(p))),
        Err(MergeFail::Conflict(files)) => Err(Unmerged::Conflict(files)),
        Err(MergeFail::Error(e)) => Err(Unmerged::Failed(e)),
    }
}

/// Only the owner can accept edits to evaluation policy or removal of
/// existing tests, unless no card waits for them. New test coverage is fine, and an edited test is once the
/// AI reviewer's `report` gives a reason for it (test_edits.rs). This is
/// intentionally limited to managed branches, where the baseline is known.
pub(super) fn checked_change(root: &Path, s: &Orchestration, p: &Pipeline, c: &Card, report: &str) -> Result<Option<String>, String> {
    if !active(root, s) { return Ok(None); }
    let (head, tree) = if c.reviewer.is_empty() {
        current(root, s, p, c, false)?
    } else {
        (c.review_revision.clone(), c.verification_tree.clone())
    };
    if c.security_head.as_ref().is_some_and(|scanned| scanned != &head) {
        return Err("Safe Anything: revision changed before merge.".into());
    }
    let alone = versions::alone(s);
    // The commit is what is merged. Its worker was asked about the rest once (versions.rs).
    let known = alone && c.versions.iter().any(|v| v.commit == head);
    if head.is_empty() || tree.is_empty() || (tree.starts_with("dirty-") && !known) {
        return Err("Periksa perubahan yang belum di-commit sebelum menggabungkan.".into());
    }
    if package::nothing_changed(root, s, p, c) {
        return Ok(Some(head));
    }
    let Some(edits) = test_edits::between(root, &dev_branch(p), &head, c.security_head.is_some())? else {
        // What it asks for is there already, and a reviewer found so.
        if alone && (!c.reviewer.is_empty() || known) { return Ok(Some(head)); }
        return Err("Tidak ada perubahan terhadap cabang integrasi. Periksa hasil pekerjaan.".into());
    };
    let report = if alone && c.reviewer.is_empty() { "" } else { report };
    let all = if alone { format!("{report}\n{}", c.reasons.join("\n")) } else { report.to_string() };
    if let Some(why) = test_edits::objection(&edits, (alone || !c.reviewer.is_empty()).then_some(all.as_str()), alone) {
        return Err(why);
    }
    Ok(Some(head))
}

/// The files where the card's committed work conflicts with the dev branch as
/// it is now, and that dev commit. Read from git's objects alone: the dev
/// folder (QA may run the app there) is not touched.
pub(super) fn conflicts(root: &Path, s: &Orchestration, p: &Pipeline, c: &Card) -> Option<(String, Vec<String>)> {
    if !active(root, s) {
        return None;
    }
    let (dev, issue) = (dev_branch(p), issue_branch(c));
    let base = worktrees::git_ok(root, &["merge-base", &dev, &issue])?;
    let tip = worktrees::git_ok(root, &["rev-parse", &dev])?;
    if base.is_empty() || base == tip {
        return None;
    }
    let merged = worktrees::git(root, &["merge-tree", &base, &dev, &issue], 30).ok()?;
    let files = conflicting(&merged);
    (!files.is_empty()).then(|| (tip.get(..9).unwrap_or(&tip).to_string(), files))
}

/// The files with conflict marks in `git merge-tree <base> <ours> <theirs>`:
/// each file's block starts with its "  our <mode> <sha> <path>" lines, then
/// its merged text as a diff.
pub(super) fn conflicting(merged: &str) -> Vec<String> {
    let (mut file, mut out) = (String::new(), Vec::new());
    for line in merged.lines() {
        if let Some(entry) = ["  base ", "  our ", "  their ", "  result "].iter().find_map(|k| line.strip_prefix(k)) {
            if let Some(path) = entry.trim_start().splitn(3, ' ').nth(2) {
                file = path.to_string();
            }
        } else if line.starts_with("+<<<<<<< .our") && !out.contains(&file) {
            out.push(file.clone());
        }
    }
    out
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
        format!("Branch {issue} lolos review tapi bentrok dengan {dev} di: {files}. Kalau git status bilang folder ini masih di tengah rebase, selesaikan (git rebase --continue) atau batalkan (git rebase --abort) dulu. Lalu gabungkan {dev} ke {issue} di folder ini dengan git merge {dev}, bukan rebase, dan selesaikan konfliknya. Lockfile (Cargo.lock, package-lock.json…): ambil versi {dev} (git checkout --theirs) lalu biarkan build menulisnya ulang. Jalankan hanya tes untuk file yang bentrok dan yang memakainya, bukan seluruh tes, commit, lalu lapor selesai lagi."),
        format!("Branch {issue} passed review but conflicts with {dev} in: {files}. If git status says this folder is in the middle of a rebase, finish it (git rebase --continue) or abort it (git rebase --abort) first. Then merge {dev} into {issue} in this folder with git merge {dev}, not a rebase, and resolve the conflicts. Lockfiles (Cargo.lock, package-lock.json…): take the {dev} version (git checkout --theirs) and let the build rewrite it. Run only the tests for the files in conflict and what uses them, not the whole suite, commit, then report selesai again."),
    )
}

/// The same, answered to a worker's own report, before any review.
pub(super) fn early_conflict(p: &Pipeline, c: &Card, files: &[String]) -> String {
    let (issue, dev, files) = (issue_branch(c), dev_branch(p), files.join(", "));
    say(
        format!("Belum diterima: {issue} bentrok dengan {dev} di: {files}. Kartu lain sudah masuk ke {dev} sejak kamu mulai. Commit pekerjaanmu, jalankan git merge {dev} di folder ini (bukan rebase), dan selesaikan konfliknya dengan mempertahankan kedua sisi. Lockfile: ambil versi {dev} (git checkout --theirs) lalu biarkan build menulisnya ulang. Jalankan hanya tes untuk file yang bentrok dan yang memakainya, bukan seluruh tes, commit, lalu lapor selesai lagi."),
        format!("Not accepted yet: {issue} conflicts with {dev} in: {files}. Other issues went into {dev} since you started. Commit your work, run git merge {dev} in this folder (not a rebase), and resolve the conflicts keeping both sides. Lockfiles: take the {dev} version (git checkout --theirs) and let the build rewrite it. Run only the tests for the files in conflict and what uses them, not the whole suite, commit, then report selesai again."),
    )
}

/// The running sessions that work in this folder.
pub(super) fn sessions_in(folder: &Path) -> Vec<String> {
    let inside = worktrees::norm(&folder.display().to_string());
    sessions::list()
        .into_iter()
        .filter(|x| x.alive && (worktrees::norm(&x.cwd) == inside || worktrees::norm(&x.cwd).starts_with(&format!("{inside}/"))))
        .map(|x| x.id)
        .collect()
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
        let live = sessions_in(&folder);
        if !live.is_empty() {
            // The card is done: the sessions it started there have nothing left to do.
            for id in live {
                if let Some(s) = sessions::live(&id) {
                    s.pty.kill();
                }
            }
            continue;
        }
        // A later edit is outside the approved commit. Never force-remove it.
        if !worktrees::git_ok(&folder, &["status", "--porcelain"]).is_some_and(|s| s.is_empty()) {
            lines.push((c.id.clone(), "folder_changed", c.folder.clone(), format!("{}: periksa perubahan lokal di {} sebelum menghapus worktree.", c.id, c.folder)));
            c.folder.clear();
            dirty = true;
            continue;
        }
        // Tried once: a folder something else still holds is left for the owner (Worktree panel).
        let branch = crate::domains::workspace::projects::branch(&folder);
        lines.push(match worktrees::release(&folder) {
            Ok(()) => (c.id.clone(), "folder_gone", branch.clone(), format!("{}: folder kerja dihapus, branch {branch} tetap ada", c.id)),
            Err(e) => (c.id.clone(), "folder_kept", c.folder.clone(), format!("{}: folder {} belum bisa dihapus ({e}); hapus dari panel Worktree", c.id, c.folder)),
        });
        c.folder.clear();
        dirty = true;
    }
    for (id, what, arg, line) in lines {
        p.event(&id, what, &[&arg], line);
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
