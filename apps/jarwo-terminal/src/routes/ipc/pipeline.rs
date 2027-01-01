//! Pipeline: a blueprint's review gates (PRD, flow, UI), the issue
//! generator, the Kanban and its orchestrator.

use serde_json::Value;

use super::{root, Routed};
use crate::domains::pipeline;
use crate::helpers::params::arg;

pub fn route(method: &str, p: &Value) -> Routed {
    match method {
        "flow_open" | "flow_review_start" | "flow_review_decide" | "flow_review_skip" | "flow_revise" | "flow_design_ui" | "flow_ui_link" | "flow_issues_start" | "flow_issues_request" | "flow_stages_set" | "flow_settings_save"
        | "flow_card_add" | "flow_card_move" | "flow_card_revise" | "flow_cards_clear" | "flow_orchestrate" | "flow_stop_all"
        | "flow_card_group" | "flow_plan_accept" | "flow_plan_again" | "flow_stuck"
        | "flow_card_use" | "flow_version_diff" | "flow_left" => Some(call(method, p)),
        "orchestration_open" => Some(root(p).map(|root| serde_json::to_value(pipeline::orchestration(&root)).unwrap_or_default())),
        "memory_list" => Some(root(p).and_then(|root| pipeline::memory_list(&root, &arg::<String>(p, "query").unwrap_or_default()))),
        "memory_forget" => Some(root(p).and_then(|root| pipeline::memory_forget(&root, &arg::<String>(p, "name")?, &arg::<String>(p, "id")?,
            &arg::<String>(p, "note").unwrap_or_default(), arg::<bool>(p, "forget")?))),
        "orchestration_save" => Some(root(p).and_then(|root| pipeline::orchestration_save(&root, arg(p, "settings")?))),
        // Which command proves a card's tests: the owner's window only, never an agent or the phone.
        "test_gate_open" => Some(root(p).map(|root| pipeline::gate_open(&root))),
        "test_gate_save" => Some(root(p).and_then(|root| pipeline::gate_save(&root, arg::<bool>(p, "on")?, &arg::<String>(p, "command")?))),
        "test_gate_try" => Some(root(p).and_then(|root| pipeline::gate_try(&root))),
        _ => None,
    }
}

fn call(method: &str, p: &Value) -> Result<Value, String> {
    let root = root(p)?;
    let name = arg::<String>(p, "name")?;
    let text = |key: &str| arg::<String>(p, key);
    let optional = |key: &str| arg::<String>(p, key).unwrap_or_default();
    match method {
        "flow_open" => pipeline::open(&root, &name),
        "flow_review_start" => pipeline::review_start(&root, &name, &text("stage")?, &text("mode")?, &arg::<Vec<String>>(p, "agents").unwrap_or_default(), &optional("target")),
        "flow_review_decide" => pipeline::review_decide(&root, &name, &text("stage")?, &text("verdict")?, &optional("notes")),
        "flow_review_skip" => pipeline::review_skip(&root, &name, &text("stage")?),
        "flow_revise" => pipeline::revise(&root, &name, &text("stage")?, &text("session")?, &optional("notes")),
        "flow_design_ui" => pipeline::design_ui(&root, &name, &text("session")?, &optional("target"), &optional("platform")),
        "flow_ui_link" => pipeline::link_design(&root, &name, &text("target")?),
        "flow_issues_start" => pipeline::issues_start(&root, &name, &text("agent")?),
        "flow_issues_request" => pipeline::issues_request(&root, &name, &text("agent")?, &text("text")?),
        "flow_stages_set" => pipeline::stages_set(&root, &name, arg::<bool>(p, "flows")?, arg::<bool>(p, "design")?, &optional("agent")),
        "flow_settings_save" => pipeline::settings_save(&root, &name, arg(p, "settings")?),
        "flow_card_add" => pipeline::card_add(&root, &name, &arg::<Value>(p, "issue")?),
        "flow_card_move" => pipeline::card_move(&root, &name, &text("id")?, &text("status")?, &optional("agent")),
        "flow_card_revise" => pipeline::card_revise_from(&root, &name, &text("id")?, &text("notes")?, arg::<usize>(p, "from").ok()),
        "flow_card_use" => pipeline::card_use(&root, &name, &text("id")?, arg::<usize>(p, "version")?),
        "flow_version_diff" => pipeline::version_diff(&root, &name, &text("id")?, arg::<usize>(p, "version")?),
        "flow_left" => pipeline::left(&root, &name, &text("action")?, &optional("id"), arg::<usize>(p, "at").unwrap_or(0)),
        "flow_cards_clear" => pipeline::cards_clear(&root, &name),
        "flow_orchestrate" => pipeline::orchestrate(&root, &name, arg::<bool>(p, "run")?, &optional("agent"), arg::<u32>(p, "parallel").unwrap_or(1)),
        "flow_stop_all" => pipeline::stop_all(&root, &name),
        "flow_card_group" => pipeline::card_group(&root, &name, &text("action")?, &text("id")?, &optional("with")),
        "flow_plan_accept" => pipeline::plan_accept(&root, &name),
        "flow_plan_again" => pipeline::plan_again(&root, &name),
        "flow_stuck" => pipeline::stuck_log(&root, &name),
        _ => unreachable!("routed above"),
    }
}
