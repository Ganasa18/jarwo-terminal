//! Local files handed to an agent (the chat's "Lampirkan", the pane's "⋯", a
//! file dropped on a pane): only their paths go into the CLI's input; nothing
//! is uploaded. A dropped file has no path in the window, so its bytes are
//! kept in the temp folder (`jarwo-attachments`, a week) and that path goes.
//! A secret (keys, `.env`, Buddy's own state) stays out whatever was picked.

use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};

use serde::Serialize;

use crate::infra::platform;

#[derive(Serialize, Debug, PartialEq)]
pub struct Picked {
    /// Files the agent may be given.
    pub paths: Vec<String>,
    /// Names left out as secrets.
    pub refused: Vec<String>,
}

pub fn sort(paths: Vec<String>) -> Picked {
    let (refused, paths): (Vec<String>, Vec<String>) = paths.into_iter().filter(|p| !p.is_empty()).partition(|p| platform::refused(Path::new(p)));
    let refused = refused.iter().map(|p| Path::new(p).file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_else(|| p.clone())).collect();
    Picked { paths, refused }
}

/// The largest file kept from a drop.
const MAX_DROP: usize = 50 * 1024 * 1024;
/// Dropped files older than this are removed when another is kept.
const KEEP: Duration = Duration::from_secs(7 * 24 * 3600);

fn drops() -> PathBuf {
    std::env::temp_dir().join("jarwo-attachments")
}

/// A name safe on every file system, the extension kept: "Screen Shot (2).png".
pub fn safe_name(name: &str) -> String {
    let base = Path::new(name).file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default();
    let clean: String = base.chars().map(|c| if c.is_alphanumeric() || " ._-()".contains(c) { c } else { '_' }).collect();
    // Windows drops trailing dots and spaces; a leading dot (".env") is the name.
    let clean = clean.trim_end_matches(['.', ' ']).trim_start_matches(' ').to_string();
    if clean.is_empty() { "file".into() } else { clean.chars().take(120).collect() }
}

/// A file dropped onto a pane: kept locally, its path for the agent.
pub fn keep(name: &str, bytes: &[u8]) -> Result<Picked, String> {
    let given = Path::new(name).file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default();
    let name = safe_name(name);
    if platform::refused(Path::new(&given)) || platform::refused(Path::new(&name)) {
        return Ok(Picked { paths: Vec::new(), refused: vec![name] });
    }
    if bytes.len() > MAX_DROP {
        return Err(format!("{name} terlalu besar untuk diseret (maks 50 MB). Pakai Lampirkan file."));
    }
    let dir = drops();
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    if let Ok(entries) = std::fs::read_dir(&dir) {
        for e in entries.flatten() {
            let old = e.metadata().and_then(|m| m.modified()).map(|t| SystemTime::now().duration_since(t).unwrap_or_default() > KEEP).unwrap_or(false);
            if old {
                let _ = std::fs::remove_file(e.path());
            }
        }
    }
    let stamp = SystemTime::now().duration_since(SystemTime::UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0);
    let path = dir.join(format!("{stamp}-{name}"));
    std::fs::write(&path, bytes).map_err(|e| e.to_string())?;
    Ok(Picked { paths: vec![path.display().to_string()], refused: Vec::new() })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn secrets_stay_out_of_what_is_handed_to_an_agent() {
        let picked = sort(vec!["C:/p/shot.png".into(), "C:/p/.env.local".into(), "/home/u/.ssh/id_ed25519".into(), "".into()]);
        assert_eq!(picked.paths, vec!["C:/p/shot.png".to_string()]);
        assert_eq!(picked.refused, vec![".env.local".to_string(), "id_ed25519".to_string()]);
    }

    #[test]
    fn a_dropped_file_is_kept_locally_under_a_safe_name_secrets_not() {
        assert_eq!(safe_name("../Screen Shot: 2.png"), "Screen Shot_ 2.png");
        assert_eq!(safe_name(".."), "file");
        let kept = keep("shot.png", b"png").unwrap();
        let path = Path::new(&kept.paths[0]);
        assert!(path.starts_with(drops()) && path.to_string_lossy().ends_with("-shot.png"));
        assert_eq!(std::fs::read(path).unwrap(), b"png");
        let _ = std::fs::remove_file(path);
        assert_eq!(keep(".env", b"KEY=1").unwrap().refused, vec![".env".to_string()]);
    }
}
