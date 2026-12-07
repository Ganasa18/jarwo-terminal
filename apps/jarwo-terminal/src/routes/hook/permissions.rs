//! A CLI in one of our sessions asks for permission: the card goes to the
//! window's Chat view and to the phone, and the first click answers. No
//! answer (or a timeout) hands the question back to the CLI itself.

use serde_json::{json, Value};
use tauri::{AppHandle, Emitter};

use crate::app::window::LABEL;
use crate::domains::remote;
use crate::infra::hook_pipe::pipe;

pub async fn request(app: &AppHandle, mut payload: Value) -> Option<String> {
    // The CLI can show its own question immediately when there is no card to answer.
    if remote::permissions::decisions(payload["tool_name"].as_str().unwrap_or_default()).is_empty() {
        return None;
    }
    let (id, mut rx) = pipe::register();
    payload["request_id"] = json!(id);
    remote::permissions::publish(&payload);
    tracing::info!("agent hook PermissionRequest {id}");
    let _ = app.emit_to(LABEL, "agent-hook", payload);
    let decision = pipe::wait_for_decision(&id, &mut rx, pipe::ACK_TIMEOUT, pipe::DECISION_TIMEOUT).await;
    pipe::forget(&id);
    remote::permissions::settled(&id);
    // The card must not stay clickable once the terminal has the question.
    let _ = app.emit_to(LABEL, "agent-hook-settled", json!({ "request_id": id }));
    decision
}
