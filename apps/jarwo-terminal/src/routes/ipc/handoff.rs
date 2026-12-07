//! Ctrl Shift H: continue the focused session in another CLI.

use serde::Deserialize;
use serde_json::Value;

use super::Routed;
use crate::domains::session::handoff::{self, Choice};
use crate::helpers::params::{arg, size, to_value};

#[derive(Deserialize)]
struct HandoffStart {
    id: String,
    target: String,
    markdown: String,
    choice: Choice,
    base: String,
    source_action: String,
}

pub fn route(method: &str, p: &Value) -> Routed {
    Some(match method {
        "handoff_preview" => preview(p),
        "handoff_start" => start(p),
        _ => return None,
    })
}

fn preview(p: &Value) -> Result<Value, String> {
    to_value(handoff::preview(&arg::<String>(p, "id")?, arg(p, "choice")?)?)
}

fn start(p: &Value) -> Result<Value, String> {
    let h: HandoffStart = serde_json::from_value(p.clone()).map_err(|e| e.to_string())?;
    let (cols, rows) = size(p);
    to_value(handoff::start(&h.id, &h.target, &h.markdown, h.choice, &h.base, &h.source_action, cols, rows)?)
}
