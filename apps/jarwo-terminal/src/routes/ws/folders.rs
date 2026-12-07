//! Folder picker for the phone's new-session sheet: the workspaces, the
//! subfolders of one of them, or folders matching a name across all of them.
//! Nothing outside a workspace the owner listed on the PC is shown.

use std::path::{Path, PathBuf};

use serde_json::{json, Value};

use crate::domains::workspace::projects;

/// How deep a name search walks below each workspace, and how much.
const DEPTH: usize = 4;
const VISIT_LIMIT: usize = 20_000;
const MATCH_LIMIT: usize = 40;

/// Folders a search never enters: build output, dependencies, VCS data.
const SKIP: &[&str] = &["node_modules", "target", ".git", "dist", "build", ".venv", "venv", "__pycache__", ".dart_tool"];

pub async fn route(req: &super::Request) -> Option<Vec<Value>> {
    let (request_id, path, query) = (req.request_id.clone(), req.text("path"), req.text("query"));
    Some(vec![super::blocking(&req.request_id, move || Ok(reply(&request_id, &path, &query))).await])
}

pub fn reply(request_id: &str, path: &str, query: &str) -> Value {
    let roots = roots();
    let result = if !query.trim().is_empty() {
        Ok(search(&roots, query.trim()))
    } else if !path.is_empty() {
        children(&roots, Path::new(path))
    } else {
        Ok(roots.iter().map(|r| item(r, true)).collect())
    };
    match result {
        Ok(items) => json!({ "type": "folders", "request_id": request_id, "items": items }),
        Err(message) => json!({ "type": "error", "request_id": request_id, "message": message }),
    }
}

/// The workspaces, resolved and without duplicates.
fn roots() -> Vec<PathBuf> {
    let mut roots: Vec<PathBuf> = Vec::new();
    for w in projects::workspaces() {
        if let Ok(p) = std::fs::canonicalize(&w.path) {
            if !roots.contains(&p) {
                roots.push(p);
            }
        }
    }
    roots
}

/// Whether [path] lies in one of the workspaces; `..` and links are
/// resolved first, so neither leads out.
pub fn inside(path: &Path) -> bool {
    let Ok(real) = std::fs::canonicalize(path) else { return false };
    roots().iter().any(|r| real.starts_with(r))
}

fn children(roots: &[PathBuf], dir: &Path) -> Result<Vec<Value>, String> {
    let real = std::fs::canonicalize(dir).map_err(|_| "Folder tidak ditemukan".to_string())?;
    if !roots.iter().any(|r| real.starts_with(r)) {
        return Err("folder bukan workspace di PC".into());
    }
    Ok(projects::list(dir)?
        .into_iter()
        .filter(|n| n.dir && !n.name.starts_with('.'))
        .map(|n| item(Path::new(&n.path), false))
        .collect())
}

fn search(roots: &[PathBuf], query: &str) -> Vec<Value> {
    let needle = query.to_lowercase();
    let mut found = Vec::new();
    let mut visited = 0;
    for root in roots {
        let mut stack = vec![(root.clone(), 0usize)];
        while let Some((dir, depth)) = stack.pop() {
            let Ok(entries) = std::fs::read_dir(&dir) else { continue };
            for entry in entries.flatten() {
                visited += 1;
                if visited > VISIT_LIMIT || found.len() >= MATCH_LIMIT {
                    return found;
                }
                if !entry.file_type().map(|t| t.is_dir()).unwrap_or(false) {
                    continue;
                }
                let name = entry.file_name().to_string_lossy().to_string();
                if name.starts_with('.') || SKIP.contains(&name.as_str()) {
                    continue;
                }
                let path = entry.path();
                if name.to_lowercase().contains(&needle) {
                    found.push(item(&path, false));
                }
                if depth + 1 < DEPTH {
                    stack.push((path, depth + 1));
                }
            }
        }
    }
    found
}

fn item(path: &Path, workspace: bool) -> Value {
    json!({
        "name": projects::folder_name(path),
        "path": plain(path),
        "parent": path.parent().map(plain).unwrap_or_default(),
        "branch": git_branch(path),
        "workspace": workspace,
    })
}

/// `\\?\D:\Dev` from canonicalize → `D:\Dev`, the form the CLI and the
/// spawn rule expect.
fn plain(path: &Path) -> String {
    let text = path.display().to_string();
    text.strip_prefix(r"\\?\").map(str::to_string).unwrap_or(text)
}

/// The branch of a repo root, read from `.git/HEAD` (no git process: a
/// search lists many folders). Empty for a folder that is not a repo root.
fn git_branch(dir: &Path) -> String {
    let head = std::fs::read_to_string(dir.join(".git").join("HEAD")).unwrap_or_default();
    head.trim().strip_prefix("ref: refs/heads/").unwrap_or_default().to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Each test its own tree: tests run in parallel and remove theirs.
    fn tree(tag: &str) -> PathBuf {
        let root = std::env::temp_dir().join(format!("jarwo-folders-{tag}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        for dir in ["apps/jarwo-buddy/src", "apps/jarwo-hmi", "node_modules/jarwo-dep", "a/b/c/d/jarwo-deep"] {
            std::fs::create_dir_all(root.join(dir)).unwrap();
        }
        std::fs::create_dir_all(root.join("apps/jarwo-buddy/.git")).unwrap();
        std::fs::write(root.join("apps/jarwo-buddy/.git/HEAD"), "ref: refs/heads/main\n").unwrap();
        std::fs::canonicalize(root).unwrap()
    }

    #[test]
    fn search_finds_names_but_skips_dependencies_and_depth() {
        let root = tree("search");
        let found = search(&[root.clone()], "JARWO");
        let mut names: Vec<_> = found.iter().map(|v| v["name"].as_str().unwrap().to_string()).collect();
        names.sort();
        assert_eq!(names, ["jarwo-buddy", "jarwo-hmi"]);
        let buddy = found.iter().find(|v| v["name"] == "jarwo-buddy").unwrap();
        assert_eq!(buddy["branch"], "main");
        assert!(!buddy["path"].as_str().unwrap().starts_with(r"\\?\"));
        let _ = std::fs::remove_dir_all(root);
    }

    #[test]
    fn children_stay_inside_the_roots() {
        let root = tree("children");
        let apps = root.join("apps");
        assert!(children(&[apps.clone()], &apps.join("..").join("a")).is_err());
        assert!(children(&[apps.clone()], &apps).is_ok());
        let _ = std::fs::remove_dir_all(root);
    }
}
