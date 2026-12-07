//! For the editor (Kode): who last changed each line of a file, and the
//! file's own history. Both run in the folder the editor opened, so the
//! file's path is relative to it.

use super::parse::{self, Blame, Commit};
use super::{folder, plain_file};
use crate::domains::workspace::worktrees::git;

/// The working copy's lines (lines not committed yet carry the all-zero hash).
pub fn blame(path: &str, file: &str) -> Result<Blame, String> {
    let dir = folder(path)?;
    let file = plain_file(file)?;
    Ok(parse::blame(&git(&dir, &["blame", "--porcelain", "-w", "--", file], 30)?))
}

/// The commits that changed a file, renames followed.
pub fn file_log(path: &str, file: &str) -> Result<Vec<Commit>, String> {
    let dir = folder(path)?;
    let file = plain_file(file)?;
    Ok(parse::commits(&git(&dir, &["log", "--follow", "-n50", parse::LOG_FORMAT, "--", file], 30)?))
}
