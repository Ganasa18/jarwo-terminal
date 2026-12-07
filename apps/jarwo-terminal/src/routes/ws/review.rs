//! Bounded, read-only Git review for a paired phone. Paths remain inside
//! the session folder even when that folder is below the repository root.
use crate::domains::session::{handoff, sessions};
use serde_json::{json, Value};
use std::io::Read;
use std::path::{Component, Path, PathBuf};
use std::process::Stdio;
use std::time::{Duration, Instant};
use tokio::sync::{mpsc::UnboundedSender, Semaphore};

const LIMIT: usize = 256 * 1024;
static IN_FLIGHT: Semaphore = Semaphore::const_new(4);

fn relative_path(path: &str) -> Option<PathBuf> {
    if path.is_empty() || path.contains(':') || path.contains('\0') {
        return None;
    }
    let path = PathBuf::from(path);
    path.components()
        .all(|p| matches!(p, Component::Normal(_)))
        .then_some(path)
}

fn status_rows(bytes: &[u8]) -> Result<Vec<Value>, String> {
    let text = std::str::from_utf8(bytes).map_err(|_| "Nama file bukan UTF-8")?;
    let mut parts = text.split('\0').filter(|p| !p.is_empty());
    let mut rows = Vec::new();
    while let Some(part) = parts.next() {
        if part.len() < 4 || !part.is_char_boundary(3) {
            return Err("Status Git tidak valid".into());
        }
        let status = &part[..2];
        let old = if status.contains('R') || status.contains('C') {
            parts.next().unwrap_or_default()
        } else {
            ""
        };
        rows.push(json!({"path":&part[3..], "status":status.trim(), "old_path":old}));
    }
    Ok(rows)
}

fn git(cwd: &Path, args: &[&str], cap: usize) -> Result<(Vec<u8>, bool), String> {
    let exe = crate::domains::agent::host::find_on_path("git").ok_or("Git tidak ditemukan di PC")?;
    let mut all = vec![
        "--no-optional-locks".to_owned(),
        "--literal-pathspecs".to_owned(),
        "-C".to_owned(),
        cwd.display().to_string(),
    ];
    all.extend(args.iter().map(|s| s.to_string()));
    let mut command = crate::domains::agent::host::command(&exe, &all);
    let mut child = command
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|e| e.to_string())?;
    let stdout = child.stdout.take().ok_or("Git tidak menyediakan output")?;
    let reader = std::thread::spawn(move || {
        let mut bytes = Vec::new();
        stdout
            .take((cap + 1) as u64)
            .read_to_end(&mut bytes)
            .map(|_| bytes)
    });
    let start = Instant::now();
    let status = loop {
        match child.try_wait() {
            Ok(Some(status)) => break Some(status),
            Ok(None) if start.elapsed() < Duration::from_secs(8) => {
                std::thread::sleep(Duration::from_millis(10))
            }
            _ => {
                let _ = child.kill();
                let _ = child.wait();
                break None;
            }
        }
    };
    let mut bytes = reader
        .join()
        .map_err(|_| "Pembaca Git gagal")?
        .map_err(|e| e.to_string())?;
    let truncated = bytes.len() > cap;
    bytes.truncate(cap);
    if status.is_none() {
        return Err("Git melewati batas waktu. Coba lagi.".into());
    }
    if !truncated && !status.unwrap().success() {
        return Err("Git gagal membaca perubahan.".into());
    }
    Ok((bytes, truncated))
}

fn location(cwd: &Path) -> Result<PathBuf, String> {
    let (root, _) = git(cwd, &["rev-parse", "--show-toplevel"], 8192)
        .map_err(|_| "Folder sesi bukan repository Git")?;
    std::fs::canonicalize(String::from_utf8_lossy(&root).trim()).map_err(|e| e.to_string())
}

fn inside_target(cwd: &Path, root: &Path, path: &str) -> Result<PathBuf, String> {
    let relative = relative_path(path).ok_or("Path file tidak valid")?;
    let target = root.join(relative);
    let mut existing = target.as_path();
    loop {
        match std::fs::symlink_metadata(existing) {
            Ok(_) => break,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
                existing = existing.parent().ok_or("Folder file tidak ditemukan")?;
            }
            Err(e) => return Err(e.to_string()),
        }
    }
    let canonical = std::fs::canonicalize(existing).map_err(|e| e.to_string())?;
    if !canonical.starts_with(cwd) {
        return Err("File di luar folder sesi".into());
    }
    Ok(target)
}

fn review(r: &Value) -> Result<Value, String> {
    let id = r["id"].as_str().unwrap_or_default();
    let info = sessions::get(id).ok_or("Sesi tidak ditemukan")?;
    let cwd = std::fs::canonicalize(&info.cwd).map_err(|e| e.to_string())?;
    let kind = r["type"].as_str().unwrap_or_default();
    if kind == "summary" {
        let t = handoff::load(&info);
        let markdown = handoff::transcript_markdown(&info, &t);
        let mut end = markdown.len().min(LIMIT);
        while !markdown.is_char_boundary(end) {
            end -= 1;
        }
        return Ok(json!({"markdown":&markdown[..end], "truncated":end < markdown.len()}));
    }
    file_review(&cwd, kind, r["path"].as_str().unwrap_or_default())
}

fn file_review(cwd: &Path, kind: &str, path: &str) -> Result<Value, String> {
    let root = location(cwd)?;
    let (status, cut) = git(
        cwd,
        &[
            "-c",
            "status.relativePaths=false",
            "status",
            "--porcelain=v1",
            "--find-renames",
            "-z",
            "-uall",
            "--",
            ".",
        ],
        LIMIT,
    )?;
    if cut {
        return Err("Daftar perubahan terlalu besar. Tinjau di PC.".into());
    }
    let rows = status_rows(&status)?;
    if kind == "files" {
        return Ok(json!({"root":root, "changes":rows}));
    }
    let row = rows
        .iter()
        .find(|row| row["path"].as_str() == Some(path))
        .ok_or("File tidak lagi berubah. Muat ulang daftar.")?;
    let target = inside_target(cwd, &root, path)?;
    let head = git(cwd, &["rev-parse", "--verify", "HEAD"], 8192).is_ok();
    let new_file =
        row["status"] == "??" || (!head && row["status"].as_str().is_some_and(|s| s.contains('A')));
    let (bytes, truncated) = if new_file {
        let file = std::fs::File::open(&target).map_err(|e| e.to_string())?;
        let mut bytes = Vec::new();
        file.take((LIMIT + 1) as u64)
            .read_to_end(&mut bytes)
            .map_err(|e| e.to_string())?;
        let truncated = bytes.len() > LIMIT;
        bytes.truncate(LIMIT);
        (bytes, truncated)
    } else {
        let relative = target
            .strip_prefix(cwd)
            .map_err(|_| "File di luar sesi")?
            .to_string_lossy();
        let old = row["old_path"].as_str().filter(|path| !path.is_empty())
            .and_then(|path| inside_target(cwd, &root, path).ok());
        let old = old.as_deref().and_then(|path| path.strip_prefix(cwd).ok()).and_then(Path::to_str);
        let mut args = vec!["diff", "--no-ext-diff", "--no-textconv", "--no-color", "--find-renames"];
        if head {
            args.push("HEAD");
        }
        args.extend(["--", relative.as_ref()]);
        args.extend(old);
        git(cwd, &args, LIMIT)?
    };
    let decoded = std::str::from_utf8(&bytes);
    // A capped read can end halfway through a valid UTF-8 character.
    let binary = bytes.contains(&0)
        || decoded.is_err_and(|e| !truncated || e.error_len().is_some())
        || (!new_file && bytes.split(|b| *b == b'\n').any(|line| line.starts_with(b"Binary files ") && line.ends_with(b" differ")));
    let mut patch = if binary {
        String::new()
    } else {
        let content = decoded.unwrap_or_else(|e| std::str::from_utf8(&bytes[..e.valid_up_to()]).unwrap());
        if new_file {
            format!(
                "--- /dev/null\n+++ b/{path}\n@@ -0,0 +1,{} @@\n{}",
                content.lines().count(),
                content.lines().map(|line| format!("+{line}\n")).collect::<String>()
            )
        } else {
            content.to_string()
        }
    };
    let truncated = truncated || patch.len() > LIMIT;
    let mut end = patch.len().min(LIMIT);
    while !patch.is_char_boundary(end) {
        end -= 1;
    }
    patch.truncate(end);
    Ok(
        json!({"path":path, "status":row["status"], "old_path":row["old_path"], "patch":patch, "binary":binary, "truncated":truncated}),
    )
}

/// Git may take seconds. Keep the socket free for permission ACKs and terminal output.
pub(crate) fn dispatch(req: super::Request, late: &UnboundedSender<Value>) -> Vec<Value> {
    let Ok(permit) = IN_FLIGHT.try_acquire() else {
        return vec![super::error(&req.request_id, "Tinjauan lain masih berjalan. Coba lagi.")];
    };
    let late = late.clone();
    tauri::async_runtime::spawn(async move {
        let result = super::blocking(&req.request_id, move || {
            let _permit = permit;
            Ok(reply(&req.body))
        }).await;
        let _ = late.send(result);
    });
    Vec::new()
}

pub fn reply(r: &Value) -> Value {
    match review(r) {
        Ok(mut data) => {
            data["type"] = r["type"].clone();
            data["request_id"] = r["request_id"].clone();
            data["id"] = r["id"].clone();
            data
        }
        Err(message) => json!({"type":"error", "request_id":r["request_id"], "message":message}),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn git_status_preserves_spaces_unicode_and_rename_source() {
        let rows = status_rows(b" M a file.dart\0R  new.rs\0old.rs\0?? new.txt\0").unwrap();
        assert_eq!(rows[0]["path"], "a file.dart");
        assert_eq!(rows[1]["old_path"], "old.rs");
        assert_eq!(rows[1]["path"], "new.rs");
        assert_eq!(rows[2]["status"], "??");
    }
    #[test]
    fn file_requests_cannot_escape_the_session_folder() {
        assert!(relative_path("../secret").is_none());
        assert!(relative_path("C:\\secret").is_none());
        assert!(relative_path("/secret").is_none());
        assert!(relative_path("web/a.css").is_some());
    }

    #[test]
    fn staged_rename_is_reviewed_against_its_old_path() {
        let root = std::env::temp_dir().join(format!("jt-review-{}", rand::random::<u64>()));
        std::fs::create_dir(&root).unwrap();
        let root = root.canonicalize().unwrap();
        git(&root, &["init"], 8192).unwrap();
        std::fs::write(root.join("old name.txt"), "old content\n").unwrap();
        git(&root, &["add", "--", "old name.txt"], 8192).unwrap();
        git(&root, &["-c", "user.email=review@example.com", "-c", "user.name=Review", "-c", "commit.gpgsign=false", "commit", "-m", "fixture"], 8192).unwrap();
        git(&root, &["mv", "--", "old name.txt", "new name.txt"], 8192).unwrap();

        let reply = file_review(&root, "file_diff", "new name.txt");
        std::fs::remove_dir_all(&root).unwrap();
        let reply = reply.unwrap();
        assert_eq!(reply["old_path"], "old name.txt");
        let patch = reply["patch"].as_str().unwrap();
        assert!(patch.contains("rename from old name.txt"), "{patch}");
        assert!(patch.contains("rename to new name.txt"), "{patch}");
    }

    #[test]
    fn untracked_previews_stay_bounded_and_reject_malformed_text() {
        let root = std::env::temp_dir().join(format!("jt-preview-{}", rand::random::<u64>()));
        std::fs::create_dir(&root).unwrap();
        let root = root.canonicalize().unwrap();
        git(&root, &["init"], 8192).unwrap();
        let mut bytes = b"x\n".repeat(LIMIT / 2 + 1);
        std::fs::write(root.join("preview.txt"), &bytes).unwrap();
        bytes[0] = 0xff;
        std::fs::write(root.join("binary.dat"), &bytes).unwrap();

        let preview = file_review(&root, "file_diff", "preview.txt");
        let binary = file_review(&root, "file_diff", "binary.dat");
        std::fs::remove_dir_all(&root).unwrap();
        let preview = preview.unwrap();
        assert_eq!(preview["truncated"], true);
        assert_eq!(preview["binary"], false);
        assert!(preview["patch"].as_str().unwrap().len() <= LIMIT);
        let binary = binary.unwrap();
        assert_eq!(binary["binary"], true);
        assert_eq!(binary["patch"], "");
    }
}
