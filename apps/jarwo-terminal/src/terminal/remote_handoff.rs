//! "Lanjutkan di agen lain" from the phone: the same preview and start the
//! PC's Jarwo Terminal uses (handoff.rs), answered by `request_id`.
//! The summary is only written when the owner presses start on the phone.

use serde_json::{json, Value};

use super::handoff::{self, Choice};

pub fn preview(request_id: &str, r: &Value) -> Value {
    answer(request_id, try_preview(request_id, r))
}

pub fn start(request_id: &str, r: &Value, cols: u16, rows: u16) -> Value {
    answer(request_id, try_start(request_id, r, cols, rows))
}

fn try_preview(request_id: &str, r: &Value) -> Result<Value, String> {
    let p = handoff::preview(r["id"].as_str().unwrap_or_default(), choice(r)?)?;
    Ok(json!({
        "type": "handoff_preview",
        "request_id": request_id,
        "base": p.base,
        "markdown": p.markdown,
        "transcript_bytes": p.transcript_bytes,
        "source": p.source,
    }))
}

fn try_start(request_id: &str, r: &Value, cols: u16, rows: u16) -> Result<Value, String> {
    let s = |key: &str| r[key].as_str().unwrap_or_default().to_string();
    let session = handoff::start(
        &s("id"),
        &s("target"),
        &s("markdown"),
        choice(r)?,
        &s("base"),
        &s("source_action"),
        cols,
        rows,
    )?;
    Ok(json!({ "type": "session", "request_id": request_id, "session": session }))
}

/// Errors carry the request id too, so the phone stops waiting at once.
fn answer(request_id: &str, result: Result<Value, String>) -> Value {
    result.unwrap_or_else(|message| json!({ "type": "error", "request_id": request_id, "message": message }))
}

fn choice(r: &Value) -> Result<Choice, String> {
    serde_json::from_value(r["choice"].clone()).map_err(|_| "pilihan konteks tidak valid".to_string())
}
