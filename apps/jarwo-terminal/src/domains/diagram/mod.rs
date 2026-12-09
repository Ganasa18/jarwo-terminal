//! The agents' diagram tools (`diagram_baca`, `diagram_tulis`, arriving on the
//! hook pipe as `JarwoDiagram`): read and write the Diagram view's flows and
//! sequence diagrams. Like the canvas tools, the work is done by the window
//! (`ui/src/domains/diagram/agent/agent.ts`), which turns Mermaid into shapes
//! and shows the owner the change as it lands; this hands the call over and
//! waits for its answer.

use std::collections::HashMap;
use std::sync::Mutex;
use std::time::Duration;

use serde_json::{json, Value};
use tauri::{AppHandle, Emitter};
use tokio::sync::oneshot;

use crate::domains::design::tool as design_tool;
use crate::domains::workspace::files as project_files;

/// Reading or writing one diagram is quick; only a window that is gone takes this long.
const BUDGET: Duration = Duration::from_secs(20);

static PENDING: Mutex<Option<HashMap<u64, oneshot::Sender<Value>>>> = Mutex::new(None);
static NEXT: Mutex<u64> = Mutex::new(0);

pub async fn handle(app: &AppHandle, payload: &Value) -> String {
    let reply = match run(app, payload).await {
        Ok(text) => json!({ "ok": true, "text": text }),
        Err(error) => json!({ "ok": false, "error": error }),
    };
    reply.to_string()
}

/// The window's answer to a request.
pub fn reply(id: u64, answer: Value) -> Result<(), String> {
    let waiting = PENDING.lock().unwrap().as_mut().and_then(|m| m.remove(&id)).ok_or("permintaan ini sudah tidak menunggu")?;
    waiting.send(answer).map_err(|_| "agen sudah berhenti menunggu".to_string())
}

async fn run(app: &AppHandle, p: &Value) -> Result<String, String> {
    let (session, root) = design_tool::session_root(p)?;
    let id = {
        let mut n = NEXT.lock().unwrap();
        *n += 1;
        *n
    };
    let (tx, rx) = oneshot::channel();
    PENDING.lock().unwrap().get_or_insert_with(HashMap::new).insert(id, tx);
    let sent = app.emit_to(crate::infra::events::WINDOW, "diagram-request", json!({
        "id": id, "root": project_files::plain_path(&root.display().to_string()), "session": session, "tool": p["tool"], "args": p["arguments"],
    }));
    let got = if sent.is_ok() { tokio::time::timeout(BUDGET, rx).await.ok().and_then(Result::ok) } else { None };
    PENDING.lock().unwrap().as_mut().map(|m| m.remove(&id));
    let answer = got.ok_or("Jendela Jarwo Terminal tidak menjawab. Minta pemilik membuka Jarwo Terminal, lalu coba lagi.")?;
    if let Some(error) = answer["error"].as_str() {
        return Err(error.to_string());
    }
    Ok(answer["text"].as_str().unwrap_or_default().to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_answer_nobody_waits_for_is_refused() {
        assert!(reply(u64::MAX, json!({ "text": "x" })).is_err());
    }

    #[test]
    fn a_waiting_request_gets_the_windows_answer() {
        let (tx, mut rx) = oneshot::channel();
        PENDING.lock().unwrap().get_or_insert_with(HashMap::new).insert(u64::MAX - 1, tx);
        reply(u64::MAX - 1, json!({ "text": "Tersimpan." })).unwrap();
        assert_eq!(rx.try_recv().unwrap()["text"], "Tersimpan.");
    }
}
