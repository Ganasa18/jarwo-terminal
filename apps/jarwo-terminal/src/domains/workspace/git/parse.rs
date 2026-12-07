//! Reading git's output: status, counts, the log, blame and gh's links.

use std::collections::HashMap;

use serde::Serialize;

/// One commit, as the history, the PR's list and a file's history show it.
#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Commit {
    pub hash: String,
    pub parents: Vec<String>,
    pub author: String,
    pub email: String,
    /// Unix seconds.
    pub time: i64,
    pub subject: String,
    /// Branches and tags here: "HEAD -> main", "origin/main", "tag: v1".
    pub refs: Vec<String>,
    /// Co-authored-by trailers, joined (an agent that helped).
    pub coauthors: String,
}

/// The `--format` that `commits` reads (fields 0x1f, records 0x1e).
pub const LOG_FORMAT: &str = "--format=%H%x1f%P%x1f%an%x1f%ae%x1f%at%x1f%s%x1f%D%x1f%(trailers:key=Co-authored-by,valueonly,separator=%x2C)%x1e";

pub fn commits(text: &str) -> Vec<Commit> {
    text.split('\x1e')
        .filter_map(|record| {
            let f: Vec<&str> = record.trim_start_matches(['\n', '\r']).split('\x1f').collect();
            if f.len() < 7 || f[0].len() < 7 {
                return None;
            }
            Some(Commit {
                hash: f[0].to_string(),
                parents: f[1].split_whitespace().map(str::to_string).collect(),
                author: f[2].to_string(),
                email: f[3].to_string(),
                time: f[4].parse().unwrap_or(0),
                subject: f[5].to_string(),
                refs: f[6].split(", ").filter(|r| !r.is_empty()).map(str::to_string).collect(),
                coauthors: f.get(7).map(|s| s.trim().to_string()).unwrap_or_default(),
            })
        })
        .collect()
}

/// `rev-list --left-right --count HEAD...@{u}`: "ahead\tbehind".
pub fn ahead_behind(text: &str) -> (u32, u32) {
    let mut n = text.split_whitespace().map(|n| n.parse().unwrap_or(0));
    (n.next().unwrap_or(0), n.next().unwrap_or(0))
}

/// `status --porcelain=v1 -z` as `diff --name-status` lines ("M\tpath"), new files as "A".
pub fn status_as_name_status(porcelain: &str) -> String {
    let mut out = Vec::new();
    let mut parts = porcelain.split('\0');
    while let Some(entry) = parts.next() {
        if entry.len() < 4 {
            continue;
        }
        let (x, y) = (entry.as_bytes()[0] as char, entry.as_bytes()[1] as char);
        let path = &entry[3..];
        // A rename or copy: the old name follows; the new one counts.
        if x == 'R' || x == 'C' {
            parts.next();
        }
        let code = match (x, y) {
            ('?', _) | ('A', _) => 'A',
            ('D', _) | (_, 'D') => 'D',
            ('R', _) | ('C', _) => 'R',
            ('U', _) | (_, 'U') => 'U',
            _ => 'M',
        };
        out.push(format!("{code}\t{path}"));
    }
    out.join("\n")
}

/// "6 files changed, 124 insertions(+), 31 deletions(-)" → (6, 124, 31).
pub fn shortstat(text: &str) -> (u32, u32, u32) {
    let mut out = (0, 0, 0);
    for part in text.split(',') {
        let n = part.split_whitespace().next().and_then(|n| n.parse().ok()).unwrap_or(0);
        if part.contains("file") {
            out.0 = n;
        } else if part.contains("insertion") {
            out.1 = n;
        } else if part.contains("deletion") {
            out.2 = n;
        }
    }
    out
}

/// A pull request's number from its link (".../pull/42").
pub fn pr_number(url: &str) -> u32 {
    url.trim().trim_end_matches('/').rsplit('/').next().and_then(|n| n.parse().ok()).unwrap_or(0)
}

/// Who last changed a line, for the editor.
#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct BlameCommit {
    pub author: String,
    pub email: String,
    pub time: i64,
    pub summary: String,
}

#[derive(Serialize, Debug, PartialEq)]
pub struct Blame {
    /// By hash; the all-zero hash is a line not committed yet.
    pub commits: HashMap<String, BlameCommit>,
    /// Each line's commit (line 1 first).
    pub lines: Vec<String>,
}

/// `git blame --porcelain`.
pub fn blame(text: &str) -> Blame {
    let mut commits: HashMap<String, BlameCommit> = HashMap::new();
    let mut lines = Vec::new();
    let mut current = String::new();
    for line in text.lines() {
        if line.starts_with('\t') {
            lines.push(current.clone());
            continue;
        }
        let mut words = line.splitn(2, ' ');
        let key = words.next().unwrap_or("");
        let value = words.next().unwrap_or("").to_string();
        if key.len() == 40 && key.bytes().all(|b| b.is_ascii_hexdigit()) {
            current = key.to_string();
            commits.entry(current.clone()).or_insert(BlameCommit { author: String::new(), email: String::new(), time: 0, summary: String::new() });
            continue;
        }
        let Some(c) = commits.get_mut(&current) else { continue };
        match key {
            "author" => c.author = value,
            "author-mail" => c.email = value.trim_matches(['<', '>']).to_string(),
            "author-time" => c.time = value.parse().unwrap_or(0),
            "summary" => c.summary = value,
            _ => {}
        }
    }
    Blame { commits, lines }
}
