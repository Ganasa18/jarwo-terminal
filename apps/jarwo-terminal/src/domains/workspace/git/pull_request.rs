//! The Pull request tab: what a PR from the current branch would hold, the
//! checks before it is made, and making it with the GitHub CLI (`gh`).

use std::path::Path;

use serde::Serialize;

use super::parse::{self, Commit};
use super::{default_branch, push, repo, valid_branch};
use crate::domains::agent::host;
use crate::domains::workspace::worktrees::{exec, git, git_ok};

#[derive(Serialize)]
pub struct Open {
    pub number: u32,
    pub url: String,
    pub title: String,
    /// "OPEN", "MERGED", "CLOSED".
    pub state: String,
}

#[derive(Serialize)]
pub struct Info {
    pub branch: String,
    pub base: String,
    /// The commits a PR into `base` would hold (newest first).
    pub commits: Vec<Commit>,
    pub files: u32,
    pub add: u32,
    pub del: u32,
    /// None when this git cannot tell (older than 2.38).
    pub conflicts: Option<bool>,
    /// Commits not on the remote yet: pushed first.
    pub unpushed: u32,
    /// "ok", "login" (gh is there but not signed in) or "missing".
    pub gh: String,
    /// A PR already open for this branch.
    pub open: Option<Open>,
}

fn gh_state(root: &Path) -> (String, Option<std::path::PathBuf>) {
    let Some(gh) = host::find_on_path("gh") else { return ("missing".into(), None) };
    let ok = exec(&gh, &["auth".into(), "status".into()], root, 20).is_ok();
    (if ok { "ok" } else { "login" }.into(), Some(gh))
}

/// The ref a base is compared with: origin's copy when there is one.
fn base_ref(root: &Path, base: &str) -> String {
    let remote = format!("origin/{base}");
    if git_ok(root, &["rev-parse", "-q", "--verify", &format!("refs/remotes/{remote}")]).is_some() {
        remote
    } else {
        base.to_string()
    }
}

pub fn info(path: &str, base: &str) -> Result<Info, String> {
    let root = repo(path)?;
    let branch = git_ok(&root, &["symbolic-ref", "--short", "-q", "HEAD"]).ok_or("Tidak sedang di branch mana pun")?;
    let base = if base.trim().is_empty() { default_branch(&root) } else { base.trim().to_string() };
    if !base.is_empty() {
        valid_branch(&root, &base)?;
    }
    let against = base_ref(&root, &base);
    let range = format!("{against}..HEAD");
    let commits = if base.is_empty() || base == branch { Vec::new() } else { parse::commits(&git(&root, &["log", parse::LOG_FORMAT, "-n50", &range], 30).unwrap_or_default()) };
    let (files, add, del) = parse::shortstat(&git(&root, &["diff", "--shortstat", &format!("{against}...HEAD")], 30).unwrap_or_default());
    let conflicts = match git(&root, &["merge-tree", "--write-tree", "--name-only", &against, "HEAD"], 30) {
        Ok(_) => Some(false),
        Err(e) if e.lines().next().is_some_and(|l| l.len() == 40 && l.bytes().all(|b| b.is_ascii_hexdigit())) => Some(true),
        Err(_) => None,
    };
    let upstream = git_ok(&root, &["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"]);
    let unpushed = match upstream {
        Some(_) => git_ok(&root, &["rev-list", "--count", "@{u}..HEAD"]),
        None => git_ok(&root, &["rev-list", "--count", "HEAD", "--not", "--remotes"]),
    }
    .and_then(|s| s.parse().ok())
    .unwrap_or(0);
    let (gh, program) = gh_state(&root);
    let open = match (&program, gh.as_str()) {
        (Some(program), "ok") => open_pr(program, &root),
        _ => None,
    };
    Ok(Info { branch, base, commits, files, add, del, conflicts, unpushed, gh, open })
}

fn open_pr(gh: &Path, root: &Path) -> Option<Open> {
    let text = exec(gh, &["pr".into(), "view".into(), "--json".into(), "number,url,title,state".into()], root, 30).ok()?;
    let v: serde_json::Value = serde_json::from_str(&text).ok()?;
    Some(Open { number: v["number"].as_u64()? as u32, url: v["url"].as_str()?.into(), title: v["title"].as_str().unwrap_or("").into(), state: v["state"].as_str().unwrap_or("OPEN").into() })
}

/// Pushes the branch, then opens the pull request; its number and link.
pub fn create(path: &str, base: &str, title: &str, body: &str, draft: bool) -> Result<Open, String> {
    let root = repo(path)?;
    valid_branch(&root, base)?;
    let title = title.trim();
    if title.is_empty() {
        return Err("Tulis judul pull request dulu".into());
    }
    let gh = host::find_on_path("gh").ok_or("GitHub CLI (gh) tidak ada di PC ini. Pasang dari cli.github.com, lalu gh auth login.")?;
    let branch = push(path)?;
    let mut args: Vec<String> = ["pr", "create", "--base", base, "--head", &branch, "--title", title, "--body", body].map(String::from).to_vec();
    if draft {
        args.push("--draft".into());
    }
    let out = exec(&gh, &args, &root, 120)?;
    let url = out.lines().rev().find(|l| l.starts_with("http")).unwrap_or(out.trim()).trim().to_string();
    Ok(Open { number: parse::pr_number(&url), url, title: title.to_string(), state: "OPEN".into() })
}

/// The branch's pull request in the browser (`gh pr view --web`).
pub fn open_web(path: &str) -> Result<(), String> {
    let root = repo(path)?;
    let gh = host::find_on_path("gh").ok_or("GitHub CLI (gh) tidak ada di PC ini")?;
    exec(&gh, &["pr".into(), "view".into(), "--web".into()], &root, 30).map(|_| ())
}
