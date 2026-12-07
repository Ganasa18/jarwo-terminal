//! Bounded, read-only Git review for a paired phone. Paths remain inside
//! the session folder even when that folder is below the repository root.
use crate::domains::session::{handoff, sessions};
use serde_json::{json, Value};
use std::io::Read;
use std::path::{Component, Path, PathBuf};
use std::process::Stdio;
use std::time::{Duration, Instant};

const LIMIT: usize = 256 * 1024;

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
    while !existing.exists() {
        existing = existing.parent().ok_or("Folder file tidak ditemukan")?;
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
    let root = location(&cwd)?;
    let (status, cut) = git(
        &cwd,
        &[
            "-c",
            "status.relativePaths=false",
            "status",
            "--porcelain=v1",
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
    let path = r["path"].as_str().unwrap_or_default();
    let row = rows
        .iter()
        .find(|row| row["path"].as_str() == Some(path))
        .ok_or("File tidak lagi berubah. Muat ulang daftar.")?;
    let target = inside_target(&cwd, &root, path)?;
    let head = git(&cwd, &["rev-parse", "--verify", "HEAD"], 8192).is_ok();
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
            .strip_prefix(&cwd)
            .map_err(|_| "File di luar sesi")?
            .to_string_lossy();
        let mut args = vec!["diff", "--no-ext-diff", "--no-textconv", "--no-color"];
        if head {
            args.push("HEAD");
        }
        args.extend(["--", relative.as_ref()]);
        git(&cwd, &args, LIMIT)?
    };
    let binary = bytes.contains(&0)
        || (!truncated && std::str::from_utf8(&bytes).is_err())
        || bytes.windows(13).any(|w| w == b"Binary files ");
    let content = String::from_utf8_lossy(&bytes);
    let patch = if binary {
        String::new()
    } else if new_file {
        format!(
            "--- /dev/null\n+++ b/{path}\n@@ -0,0 +1,{} @@\n{}",
            content.lines().count(),
            content
                .lines()
                .map(|l| format!("+{l}\n"))
                .collect::<String>()
        )
    } else {
        content.into_owned()
    };
    Ok(
        json!({"path":path, "status":row["status"], "old_path":row["old_path"], "patch":patch, "binary":binary, "truncated":truncated}),
    )
}

pub async fn route(req: &super::Request) -> Option<Vec<Value>> {
    let body = req.body.clone();
    Some(vec![super::blocking(&req.request_id, move || Ok(reply(&body))).await])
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
}
