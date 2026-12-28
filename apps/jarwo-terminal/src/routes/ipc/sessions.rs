//! The sessions in the window: the list, starting and resuming, typing,
//! the terminal's size and screen, stopping, forgetting, renaming, and the
//! conversation for the Chat view.

use serde_json::{json, Value};

use super::Routed;
use crate::domains::agent::scan;
use crate::domains::session::launch::{self, Start};
use crate::domains::session::{pty, sessions};
use crate::domains::workspace::projects;
use crate::helpers::params::{arg, size, to_value};
use crate::routes::ws::transcript;

pub fn route(method: &str, p: &Value) -> Routed {
    Some(match method {
        "state" => to_value(json!({
            "sessions": sessions::list(),
            "workspaces": projects::workspaces(),
            "conpty": pty::sideloaded(),
        })),
        "spawn" => spawn(p),
        "resume" => resume(p),
        "write" => write(p),
        "attach_keep" => attach_keep(p),
        "submit" => submit(p),
        "resize" => resize(p),
        "snapshot" => snapshot(p),
        "stop" => stop(p),
        "forget" => arg::<String>(p, "id").and_then(|id| to_value(sessions::forget(&id))),
        "rename" => rename(p),
        // The Chat view: the same turns the phone reads (routes/ws/transcript).
        "tool_output" => arg::<&str>(p, "id").and_then(|id| crate::domains::session::output::read(id, p)),
        "session_file" => arg::<&str>(p, "id").and_then(|id| to_value(transcript::written_file(id, arg::<&str>(p, "path")?)?)),
        "transcript" => arg::<&str>(p, "id").map(|id| transcript::reply(id, "", arg::<&str>(p, "after").unwrap_or_default())),
        // Accepting or putting back what the agent changed (routes/ws/review/edits.rs), as on the phone.
        "edits" | "edit_diff" | "edit_decide" => {
            let mut body = p.clone();
            body["type"] = json!(method);
            crate::routes::ws::review::review(&body)
        }
        _ => return None,
    })
}

fn spawn(p: &Value) -> Result<Value, String> {
    let (cols, rows) = size(p);
    to_value(launch::start(Start {
        agent: arg(p, "agent")?,
        cwd: arg(p, "cwd")?,
        title: arg(p, "title").ok().flatten(),
        cols,
        rows,
        resume: None,
        prompt: None,
        chain: Vec::new(),
        id: None,
    })?)
}

fn resume(p: &Value) -> Result<Value, String> {
    let (cols, rows) = size(p);
    to_value(launch::resume(&arg::<String>(p, "id")?, cols, rows)?)
}

/// A file dropped onto a pane, its bytes as base64: kept locally, its path back.
fn attach_keep(p: &Value) -> Result<Value, String> {
    use base64::Engine as _;
    let bytes = base64::engine::general_purpose::STANDARD.decode(arg::<String>(p, "data")?).map_err(|e| e.to_string())?;
    to_value(crate::domains::session::attach::keep(&arg::<String>(p, "name")?, &bytes)?)
}

fn write(p: &Value) -> Result<Value, String> {
    let live = sessions::live(arg::<&str>(p, "id")?).ok_or("sesi tidak berjalan")?;
    live.pty.write(arg::<&str>(p, "data")?.as_bytes())?;
    Ok(Value::Null)
}

fn submit(p: &Value) -> Result<Value, String> {
    let id = arg::<&str>(p, "id")?;
    let info = sessions::get(id).ok_or("sesi tidak ditemukan")?;
    if info.state == "ask" {
        return Err("Jawab permintaan izin atau pertanyaan agen terlebih dahulu.".into());
    }
    let live = sessions::live(id).ok_or("sesi tidak berjalan")?;
    let text = arg::<&str>(p, "text")?;
    if scan::cached(&info.agent).is_some_and(|profile| profile.shell) {
        live.pty.submit_plain(text)?;
    } else {
        launch::submit_prompt(id, text)?;
    }
    Ok(Value::Null)
}

fn resize(p: &Value) -> Result<Value, String> {
    if let Some(live) = sessions::live(arg::<&str>(p, "id")?) {
        let (cols, rows) = size(p);
        live.pty.resize(cols, rows)?;
    }
    Ok(Value::Null)
}

fn snapshot(p: &Value) -> Result<Value, String> {
    let id: &str = arg(p, "id")?;
    match sessions::snapshot(id) {
        Some((seq, data)) => {
            let (cols, rows) = sessions::live(id).and_then(|live| live.pty.size()).unwrap_or_default();
            to_value(json!({ "seq": seq, "data": data, "cols": cols, "rows": rows }))
        }
        // Not running: the screen it left, if any.
        None => {
            let data = std::fs::read(sessions::screen_log(id)).map(|b| String::from_utf8_lossy(&b).into_owned()).unwrap_or_default();
            to_value(json!({ "seq": 0, "data": data }))
        }
    }
}

fn stop(p: &Value) -> Result<Value, String> {
    sessions::stop_by_owner(&arg::<String>(p, "id")?);
    Ok(Value::Null)
}

fn rename(p: &Value) -> Result<Value, String> {
    let title: String = arg(p, "title")?;
    to_value(sessions::update(&arg::<String>(p, "id")?, |s| {
        s.title = sessions::short(title.trim(), 80);
        s.named = true;
    }))
}
