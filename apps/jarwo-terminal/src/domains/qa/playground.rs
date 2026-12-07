//! The QA playground: one VM per workspace, started on demand, to try one
//! thing at a time by hand (the live view with control) or by an agent told
//! what to try. It is not a Pipeline queue; its recording is kept when it stops.
//! And the recordings: listed newest first, older than the workspace keeps
//! them removed, opened in the PC's player.

use std::path::{Path, PathBuf};

use serde_json::{json, Value};

use super::vm::{self, VmSpec};
use crate::domains::session::launch::{self, Start};

pub const RECORDINGS: &str = ".jarwo/qa/recordings";

pub fn name(root: &Path) -> String {
    vm::name_for(root, "playground", "play")
}

/// The playground's state: running, its live view (watch and control), the agent on it.
pub fn state(root: &Path) -> Value {
    let n = name(root);
    let running = vm::list().iter().any(|v| v["name"] == n.as_str());
    json!({
        "name": n,
        "running": running,
        "view": if running { vm::live_url(&n, false) } else { None },
        "control": if running { vm::live_url(&n, true) } else { None },
    })
}

pub fn start(root: &Path, spec: &VmSpec) -> Result<Value, String> {
    vm::ready()?;
    vm::start(&name(root), spec)?;
    Ok(state(root))
}

/// Stops it; its recording goes with the others.
pub fn stop(root: &Path) -> Result<Value, String> {
    let to = root.join(RECORDINGS).join(format!("playground-{}.mp4", crate::helpers::time::now_ms()));
    vm::stop(&name(root), Some(&to));
    Ok(state(root))
}

/// An agent tries one thing on the running playground, with the computer tools.
pub fn ask(root: &Path, agent: &str, what: &str, url: &str) -> Result<Value, String> {
    let what = what.trim();
    if what.is_empty() {
        return Err("Tulis apa yang dicoba.".into());
    }
    if agent.trim().is_empty() {
        return Err("Pilih agen untuk playground.".into());
    }
    let n = name(root);
    if !vm::list().iter().any(|v| v["name"] == n.as_str()) {
        return Err("Nyalakan VM playground dulu.".into());
    }
    let id = launch::new_id();
    let prompt = format!(
        "Di VM QA {n} (Docker, terpisah dari PC pemilik; app di {url}) coba satu hal ini: {what}. Lihat layar dengan alat jarwo-terminal qa_layar dan kendalikan dengan qa_aksi, satu langkah lalu lihat lagi. Jangan ubah kode. Akhiri dengan ringkasan singkat: langkah, yang diharapkan, yang terjadi."
    );
    let info = launch::start(Start {
        agent: agent.to_string(),
        cwd: root.display().to_string(),
        title: Some(format!("Playground · {}", crate::domains::session::sessions::short(what, 40))),
        cols: 120,
        rows: 32,
        resume: None,
        prompt: Some(prompt),
        chain: Vec::new(),
        id: Some(id),
    })?;
    super::tool::bind(&info.id, &n);
    Ok(json!({ "session": info.id }))
}

/// The workspace's recordings, newest first; ones older than `keep_days` are removed.
pub fn recordings(root: &Path, keep_days: u32) -> Vec<Value> {
    let dir = root.join(RECORDINGS);
    let now = std::time::SystemTime::now();
    let keep = std::time::Duration::from_secs(u64::from(keep_days.max(1)) * 86_400);
    let mut out: Vec<(u64, Value)> = Vec::new();
    for e in std::fs::read_dir(&dir).into_iter().flatten().flatten() {
        let path = e.path();
        if path.extension().and_then(|x| x.to_str()) != Some("mp4") {
            continue;
        }
        let Ok(meta) = e.metadata() else { continue };
        let modified = meta.modified().unwrap_or(now);
        if now.duration_since(modified).unwrap_or_default() > keep {
            let _ = std::fs::remove_file(&path);
            continue;
        }
        let ms = modified.duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or_default();
        let file = e.file_name().to_string_lossy().to_string();
        out.push((ms, json!({ "file": file, "path": format!("{RECORDINGS}/{file}"), "bytes": meta.len(), "at": ms })));
    }
    out.sort_by_key(|(at, _)| std::cmp::Reverse(*at));
    out.into_iter().map(|(_, v)| v).collect()
}

/// A recording of this workspace, in the PC's video player.
pub fn open_recording(root: &Path, file: &str) -> Result<(), String> {
    let ok = !file.is_empty() && file.ends_with(".mp4") && file.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.')) && !file.contains("..");
    if !ok {
        return Err("bukan rekaman QA".into());
    }
    let path: PathBuf = root.join(RECORDINGS).join(file);
    if !path.is_file() {
        return Err("rekaman tidak ada".into());
    }
    #[cfg(windows)]
    {
        std::process::Command::new("explorer.exe").arg(&path).spawn().map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_a_recording_of_the_workspace_opens() {
        let root = std::env::temp_dir().join(format!("jt-qa-rec-{}", std::process::id()));
        for bad in ["../secret.mp4", "a.exe", "", "x/y.mp4", "a b.mp4"] {
            assert!(open_recording(&root, bad).is_err(), "{bad}");
        }
        assert_eq!(open_recording(&root, "ISS-007-1.mp4").unwrap_err(), "rekaman tidak ada");
    }

    #[test]
    fn old_recordings_are_removed_and_the_rest_listed_newest_first() {
        let root = std::env::temp_dir().join(format!("jt-qa-list-{}-{}", std::process::id(), crate::helpers::time::now_ms()));
        let dir = root.join(RECORDINGS);
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("ISS-001-1.mp4"), b"x").unwrap();
        std::fs::write(dir.join("notes.txt"), b"x").unwrap();
        let list = recordings(&root, 14);
        assert_eq!(list.len(), 1);
        assert_eq!(list[0]["path"], ".jarwo/qa/recordings/ISS-001-1.mp4");
        std::fs::remove_dir_all(root).unwrap();
    }
}
