//! MCP: the jarwo-terminal MCP server in each agent's config, and the hook
//! relay (preview the change, then apply exactly what was previewed), and the
//! token savers (RTK, Ponytail), the agents' skills and their MCP servers.

use serde_json::Value;

use super::Routed;
use crate::domains::security;
use crate::domains::agent::{hooks, mcp_install, mcp_servers, skills, token_tools};
use crate::helpers::params::{arg, to_value};

pub fn route(method: &str, p: &Value) -> Routed {
    match method {
        "safe_mode" | "safe_set" | "safe_scan" |
        "mcp_status" | "mcp_install" | "hooks_status" | "hooks_preview" | "hooks_apply" | "token_tools" | "token_tool_set" | "ponytail_level_set" |
        "skills" | "skill_set" | "skill_check" | "skill_install" | "skill_source_remove" |
        "mcp_servers" | "mcp_server_set" | "mcp_server_add" | "mcp_server_remove" => Some(call(method, p)),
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
        "skills" => to_value(skills::status()),
        "skill_set" => to_value(skills::set(&arg::<Vec<String>>(p, "names")?, agent(p).as_deref(), arg(p, "on")?)?),
        "skill_check" => to_value(skills::check(&arg::<String>(p, "source")?)?),
        "skill_install" => to_value(skills::install(&arg::<String>(p, "source")?, &arg::<Vec<String>>(p, "packs")?)?),
        "skill_source_remove" => to_value(skills::remove_source(&arg::<String>(p, "id")?)?),
        "mcp_servers" => to_value(mcp_servers::status()),
        "mcp_server_set" => to_value(mcp_servers::set(&arg::<String>(p, "name")?, agent(p).as_deref(), arg(p, "on")?)?),
        "mcp_server_add" => to_value(mcp_servers::add(&arg::<String>(p, "name")?, &arg::<String>(p, "target")?, &arg::<String>(p, "key").unwrap_or_default())?),
        "mcp_server_remove" => to_value(mcp_servers::remove(&arg::<String>(p, "name")?)?),
        _ => unreachable!("routed above"),
    }
}

/// One agent's id, or none (every agent).
fn agent(p: &Value) -> Option<String> {
    p["agent"].as_str().filter(|a| !a.is_empty()).map(str::to_string)
}
