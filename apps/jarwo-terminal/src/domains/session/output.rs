//! The CLI log remains the artifact store. A handle contains a row locator
//! and a change detector, never a caller-selected file path or copied output.
use std::borrow::Cow;
use std::io::{BufRead, BufReader, Read, Seek, SeekFrom};
use std::path::Path;

use serde::Deserialize;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};

use super::{adapters, handoff, opencode, sessions, transcript};

pub(super) const MAX_ROW: usize = 4 * 1024 * 1024;
const PAGE: usize = 8192;

#[cfg(test)]
#[path = "output_tests.rs"]
mod tests;
const MISSING: &str = "Hasil tidak tersedia atau sudah berubah. Muat ulang percakapan.";

#[derive(Deserialize, Default)]
#[serde(default)]
struct Selection {
    offset: usize,
    line: Option<usize>,
    end_line: Option<usize>,
    find: Option<String>,
    pointer: Option<String>,
}

fn fingerprint(id: &str, row: &str, part: usize, text: &str) -> String {
    let mut sha = Sha256::new();
    sha.update(json!([id, row, part]).to_string());
    sha.update(text);
    format!("{:x}", sha.finalize())
}

/// Best-effort exclusion, not a guarantee that arbitrary logs are safe to share.
pub(super) fn sensitive(text: &str) -> bool {
    let lower = text.to_ascii_lowercase();
    [
        "-----begin private key", "-----begin rsa private key", "-----begin openssh private key",
        "-----begin ec private key", "authorization:", "bearer ", "set-cookie:", "cookie:",
        "password=", "password:", "\"password\"", "api_key=", "\"api_key\"", "x-api-key:",
        "access_token=", "\"access_token\"", "\"refresh_token\"", "aws_secret_access_key",
        "github_pat_", "ghp_", "sk-proj-",
    ].iter().any(|token| lower.contains(token))
}

/// Keeps both ends: a command's failure, exit code or final summary is usually
/// on its last lines. A partial result is never evidence of success.
pub fn excerpt(text: &str, max: usize) -> String {
    if text.len() <= max { return text.to_owned(); }
    let mut head = max / 2;
    let mut tail = text.len() - max / 2;
    while !text.is_char_boundary(head) { head -= 1; }
    while !text.is_char_boundary(tail) { tail += 1; }
    format!("{}
… [parsial, {} byte dilewati] …
{}", &text[..head], tail - head, &text[tail..])
}

/// A tool's input about to be cut short: the file it names goes first, or a
/// long `content` (keys come sorted) would push it out.
pub fn path_first(input: &str, max: usize) -> Cow<'_, str> {
    if input.len() <= max { return input.into(); }
    let Ok(Value::Object(args)) = serde_json::from_str::<Value>(input) else { return input.into() };
    let Some((key, path)) = ["file_path", "filePath", "path", "notebook_path"].iter().find_map(|k| Some((k, args.get(*k)?.as_str()?))) else { return input.into() };
    format!("{{{}:{},{}", json!(key), json!(path), input.trim_start().trim_start_matches('{')).into()
}

pub fn attach(item: &mut Value, id: &str, row: &str, part: usize, text: &str) {
    if sensitive(text) {
        item["result"] = json!("[hasil sensitif disembunyikan]");
        return;
    }
    item["partial"] = json!(true);
    if text.len() > MAX_ROW || row.is_empty() || row.len() > 256 { return; }
    item["artifact"] = json!({
        "row": row, "part": part, "bytes": text.len(),
        "digest": fingerprint(id, row, part, text),
    });
}

fn from_log(path: &Path, position: u64, part: usize) -> Option<String> {
    let mut file = std::fs::File::open(path).ok()?;
    // Offsets must address a whole record, never an embedded fragment.
    if position > 0 {
        file.seek(SeekFrom::Start(position - 1)).ok()?;
        let mut byte = [0];
        file.read_exact(&mut byte).ok()?;
        if byte[0] != b'\n' { return None; }
    }
    let mut line = String::new();
    BufReader::new(file.take(MAX_ROW as u64 + 1)).read_line(&mut line).ok()?;
    if line.len() > MAX_ROW { return None; }
    match transcript::from_jsonl(&line, "").turns.into_iter().nth(part)? {
        transcript::Turn::Result(text) => Some(text),
        _ => None,
    }
}

pub fn read(id: &str, request: &Value) -> Result<Value, String> {
    let info = sessions::get(id).ok_or(MISSING)?;
    let root = crate::domains::design::tool::workspace_of(&info.cwd)?;
    let key = &request["artifact"];
    let row = key["row"].as_str().filter(|r| !r.is_empty() && r.len() <= 256).ok_or(MISSING)?;
    let part = key["part"].as_u64().and_then(|v| usize::try_from(v).ok()).ok_or(MISSING)?;
    let text = if adapters::find(&info.agent).is_some_and(|a| a.id == "opencode") {
        opencode::output(&info, row)
    } else {
        let path = handoff::jsonl_path(&info).ok_or(MISSING)?;
        from_log(&path, row.parse().map_err(|_| MISSING)?, part)
    }.ok_or(MISSING)?;
    let page = checked_page(id, row, part, &text, request)?;
    let current = sessions::get(id).ok_or(MISSING)?;
    if info.cwd != current.cwd || current.cli_session != info.cli_session || current.agent != info.agent
        || crate::domains::design::tool::workspace_of(&current.cwd)? != root {
        return Err(MISSING.into());
    }
    Ok(page)
}

fn checked_page(id: &str, row: &str, part: usize, text: &str, request: &Value) -> Result<Value, String> {
    if request["artifact"]["digest"] != fingerprint(id, row, part, text) || sensitive(text) {
        return Err(MISSING.into());
    }
    let selection = serde_json::from_value::<Selection>(request.clone()).map_err(|_| "Pilihan tidak valid.")?;
    page(text, selection)
}

fn page(text: &str, q: Selection) -> Result<Value, String> {
    let invalid = "Rentang, pencarian, atau penunjuk JSON tidak valid.";
    if q.line.is_some() as u8 + q.find.is_some() as u8 + q.pointer.is_some() as u8 > 1
        || q.end_line.is_some() && q.line.is_none() {
        return Err(invalid.into());
    }
    let selected;
    let mut body = text;
    if let Some(pointer) = &q.pointer {
        if !pointer.starts_with('/') || pointer.len() > 256 { return Err(invalid.into()); }
        let parsed = serde_json::from_str::<Value>(text).map_err(|_| invalid)?;
        selected = parsed.pointer(pointer).ok_or("Kolom JSON tidak ditemukan.")?.to_string();
        if sensitive(&selected) { return Err(MISSING.into()); }
        body = &selected;
    } else if let Some(first) = q.line {
        if first == 0 || q.end_line.is_some_and(|end| end < first) { return Err(invalid.into()); }
        let begin = if first == 1 { 0 } else {
            text.match_indices('\n').nth(first - 2).ok_or(invalid)?.0 + 1
        };
        body = &text[begin..];
        if let Some(last) = q.end_line {
            if let Some((i, _)) = body.match_indices('\n').nth(last - first) { body = &body[..=i]; }
        }
    }
    if !body.is_char_boundary(q.offset) { return Err(invalid.into()); }
    let mut start = q.offset;
    if let Some(term) = &q.find {
        if term.trim().is_empty() || term.len() > 256 { return Err(invalid.into()); }
        start += body[start..].find(term).ok_or("Teks tidak ditemukan.")?;
    }
    let mut end = body.len().min(start.saturating_add(PAGE));
    while !body.is_char_boundary(end) { end -= 1; }
    Ok(json!({
        "text": &body[start..end], "offset": start, "bytes": body.len(),
        "source_bytes": text.len(), "partial": start != 0 || end < body.len() || body.len() != text.len() || q.pointer.is_some(),
        "next_offset": (end < body.len()).then_some(end),
        "next_match": q.find.as_ref().and_then(|term| {
            let next = start + term.len();
            body[next..].find(term).map(|delta| next + delta)
        })
    }))
}
