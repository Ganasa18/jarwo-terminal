//! The phone's requests: JSON frames that infra/ws_server reads after a
//! phone paired or showed its token. One module per area; each `route`
//! answers the kinds it owns and returns `None` for the rest.
//!
//!   sessions     sessions, agents, attach, detach, input, submit, keys, resize, stop, forget, spawn, resume, upload
//!   permissions  permissions, permission_ack, permission_answer
//!   review       files, file_diff, summary, turn_*, edits, edit_diff, edit_decide
//!   transcript   transcript, image (with picture cards: cards.rs)
//!   folders      folders
//!   files        file_put, file_get, file_list (documents both ways; `files` itself is review's)
//!   usage        usage, tokens
//!   designs      designs
//!   cards        open_card (picture cards ride on transcript items)
//!   handoff      handoff_preview, handoff_start
//!   pipeline     pipeline_*, spec_create, spec_answer (the design's pictures: gallery.rs)
//!   github       github_* (domains/workspace/github)
//!   knowledge    knowledge_proposals, knowledge_decide (domains/knowledge/phone.rs)
//!
//! Every error answers its request (`request_id`): without it the phone
//! only sees a general error and waits for the request until it times out.

mod cards;
mod designs;
mod files;
pub mod folders;
mod gallery;
mod handoff;
mod permissions;
pub mod pipeline;
pub mod review;
mod sessions;
pub mod transcript;
mod usage;

use std::collections::HashSet;

use serde_json::{json, Value};
use tokio::sync::mpsc::UnboundedSender;

use crate::domains::{knowledge, remote, session, workspace};

/// One phone request and the fields every route reads.
pub(crate) struct Request {
    pub body: Value,
    /// The session it is about (may be empty).
    pub id: String,
    pub request_id: String,
}

impl Request {
    fn new(body: &Value) -> Self {
        Self {
            id: body["id"].as_str().unwrap_or_default().to_string(),
            request_id: body["request_id"].as_str().unwrap_or_default().to_string(),
            body: body.clone(),
        }
    }

    /// A text field, empty when missing.
    pub fn text(&self, key: &str) -> String {
        self.body[key].as_str().unwrap_or_default().to_string()
    }

    /// The terminal size the phone asks for, within sane bounds.
    pub fn size(&self) -> (u16, u16) {
        (self.body["cols"].as_u64().unwrap_or(80).min(400) as u16, self.body["rows"].as_u64().unwrap_or(30).min(200) as u16)
    }
}

pub(crate) fn error(request_id: &str, message: impl std::fmt::Display) -> Value {
    json!({ "type": "error", "request_id": request_id, "message": message.to_string() })
}

/// Work that touches the disk or the processes, off the connection's task;
/// a failure becomes an error that answers the request.
pub(crate) async fn blocking(request_id: &str, work: impl FnOnce() -> Result<Value, String> + Send + 'static) -> Value {
    match tauri::async_runtime::spawn_blocking(work).await {
        Ok(Ok(v)) => v,
        Ok(Err(e)) => error(request_id, e),
        Err(e) => error(request_id, e),
    }
}

/// Who is this: the first frame must pair with the code shown on the PC
/// (once, gets a token) or present that token (`hello`). Returns the frames
/// to send back and, when the phone is known, its device name.
pub fn authenticate(first: &Value, login: &str) -> (Vec<Value>, Option<String>) {
    let mut frames = Vec::new();
    let device = match first["type"].as_str() {
        Some("pair") => match remote::config::pair(first["code"].as_str().unwrap_or_default(), first["name"].as_str().unwrap_or_default(), login) {
            Ok(token) => {
                frames.push(json!({ "type": "paired", "token": token }));
                remote::config::check_token(&token, login)
            }
            Err(e) => return (vec![json!({ "type": "error", "message": e })], None),
        },
        Some("hello") => remote::config::check_token(first["token"].as_str().unwrap_or_default(), login),
        _ => None,
    };
    match device {
        Some(device) => (frames, Some(device.name)),
        None => {
            frames.push(json!({ "type": "error", "message": "tidak dikenal — pasangkan HP dari Jarwo Terminal di PC" }));
            (frames, None)
        }
    }
}

/// The first frame after a phone connects, and the answer to `sessions`.
pub fn welcome(device: &str) -> Value {
    json!({
        "type": "sessions",
        "device": device,
        "pc": std::env::var("COMPUTERNAME").unwrap_or_default(),
        "sessions": session::sessions::list(),
        "workspaces": workspace::projects::workspaces(),
        "capabilities": ["keys", "upload", "transcript", "tool_output", "image", "forget", "folders", "usage", "tokens", "handoff", "permissions", "files", "file_diff", "summary", "designs",
            "pipeline_read_v1", "spec_v1", "pipeline_review_v1", "pipeline_control_v1", "pipeline_diagram_v1", "pipeline_manage_v1", "pipeline_qa_media_v1", "qa_chat_v1", "turn_review_v1",
            // Diagram and spec picture cards in the transcript, and open_card (routes/ws/cards.rs).
            "picture_cards_v1", "submit_v1", "knowledge_v1", "files_v1", "feature_tests_v1", "tests_list_v1", "github_v1", "agent_edits_v1",
            // Every card with its steps in pipeline_list, and pipeline_card_revise.
            "work_inbox_v1",
            // pipeline_log, and `setup` (the PC's agent settings) in pipeline_list.
            "work_log_v1",
            // `roads` in pipeline_list: how far each card is, in steps.
            "pipeline_road_v1"],
        "permissions": remote::permissions::snapshot(),
    })
}

/// The replies to send now. Slow requests reply later through `late`,
/// so the session output and events keep flowing meanwhile.
pub async fn handle(body: &Value, device: &str, attached: &mut HashSet<String>, late: &UnboundedSender<Value>) -> Vec<Value> {
    let kind = body["type"].as_str().unwrap_or_default().to_string();
    if kind == "submit" {
        let body = body.clone();
        let request = body["request_id"].as_str().unwrap_or_default().to_owned();
        let late = late.clone();
        tauri::async_runtime::spawn(async move {
            let _ = late.send(blocking(&request, move || sessions::submit(&body)).await);
        });
        return Vec::new();
    }
    let test = crate::domains::qa::feature_phone::handles(&kind);
    if test || matches!(kind.as_str(), "qa_runs" | "qa_media" | "qa_cancel") {
        let body = body.clone();
        let request = body["request_id"].as_str().unwrap_or_default().to_owned();
        let late = late.clone();
        tauri::async_runtime::spawn(async move {
            let answer = if test { crate::domains::qa::feature_phone::phone } else { crate::domains::qa::standalone::phone };
            let reply = blocking(&request, move || answer(&body)).await;
            let _ = late.send(reply);
        });
        return Vec::new();
    }
    if kind == "submit" {
        let body = body.clone();
        let request = body["request_id"].as_str().unwrap_or_default().to_owned();
        let late = late.clone();
        tauri::async_runtime::spawn(async move {
            let _ = late.send(blocking(&request, move || sessions::submit(&body)).await);
        });
        return Vec::new();
    }
    let github = workspace::github::handles(&kind);
    if github || knowledge::phone_handles(&kind) {
        let body = body.clone();
        let request = body["request_id"].as_str().unwrap_or_default().to_owned();
        let late = late.clone();
        tauri::async_runtime::spawn(async move {
            let answer = if github { workspace::github::phone } else { knowledge::phone_reply };
            let _ = late.send(blocking(&request, move || answer(&body)).await);
        });
        return Vec::new();
    }
    if pipeline::handles(&kind) {
        let late = late.clone();
        let body = body.clone();
        tauri::async_runtime::spawn(async move {
            let _ = late.send(pipeline::handle(body).await);
        });
        return Vec::new();
    }
    let req = Request::new(body);
    let kind = kind.as_str();
    let routed = match kind {
        "sessions" => {
            let mut snapshot = welcome(device);
            if !req.request_id.is_empty() {
                snapshot["request_id"] = json!(req.request_id);
            }
            Some(vec![snapshot])
        }
        "permissions" | "permission_ack" | "permission_answer" => permissions::route(kind, &req),
        "files" | "file_diff" | "summary" | "review_begin" | "turn_diff" | "turn_restore" | "turn_compare" | "turn_review" | "edits" | "edit_diff" | "edit_decide" => return review::dispatch(req, late),
        "transcript" | "tool_output" | "image" => transcript::route(kind, &req).await,
        "folders" => folders::route(&req).await,
        "file_put" | "file_get" | "file_list" => files::route(kind, &req).await,
        "usage" | "tokens" => usage::route(kind, &req).await,
        "designs" => designs::route(&req).await,
        "open_card" => Some(vec![cards::open(&req)]),
        "handoff_preview" | "handoff_start" => handoff::route(kind, &req).await,
        _ => sessions::route(kind, &req, attached).await,
    };
    routed.unwrap_or_else(|| vec![error(&req.request_id, format!("tidak dikenal: {kind}"))])
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn errors_answer_their_request() {
        let e = error("r-17", "sesi tidak berjalan");
        assert_eq!((e["type"].as_str(), e["request_id"].as_str(), e["message"].as_str()), (Some("error"), Some("r-17"), Some("sesi tidak berjalan")));
    }

    #[test]
    fn pipeline_capabilities_are_advertised() {
        let caps = welcome("")["capabilities"].clone();
        for cap in ["pipeline_read_v1", "spec_v1", "pipeline_review_v1", "pipeline_control_v1", "pipeline_diagram_v1", "pipeline_manage_v1", "knowledge_v1"] {
            assert!(caps.as_array().unwrap().iter().any(|c| c == cap), "{cap}");
        }
    }

    #[tokio::test]
    async fn phone_can_refresh_its_session_snapshot_during_a_review() {
        let (late, mut replies) = tokio::sync::mpsc::unbounded_channel();
        let mut attached = HashSet::new();
        let review = json!({"type": "file_diff", "id": "missing-session", "request_id": "review-1"});
        assert!(handle(&review, "HP owner", &mut attached, &late).await.is_empty());

        let refresh = json!({"type": "sessions", "request_id": "sync-1"});
        let frames = handle(&refresh, "HP owner", &mut attached, &late).await;
        let snapshot = &frames[0];
        assert_eq!(snapshot["type"], "sessions");
        assert_eq!(snapshot["device"], "HP owner");
        assert_eq!(snapshot["request_id"], "sync-1");
        assert!(snapshot["permissions"].is_array());
        for cap in ["transcript", "permissions", "files", "file_diff", "summary"] {
            assert!(snapshot["capabilities"].as_array().unwrap().iter().any(|value| value == cap));
        }

        let result = tokio::time::timeout(std::time::Duration::from_secs(5), replies.recv()).await.unwrap().unwrap();
        assert_eq!(result["type"], "error");
        assert_eq!(result["request_id"], "review-1");
    }
}
