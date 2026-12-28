//! Pull requests and issues for the phone, through the GitHub CLI (`gh`) and
//! the account signed in on this PC: read them with their commits, changes
//! and comments, and write a comment, a review or an issue, or merge.
//! Contract: docs/mobile/github.md.

mod query;
mod shape;
#[cfg(test)]
mod tests;

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::Duration;

use serde_json::{json, Value};

use super::files::workspace_root;
use super::worktrees::exec_input;
use crate::domains::agent::host;

pub fn handles(kind: &str) -> bool {
    matches!(
        kind,
        "github_list" | "github_pr" | "github_issue" | "github_files" | "github_comment" | "github_review" | "github_reply" | "github_solve" | "github_merge" | "github_issue_new"
    )
}

/// Called only on the paired socket.
pub fn phone(body: &Value) -> Result<Value, String> {
    let root = workspace_root(body["root"].as_str().unwrap_or_default())?;
    let repo = Repo::of(&root)?;
    let mut reply = match body["type"].as_str().unwrap_or_default() {
        "github_list" => repo.list(body)?,
        "github_pr" => repo.pull(number(body)?)?,
        "github_issue" => shape::issue(&repo.graph(query::ISSUE, json!({ "n": number(body)? }))?).ok_or("Issue ini tidak ada")?,
        "github_files" => repo.files(body)?,
        "github_comment" => repo.post(&format!("issues/{}/comments", number(body)?), json!({ "body": text(body)? }))?,
        "github_reply" => {
            let comment = body["comment"].as_u64().ok_or("Komentar tidak dikenal")?;
            repo.post(&format!("pulls/{}/comments/{comment}/replies", number(body)?), json!({ "body": text(body)? }))?
        }
        "github_review" => repo.post(&format!("pulls/{}/reviews", number(body)?), review(body)?)?,
        "github_solve" => repo.solve(body)?,
        "github_merge" => repo.merge(body)?,
        "github_issue_new" => {
            let title = body["title"].as_str().unwrap_or_default().trim();
            if title.is_empty() {
                return Err("Tulis judul issue dulu".into());
            }
            repo.post("issues", json!({ "title": title, "body": body["text"].as_str().unwrap_or_default() }))?
        }
        other => return Err(format!("tidak dikenal: {other}")),
    };
    reply["type"] = body["type"].clone();
    reply["request_id"] = body["request_id"].clone();
    Ok(reply)
}

fn number(body: &Value) -> Result<u64, String> {
    body["number"].as_u64().filter(|n| *n > 0 && *n <= i32::MAX as u64).ok_or("Nomor tidak dikenal".into())
}

fn text(body: &Value) -> Result<&str, String> {
    body["text"].as_str().map(str::trim).filter(|t| !t.is_empty()).ok_or("Tulis komentarnya dulu".into())
}

/// A commit's full id, never anything that could change the address asked.
fn sha(body: &Value) -> Result<&str, String> {
    body["sha"].as_str().filter(|s| (7..=64).contains(&s.len()) && s.bytes().all(|b| b.is_ascii_hexdigit())).ok_or("Commit tidak dikenal".into())
}

/// The review GitHub takes: the verdict, a note, and the comments on lines,
/// all on the commit the owner read.
fn review(body: &Value) -> Result<Value, String> {
    let event = match body["verdict"].as_str().unwrap_or_default() {
        "approve" => "APPROVE",
        "changes" => "REQUEST_CHANGES",
        "comment" => "COMMENT",
        _ => return Err("Pilih dulu hasil review-nya".into()),
    };
    let note = body["text"].as_str().unwrap_or_default().trim();
    let mut comments = Vec::new();
    for c in body["comments"].as_array().map(Vec::as_slice).unwrap_or_default() {
        let (Some(path), Some(line), Ok(said)) = (c["path"].as_str(), c["line"].as_u64(), text(c)) else {
            return Err("Ada komentar baris yang tidak lengkap".into());
        };
        let side = if c["side"] == "old" { "LEFT" } else { "RIGHT" };
        comments.push(json!({ "path": path, "line": line, "side": side, "body": said }));
    }
    if note.is_empty() && (event == "REQUEST_CHANGES" || event == "COMMENT" && comments.is_empty()) {
        return Err("Tulis catatannya dulu".into());
    }
    Ok(json!({ "commit_id": sha(body)?, "event": event, "body": note, "comments": comments }))
}

struct Repo {
    gh: PathBuf,
    root: PathBuf,
    owner: String,
    name: String,
}

impl Repo {
    /// The repository `gh` means in this folder (a fork's parent when that
    /// was chosen). Asked once for each folder.
    fn of(root: &Path) -> Result<Self, String> {
        static KNOWN: Mutex<Option<HashMap<PathBuf, String>>> = Mutex::new(None);
        let gh = host::find_on_path("gh").ok_or("GitHub CLI (gh) tidak ada di PC ini. Pasang dari cli.github.com, lalu gh auth login.")?;
        let known = KNOWN.lock().unwrap().get_or_insert_default().get(root).cloned();
        let full = match known {
            Some(full) => full,
            None => {
                let args = ["repo", "view", "--json", "nameWithOwner", "--jq", ".nameWithOwner"].map(String::from);
                let full = exec_input(&gh, &args, None, root, 30).map_err(|e| said(&e))?.trim().to_string();
                KNOWN.lock().unwrap().get_or_insert_default().insert(root.to_path_buf(), full.clone());
                full
            }
        };
        let (owner, name) = full.split_once('/').ok_or("Proyek ini tidak ada di GitHub")?;
        Ok(Self { gh, root: root.to_path_buf(), owner: owner.into(), name: name.into() })
    }

    /// `gh api` with the body on stdin: a long comment does not fit in a
    /// command line on Windows, and nothing in it can become an argument.
    fn api(&self, method: &str, path: &str, body: Option<&Value>) -> Result<Value, String> {
        let mut args = vec!["api".to_string(), path.into(), "--method".into(), method.into()];
        if body.is_some() {
            args.extend(["--input".into(), "-".into()]);
        }
        let out = exec_input(&self.gh, &args, body.map(|b| b.to_string().into_bytes()), &self.root, 60).map_err(|e| said(&e))?;
        if out.trim().is_empty() {
            return Ok(json!({}));
        }
        serde_json::from_str(&out).map_err(|_| "Jawaban GitHub tidak terbaca".into())
    }

    fn graph(&self, query: &str, mut variables: Value) -> Result<Value, String> {
        variables["owner"] = json!(self.owner);
        variables["name"] = json!(self.name);
        let mut answer = self.api("POST", "graphql", Some(&json!({ "query": query, "variables": variables })))?;
        Ok(answer["data"].take())
    }

    fn rest(&self, path: &str) -> String {
        format!("repos/{}/{}/{path}", self.owner, self.name)
    }

    /// Writes, and answers nothing the phone has to read: it asks again.
    fn post(&self, path: &str, body: Value) -> Result<Value, String> {
        let made = self.api("POST", &self.rest(path), Some(&body))?;
        Ok(json!({ "number": made["number"] }))
    }

    fn list(&self, body: &Value) -> Result<Value, String> {
        let issues = body["kind"] == "issue";
        let words = body["query"].as_str().unwrap_or_default().trim();
        let ask = || {
            if words.is_empty() {
                let (query, states) = match (issues, body["state"] == "closed") {
                    (false, false) => (query::PULLS, "OPEN"),
                    (false, true) => (query::PULLS, "MERGED"),
                    (true, false) => (query::ISSUES, "OPEN"),
                    (true, true) => (query::ISSUES, "CLOSED"),
                };
                self.graph(query, json!({ "states": [states] }))
            } else {
                let kind = if issues { "issue" } else { "pr" };
                self.graph(query::SEARCH, json!({ "q": format!("repo:{}/{} is:{kind} sort:updated {words}", self.owner, self.name) }))
            }
        };
        let mut data = ask()?;
        // GitHub works out whether a pull request can be merged when asked.
        if !issues && shape::unknown_merge(&data) {
            std::thread::sleep(Duration::from_millis(1500));
            data = ask()?;
        }
        let mut reply = shape::list(&data);
        reply["repo"] = json!(format!("{}/{}", self.owner, self.name));
        Ok(reply)
    }

    fn pull(&self, number: u64) -> Result<Value, String> {
        let ask = || self.graph(query::PULL, json!({ "n": number }));
        let mut data = ask()?;
        if data["repository"]["pullRequest"]["state"] == "OPEN" && data["repository"]["pullRequest"]["mergeable"] == "UNKNOWN" {
            std::thread::sleep(Duration::from_millis(1500));
            data = ask()?;
        }
        shape::pull(&data).ok_or("Pull request ini tidak ada".into())
    }

    /// The changes of a commit (`sha`) or of a whole pull request (`number`).
    fn files(&self, body: &Value) -> Result<Value, String> {
        if body["sha"].is_string() {
            let commit = self.api("GET", &self.rest(&format!("commits/{}", sha(body)?)), None)?;
            return Ok(shape::files(&commit["files"]));
        }
        Ok(shape::files(&self.api("GET", &self.rest(&format!("pulls/{}/files?per_page=100", number(body)?)), None)?))
    }

    fn solve(&self, body: &Value) -> Result<Value, String> {
        let thread = body["thread"].as_str().filter(|t| !t.is_empty()).ok_or("Komentar tidak dikenal")?;
        let query = if body["solved"] == false { query::UNSOLVE } else { query::SOLVE };
        self.api("POST", "graphql", Some(&json!({ "query": query, "variables": { "id": thread } })))?;
        Ok(json!({}))
    }

    /// Only the commit the owner saw: when something was pushed since,
    /// GitHub refuses.
    fn merge(&self, body: &Value) -> Result<Value, String> {
        let method = body["method"].as_str().filter(|m| matches!(*m, "merge" | "squash" | "rebase")).ok_or("Cara menggabungkan tidak dikenal")?;
        self.api("PUT", &self.rest(&format!("pulls/{}/merge", number(body)?)), Some(&json!({ "sha": sha(body)?, "merge_method": method })))?;
        Ok(json!({}))
    }
}

/// What went wrong, for the owner: gh's own words, or what to do about it.
fn said(error: &str) -> String {
    let plain = error.trim().trim_start_matches("gh: ");
    let low = plain.to_lowercase();
    if low.contains("gh auth login") || low.contains("http 401") {
        "Masuk dulu ke GitHub di PC: jalankan gh auth login".into()
    } else if low.contains("no git remotes") || low.contains("none of the git remotes") || low.contains("not a git repository") {
        "Proyek ini tidak ada di GitHub".into()
    } else if low.contains("error connecting") || low.contains("dial tcp") {
        "PC tidak bisa menghubungi GitHub. Cek internetnya.".into()
    } else if low.contains("head branch was modified") {
        "Ada commit baru di pull request ini. Muat ulang, lalu baca lagi sebelum menggabungkan.".into()
    } else {
        plain.lines().next().unwrap_or("GitHub menolak permintaan ini").to_string()
    }
}
