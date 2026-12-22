//! MCP: the jarwo-terminal MCP server in each agent's config, and the hook
//! relay (preview the change, then apply exactly what was previewed), and the
//! token savers (RTK, Ponytail).

use serde_json::Value;

use super::Routed;
use crate::domains::security;
use crate::domains::agent::{hooks, mcp_install, token_tools};
use crate::helpers::params::{arg, to_value};

pub fn route(method: &str, p: &Value) -> Routed {
    match method {
        "safe_mode" | "safe_set" | "safe_scan" |
        "mcp_status" | "mcp_install" | "hooks_status" | "hooks_preview" | "hooks_apply" | "token_tools" | "token_tool_set" | "ponytail_level_set" => Some(call(method, p)),
        _ => None,
    }
}

fn call(method: &str, p: &Value) -> Result<Value, String> {
    match method {
        "safe_mode" => to_value(security::mode()?),
        "safe_set" => to_value(security::set(arg(p, "mode")?)?),
        "safe_scan" => to_value(security::scan(&super::root(p)?, || false)),
        "mcp_status" => to_value(mcp_install::status()),
        "mcp_install" => to_value(mcp_install::set(&arg::<String>(p, "agent")?, arg(p, "on")?)?),
        "hooks_status" => to_value(hooks::status()?),
        "hooks_preview" => to_value(hooks::preview(&arg::<String>(p, "agent")?, arg(p, "install")?)?),
        "hooks_apply" => to_value(hooks::apply(&arg::<String>(p, "agent")?, arg(p, "install")?, &arg::<String>(p, "fingerprint")?)?),
        "token_tools" => to_value(token_tools::status()),
        "token_tool_set" => to_value(token_tools::set(&arg::<String>(p, "tool")?, arg(p, "on")?)?),
        "ponytail_level_set" => to_value(token_tools::set_level(&arg::<String>(p, "level")?)?),
        _ => unreachable!("routed above"),
    }
}
