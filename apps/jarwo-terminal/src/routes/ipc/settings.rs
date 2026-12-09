//! Setelan and the status bar: the interface and agent language, the design
//! looks (Gaya desain), and the Claude / Codex plan usage.

use serde_json::{json, Value};

use super::Routed;
use crate::domains::settings::{design_styles, ui_language};
use crate::domains::usage;
use crate::helpers::params::{arg, to_value};

pub fn route(method: &str, p: &Value) -> Routed {
    match method {
        "ui_language_set" => Some(set_language(p)),
        "design_styles" => Some(to_value(design_styles::load())),
        "design_styles_save" => Some(save_styles(p)),
        "usage" => Some(to_value(plan_usage())),
        _ => None,
    }
}

fn set_language(p: &Value) -> Result<Value, String> {
    ui_language::save(arg(p, "ui")?, arg(p, "agent")?)?;
    Ok(Value::Null)
}

fn save_styles(p: &Value) -> Result<Value, String> {
    let save: design_styles::Save = serde_json::from_value(p.clone()).map_err(|e| format!("Gaya desain tidak terbaca: {e}"))?;
    design_styles::save(&save).and_then(to_value)
}

/// Claude and Codex limits as the usage reader already has them (domains/usage).
fn plan_usage() -> Value {
    let u = usage::read(crate::helpers::time::now_ms());
    let pct = |w: &Option<usage::Window>| w.as_ref().map(|w| w.used_percent.round());
    let row = |agent: &str, p: &Option<usage::Provider>| p.as_ref().map(|p| json!({ "agent": agent, "fiveHour": pct(&p.session), "week": pct(&p.week) }));
    Value::Array([row("claude", &u.claude), row("codex", &u.codex)].into_iter().flatten().collect())
}
