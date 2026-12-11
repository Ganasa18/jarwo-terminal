//! Files for the Kode view (the IDE): read, save, the committed version,
//! every file name (Ctrl+P), and a search through their text. Only inside a
//! registered workspace (`project_files::workspace_root`), never through
//! `..` or a link out of it.
//!
//! Saving is guarded: the editor sends the fingerprint of what it loaded,
//! and a file that changed on disk since (an agent wrote it) is not
//! overwritten — the owner chooses. The file keeps its line endings and BOM,
//! and is replaced atomically (written beside it, then renamed).

use std::path::{Path, PathBuf};

use base64::Engine as _;
use serde::Serialize;
use sha2::{Digest, Sha256};

use super::files::{rel, walk};
use super::projects;

const MAX_BYTES: u64 = 64 * 1024 * 1024;
const MAX_TEXT: u64 = 5 * 1024 * 1024;
const MAX_LIST: usize = 20_000;
const MAX_HITS: usize = 300;

#[derive(Serialize)]
pub struct Opened {
    pub text: String,
    pub fingerprint: String,
    /// "crlf" or "lf": how the file is written back.
    pub eol: &'static str,
    pub bom: bool,
    pub readonly: bool,
}

#[derive(Serialize)]
pub struct Hit {
    pub path: String,
    pub line: usize,
    pub text: String,
}

/// `path` (workspace-relative) as a real path inside `root`.
fn inside(root: &Path, path: &str) -> Result<PathBuf, String> {
    let clean = path.trim().trim_start_matches(['/', '\\']).replace('\\', "/");
    if clean.is_empty() || clean.split('/').any(|s| s == "..") {
        return Err("path tidak sah".into());
    }
    let full = root.join(&clean);
    // A new file has no canonical path yet: its folder must be inside.
    let check = if full.exists() { full.canonicalize() } else { full.parent().map(Path::to_path_buf).unwrap_or_default().canonicalize() };
    match check {
        Ok(real) if real.starts_with(root) => Ok(full),
        _ => Err("di luar workspace".into()),
    }
}

/// "Folder baru" in the Kode view: one new folder inside an existing one.
pub fn create_dir(root: &Path, path: &str) -> Result<(), String> {
    let full = inside(root, path)?;
    if full.exists() {
        return Err("sudah ada".into());
    }
    std::fs::create_dir(&full).map_err(|e| e.to_string())
}

pub fn fingerprint(bytes: &[u8]) -> String {
    let hash = Sha256::digest(bytes);
    hash.iter().take(12).map(|b| format!("{b:02x}")).collect()
}

pub fn read(root: &Path, path: &str) -> Result<Opened, String> {
    let full = inside(root, path)?;
    let meta = full.metadata().map_err(|_| "file tidak ada".to_string())?;
    if meta.len() > MAX_TEXT {
        return Err("file lebih dari 5 MB — buka di editor lain".into());
    }
    let bytes = std::fs::read(&full).map_err(|e| e.to_string())?;
    let bom = bytes.starts_with(&[0xEF, 0xBB, 0xBF]);
    let body = if bom { &bytes[3..] } else { &bytes[..] };
    if body.iter().take(8000).any(|b| *b == 0) {
        return Err("file biner — tidak dibuka sebagai teks".into());
    }
    let text = String::from_utf8(body.to_vec()).map_err(|_| "bukan UTF-8 — tidak dibuka agar isinya tidak rusak".to_string())?;
    let eol = if text.contains("\r\n") { "crlf" } else { "lf" };
    Ok(Opened { text: text.replace("\r\n", "\n"), fingerprint: fingerprint(&bytes), eol, bom, readonly: meta.permissions().readonly() })
}

/// A file's bytes as base64 and their fingerprint, for an editor of a plugin.
pub fn read_bytes(root: &Path, path: &str) -> Result<(String, String), String> {
    let full = inside(root, path)?;
    if full.metadata().map_err(|_| "file tidak ada".to_string())?.len() > MAX_BYTES {
        return Err("file lebih dari 64 MB".into());
    }
    let bytes = std::fs::read(&full).map_err(|e| e.to_string())?;
    Ok((base64::engine::general_purpose::STANDARD.encode(&bytes), fingerprint(&bytes)))
}

/// Writes such a file back, unless it changed since `base` ("" for a new file).
pub fn write_bytes(root: &Path, path: &str, data: &str, base: &str, force: bool) -> Result<String, String> {
    let full = inside(root, path)?;
    let bytes = base64::engine::general_purpose::STANDARD.decode(data).map_err(|e| e.to_string())?;
    if let Ok(now) = std::fs::read(&full) {
        if !force && fingerprint(&now) != base {
            return Err(if base.is_empty() { "sudah ada" } else { "konflik" }.into());
        }
        if full.metadata().is_ok_and(|m| m.permissions().readonly()) {
            return Err("file hanya-baca".into());
        }
    }
    crate::infra::platform::atomic_write(&full, &bytes, "plugin-editor")?;
    Ok(fingerprint(&bytes))
}

/// The file's fingerprint now ("" = gone): to notice an agent's edits.
pub fn stat(root: &Path, path: &str) -> Result<String, String> {
    let full = inside(root, path)?;
    Ok(std::fs::read(full).map(|b| fingerprint(&b)).unwrap_or_default())
}

/// Saves unless the file changed since `base` (then `Err("konflik")`).
/// `force` overwrites anyway — the owner chose "Simpan versiku".
pub fn write(root: &Path, path: &str, text: &str, base: &str, eol: &str, bom: bool, force: bool) -> Result<String, String> {
    let full = inside(root, path)?;
    if let Ok(now) = std::fs::read(&full) {
        if !force && fingerprint(&now) != base {
            return Err("konflik".into());
        }
        if full.metadata().is_ok_and(|m| m.permissions().readonly()) {
            return Err("file hanya-baca".into());
        }
    }
    let mut bytes = Vec::with_capacity(text.len() + 3);
    if bom {
        bytes.extend_from_slice(&[0xEF, 0xBB, 0xBF]);
    }
    bytes.extend_from_slice(if eol == "crlf" { text.replace('\n', "\r\n") } else { text.to_string() }.as_bytes());
    let temp = full.with_file_name(format!(".{}.jarwo-save", full.file_name().and_then(|n| n.to_str()).unwrap_or("file")));
    std::fs::write(&temp, &bytes).map_err(|e| e.to_string())?;
    if let Err(e) = std::fs::rename(&temp, &full) {
        let _ = std::fs::remove_file(&temp);
        return Err(e.to_string());
    }
    Ok(fingerprint(&bytes))
}

/// The committed version (git HEAD), "" for a new file or outside git.
pub fn head(root: &Path, path: &str) -> Result<String, String> {
    let full = inside(root, path)?;
    let dir = full.parent().unwrap_or(root).to_path_buf();
    let dir = dir.as_path();
    let top = projects::git(dir, &["rev-parse", "--show-toplevel"]).map(|s| PathBuf::from(s.trim())).ok_or("bukan repo git")?;
    let real = full.canonicalize().unwrap_or(full);
    let top = top.canonicalize().unwrap_or(top);
    let in_repo = real.strip_prefix(&top).map_err(|_| "di luar repo")?.to_string_lossy().replace('\\', "/");
    Ok(projects::git(dir, &["show", &format!("HEAD:{in_repo}")]).unwrap_or_default().replace("\r\n", "\n"))
}

fn text_file(p: &Path) -> bool {
    !crate::domains::workspace::files::has_ext(p, &["png", "jpg", "jpeg", "gif", "webp", "ico", "pdf", "zip", "gz", "exe", "dll", "so", "dylib", "wasm", "woff", "woff2", "ttf", "otf", "mp3", "mp4", "wav", "db", "sqlite", "lock", "bin"])
}

/// Every file name under the workspace, for Ctrl+P.
pub fn list(root: &Path) -> Vec<String> {
    walk(root, 14, MAX_LIST, &|_| true).iter().map(|p| rel(root, p)).collect()
}

/// Lines containing `query` (case-insensitive), across the workspace.
pub fn search(root: &Path, query: &str) -> Vec<Hit> {
    let needle = query.to_lowercase();
    if needle.trim().len() < 2 {
        return Vec::new();
    }
    let mut hits = Vec::new();
    for file in walk(root, 14, MAX_LIST, &text_file) {
        if file.metadata().map(|m| m.len() > 1024 * 1024).unwrap_or(true) {
            continue;
        }
        let Ok(text) = std::fs::read_to_string(&file) else { continue };
        for (i, line) in text.lines().enumerate() {
            if line.to_lowercase().contains(&needle) {
                hits.push(Hit { path: rel(root, &file), line: i + 1, text: line.trim().chars().take(200).collect() });
                if hits.len() >= MAX_HITS {
                    return hits;
                }
            }
        }
    }
    hits
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_root(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("ide-files-{}-{name}", std::process::id()));
        std::fs::create_dir_all(dir.join("src")).unwrap();
        dir.canonicalize().unwrap()
    }

    #[test]
    fn keeps_line_endings_and_refuses_a_changed_file() {
        let root = temp_root("eol");
        std::fs::write(root.join("src/a.txt"), b"\xEF\xBB\xBFone\r\ntwo\r\n").unwrap();
        let opened = read(&root, "src/a.txt").unwrap();
        assert_eq!((opened.text.as_str(), opened.eol, opened.bom), ("one\ntwo\n", "crlf", true));
        let saved = write(&root, "src/a.txt", "one\nTWO\n", &opened.fingerprint, opened.eol, opened.bom, false).unwrap();
        assert_eq!(std::fs::read(root.join("src/a.txt")).unwrap(), b"\xEF\xBB\xBFone\r\nTWO\r\n");
        // Someone else wrote it: the old fingerprint no longer saves.
        std::fs::write(root.join("src/a.txt"), b"agent\n").unwrap();
        assert_eq!(write(&root, "src/a.txt", "mine\n", &saved, "lf", false, false).unwrap_err(), "konflik");
        assert!(write(&root, "src/a.txt", "mine\n", &saved, "lf", false, true).is_ok());
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn stays_inside_the_workspace() {
        let root = temp_root("inside");
        assert!(read(&root, "../etc/passwd").is_err());
        assert!(read(&root, "src/../../x").is_err());
        assert!(inside(&root, "src/new.rs").is_ok());
        let _ = std::fs::remove_dir_all(&root);
    }
}
