//! A folder that holds several repos (not one itself): what is in it, so the
//! owner can add it as a parent folder (one agent across them all) or each
//! repo as a workspace of its own.

use std::path::Path;

use serde::Serialize;

use super::projects::{branch, folder_name, git, HEAVY};

#[derive(Serialize)]
pub struct Found {
    pub name: String,
    pub path: String,
    pub branch: String,
    /// Files changed and not committed.
    pub changes: u32,
    /// "Next.js", "Node", "Rust", "Flutter"… ("" when unknown).
    pub kind: String,
    /// Days since its last commit (None: no commit yet).
    pub idle_days: Option<u32>,
}

#[derive(Serialize)]
pub struct Scan {
    pub path: String,
    pub name: String,
    pub repos: Vec<Found>,
}

/// The repos right inside `dir` (a folder that is not a repo itself); at most 40.
pub fn scan(dir: &Path) -> Scan {
    let mut repos = Vec::new();
    if !dir.join(".git").exists() {
        let mut entries: Vec<_> = std::fs::read_dir(dir).map(|r| r.flatten().collect()).unwrap_or_default();
        entries.sort_by_key(|e| e.file_name().to_string_lossy().to_lowercase());
        for e in entries {
            let name = e.file_name().to_string_lossy().to_string();
            let path = e.path();
            if repos.len() >= 40 || !path.is_dir() || name.starts_with('.') || HEAVY.contains(&name.as_str()) || !path.join(".git").exists() {
                continue;
            }
            let changes = git(&path, &["status", "--porcelain"]).map(|s| s.lines().count() as u32).unwrap_or(0);
            let last: Option<i64> = git(&path, &["log", "-1", "--format=%ct"]).and_then(|s| s.trim().parse().ok());
            let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs() as i64).unwrap_or(0);
            repos.push(Found { branch: branch(&path), changes, kind: kind_of(&path), idle_days: last.map(|t| ((now - t).max(0) / 86_400) as u32), path: path.display().to_string(), name });
        }
    }
    Scan { path: dir.display().to_string(), name: folder_name(dir), repos }
}

/// What a repo is built with, from the files at its root.
pub fn kind_of(dir: &Path) -> String {
    let has = |f: &str| dir.join(f).exists();
    let package = std::fs::read_to_string(dir.join("package.json")).unwrap_or_default();
    let kind = if package.contains("\"next\"") {
        "Next.js"
    } else if !package.is_empty() {
        "Node"
    } else if has("pubspec.yaml") {
        "Flutter"
    } else if has("Cargo.toml") {
        "Rust"
    } else if has("go.mod") {
        "Go"
    } else if has("pyproject.toml") || has("requirements.txt") {
        "Python"
    } else {
        ""
    };
    kind.to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Two repos, a plain folder and node_modules: only the repos count, with what they are built with.
    #[test]
    fn a_parent_folder_lists_the_repos_in_it() {
        if crate::domains::agent::host::find_on_path("git").is_none() {
            return;
        }
        let dir = std::env::temp_dir().join(format!("jarwo-parent-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        for (name, file, body) in [("web", "package.json", "{\"dependencies\":{\"next\":\"15\"}}"), ("api", "Cargo.toml", "[package]")] {
            let repo = dir.join(name);
            std::fs::create_dir_all(&repo).unwrap();
            std::fs::write(repo.join(file), body).unwrap();
            git(&repo, &["init", "-q"]).unwrap();
        }
        std::fs::create_dir_all(dir.join("notes")).unwrap();
        std::fs::create_dir_all(dir.join("node_modules").join(".git")).unwrap();
        let scan = scan(&dir);
        assert_eq!(scan.repos.iter().map(|r| r.name.as_str()).collect::<Vec<_>>(), vec!["api", "web"]);
        assert_eq!(scan.repos[1].kind, "Next.js");
        assert_eq!(scan.repos[0].kind, "Rust");
        assert_eq!(scan.repos[1].changes, 1, "package.json is not committed");
        assert_eq!(scan.repos[1].idle_days, None, "no commit yet");
        // A repo itself is not a parent folder.
        assert!(super::scan(&dir.join("web")).repos.is_empty());
        let _ = std::fs::remove_dir_all(&dir);
    }
}
