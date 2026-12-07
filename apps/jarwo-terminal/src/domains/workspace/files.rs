//! Files inside a workspace, for the Desain, Diagram and Import Graph views.
//! Only folders the owner added as workspaces are read (and never one
//! `api_tools` protects); the heavy folders (node_modules, target…) are
//! skipped, and every walk has a depth and a count limit.

use std::path::{Path, PathBuf};

use super::projects;
use super::projects::HEAVY;

/// The workspace folder `path` names, canonical. Anything else is refused.
pub fn workspace_root(path: &str) -> Result<PathBuf, String> {
    let plain = plain_path(path);
    // A workspace, or a repo of a parent folder (its worktrees, its files).
    let known = projects::is_listed(&plain);
    if !known {
        return Err("bukan folder workspace".into());
    }
    let root = Path::new(path).canonicalize().map_err(|e| e.to_string())?;
    if crate::infra::platform::refused(&root) {
        return Err("folder ini dilindungi".into());
    }
    Ok(root)
}

/// Files under `dir` that `keep` accepts, breadth first, sorted.
pub fn walk(dir: &Path, max_depth: usize, max_files: usize, keep: &dyn Fn(&Path) -> bool) -> Vec<PathBuf> {
    let mut out = Vec::new();
    let mut level = vec![dir.to_path_buf()];
    for _ in 0..=max_depth {
        let mut next = Vec::new();
        for folder in level {
            let Ok(entries) = std::fs::read_dir(&folder) else { continue };
            for entry in entries.flatten() {
                let path = entry.path();
                match entry.file_type() {
                    Ok(t) if t.is_dir() => {
                        let name = entry.file_name();
                        let name = name.to_string_lossy();
                        if !HEAVY.contains(&name.as_ref()) && !name.starts_with('.') || name == ".jarwo" {
                            next.push(path);
                        }
                    }
                    Ok(t) if t.is_file() && keep(&path) => {
                        out.push(path);
                        if out.len() >= max_files {
                            out.sort();
                            return out;
                        }
                    }
                    _ => {}
                }
            }
        }
        level = next;
    }
    out.sort();
    out
}

/// `\\?\D:\Dev` from canonicalize as `D:\Dev`, the form programs and people
/// expect: a CLI given the long form as its folder may build names from it, and
/// `?` is not allowed in a Windows file name (Pi cannot start at all).
pub fn plain_path(path: &str) -> String {
    if let Some(unc) = path.strip_prefix(r"\\?\UNC\") {
        return format!(r"\\{unc}");
    }
    path.strip_prefix(r"\\?\").unwrap_or(path).to_string()
}

/// `root`-relative, with forward slashes ("apps/x/index.html").
pub fn rel(root: &Path, path: &Path) -> String {
    path.strip_prefix(root).unwrap_or(path).to_string_lossy().replace('\\', "/")
}

pub fn has_ext(path: &Path, exts: &[&str]) -> bool {
    path.extension().and_then(|e| e.to_str()).is_some_and(|e| exts.iter().any(|x| x.eq_ignore_ascii_case(e)))
}

#[cfg(test)]
mod plain_path_tests {
    use super::plain_path;

    #[test]
    fn long_windows_forms_become_plain() {
        assert_eq!(plain_path(r"\\?\D:\MyDownload\app"), r"D:\MyDownload\app");
        assert_eq!(plain_path(r"\\?\UNC\server\share"), r"\\server\share");
        assert_eq!(plain_path(r"D:\Dev"), r"D:\Dev");
    }
}
