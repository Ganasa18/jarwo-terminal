//! The plan usage Buddy's panel shows (domains/usage), for the phone: the 5-hour
//! and weekly windows, tokens, and tokens per day for the last week.

use serde_json::{json, Value};

use crate::domains::usage;
use crate::domains::usage::Provider;

pub async fn route(kind: &str, req: &super::Request) -> Option<Vec<Value>> {
    let request_id = req.request_id.clone();
    Some(vec![match kind {
        "usage" => super::blocking(&req.request_id, move || Ok(reply(&request_id))).await,
        "tokens" => {
            let days = req.body["days"].as_u64().unwrap_or(30).min(365) as u32;
            super::blocking(&req.request_id, move || Ok(crate::domains::usage::tokens::reply(&request_id, days))).await
        }
        _ => return None,
    }])
}

pub fn reply(request_id: &str) -> Value {
    let now = crate::helpers::time::now_ms();
    let read = usage::read(now);
    let items: Vec<Value> = [("claude", "Claude Code", &read.claude), ("codex", "Codex", &read.codex)]
        .into_iter()
        .filter_map(|(agent, name, p)| p.as_ref().map(|p| provider(agent, name, p)))
        .collect();
    json!({
        "type": "usage",
        "request_id": request_id,
        "now_ms": now,
        "usage": items,
        // Why Claude's limits may be missing: the bridge that reads them.
        "claude_limits": read.claude_statusline || read.claude_account,
    })
}

fn provider(agent: &str, name: &str, p: &Provider) -> Value {
    json!({
        "agent": agent,
        "name": name,
        "plan": p.plan,
        "session": p.session,
        "week": p.week,
        "other": p.other,
        "tokens": p.tokens,
        "tokens_label": p.tokens_label,
        "context_percent": p.context_percent,
        "daily": p.daily_tokens,
        "updated_ms": p.updated_ms,
        "source": p.source,
        // Old phones read these two.
        "fiveHour": p.session.as_ref().map(|w| w.used_percent.round()),
        "week_percent": p.week.as_ref().map(|w| w.used_percent.round()),
    })
}
