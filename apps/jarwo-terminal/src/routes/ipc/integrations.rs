//! MCP: the jarwo-terminal MCP server in each agent's config, and the hook
//! relay (preview the change, then apply exactly what was previewed).

use serde_json::Value;

use super::Routed;
use crate::domains::agent::{hooks, mcp_install};
use crate::helpers::params::{arg, to_value};

pub fn route(method: &str, p: &Value) -> Routed {
    match method {
        "mcp_status" | "mcp_install" | "hooks_status" | "hooks_preview" | "hooks_apply" => Some(call(method, p)),
        _ => None,
    }
}

fn call(method: &str, p: &Value) -> Result<Value, String> {
    match method {
        "mcp_status" => to_value(mcp_install::status()),
        "mcp_install" => to_value(mcp_install::set(&arg::<String>(p, "agent")?, arg(p, "on")?)?),
        "hooks_status" => to_value(hooks::status()?),
        "hooks_preview" => to_value(hooks::preview(&arg::<String>(p, "agent")?, arg(p, "install")?)?),
        "hooks_apply" => to_value(hooks::apply(&arg::<String>(p, "agent")?, arg(p, "install")?, &arg::<String>(p, "fingerprint")?)?),
        _ => unreachable!("routed above"),
    }
}
