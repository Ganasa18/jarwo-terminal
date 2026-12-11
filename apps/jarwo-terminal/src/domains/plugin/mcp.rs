//! The MCP servers plugins bring, put into the agents that should have them
//! through each CLI's own `mcp add`, as the owner would. Nothing is added
//! until the owner turns a server on for an agent.

use serde::Serialize;
use serde_json::Value;

use super::active::{self, Active};
use super::model::Manifest;
use crate::domains::agent::mcp_install as cli;
use crate::domains::agent::scan;

const AGENTS: [(&str, &str); 3] = [("claude", "Claude Code"), ("codex", "Codex"), ("opencode", "OpenCode")];

#[derive(Serialize)]
pub struct Agent {
    id: &'static str,
    name: &'static str,
    found: bool,
    on: bool,
}

#[derive(Serialize)]
pub struct Server {
    name: String,
    /// The address or the command, as shown.
    what: String,
    agents: Vec<Agent>,
}

/// Its name in an agent's own list: whose it is, then its own name.
fn entry(plugin: &str, name: &str) -> String {
    format!("{plugin}-{name}").chars().map(|c| if c.is_ascii_alphanumeric() || c == '-' || c == '_' { c } else { '-' }).collect()
}

fn words(v: &Value) -> Vec<String> {
    v.as_array().into_iter().flatten().filter_map(Value::as_str).map(str::to_string).collect()
}

fn shown(s: &Value) -> String {
    match s["url"].as_str() {
        Some(url) => url.into(),
        None => std::iter::once(s["command"].as_str().unwrap_or_default().to_string()).chain(words(&s["args"])).collect::<Vec<_>>().join(" "),
    }
}

pub fn servers(p: &Active) -> Vec<Server> {
    let one = |s: &Value| {
        let name = s["name"].as_str()?.to_string();
        let agents = AGENTS.map(|(id, title)| Agent { id, name: title, found: scan::cached(id).is_some_and(|a| a.found), on: cli::installed_named(id, &entry(&p.id, &name)) });
        Some(Server { what: shown(s), agents: agents.into(), name })
    };
    p.manifest.list("mcpServers").iter().filter_map(one).collect()
}

/// What `mcp add` gets. A manifest's words go past cmd.exe for some CLIs, so
/// one that could mean something there is refused.
fn add_args(agent: &str, name: &str, s: &Value) -> Result<Vec<String>, String> {
    let mut out: Vec<String> = ["mcp", "add"].map(str::to_string).into();
    let text = |t: &str| t.to_string();
    if agent == "claude" {
        out.extend(["--scope", "user"].map(text));
    }
    if let Some(url) = s["url"].as_str() {
        if !url.starts_with("https://") && !url.starts_with("http://") {
            return Err("alamat server MCP harus https://".into());
        }
        match agent {
            "claude" => out.extend(["--transport", "http", name, url].map(text)),
            _ => out.extend([name, "--url", url].map(text)),
        }
    } else {
        let command = s["command"].as_str().filter(|c| !c.is_empty()).ok_or("server MCP ini tidak punya perintah")?;
        let env = s["env"].as_object().into_iter().flatten().filter_map(|(k, v)| Some(format!("{k}={}", v.as_str()?)));
        if agent == "claude" {
            // `--env` takes several, so the name comes first.
            out.push(text(name));
            out.extend(env.flat_map(|e| [text("--env"), e]));
        } else {
            out.extend(env.flat_map(|e| [text("--env"), e]));
            out.push(text(name));
        }
        out.push(text("--"));
        out.push(text(command));
        out.extend(words(&s["args"]));
    }
    if out.iter().any(|w| w.contains(['&', '|', '<', '>', '^', '%', '"', '\'', '!', '`', '\n', '\r'])) {
        return Err("server MCP ini memakai tanda yang tidak bisa dititipkan ke CLI dengan aman".into());
    }
    Ok(out)
}

pub fn set(id: &str, server: &str, agent: &str, on: bool) -> Result<(), String> {
    let p = active::one(id).map_err(|e| e.message)?;
    let s = p.manifest.list("mcpServers").iter().find(|s| s["name"] == server).ok_or("server MCP ini tidak ada di plugin")?;
    if !AGENTS.iter().any(|(a, _)| *a == agent) {
        return Err("agen ini tidak dikenal".into());
    }
    let name = entry(id, server);
    if !on {
        return cli::remove_entry(agent, &name);
    }
    cli::add_entry(agent, &name, &add_args(agent, &name, s)?)
}

/// Takes a plugin's servers out of every agent: it goes off or away.
pub fn remove_all(id: &str, m: &Manifest) {
    for s in m.list("mcpServers") {
        let Some(name) = s["name"].as_str() else { continue };
        for (agent, _) in AGENTS {
            if cli::installed_named(agent, &entry(id, name)) {
                let _ = cli::remove_entry(agent, &entry(id, name));
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn a_server_is_added_as_each_cli_wants_it() {
        let url = json!({ "name": "acme", "url": "https://mcp.acme.dev/mcp" });
        assert_eq!(add_args("claude", "x-acme", &url).unwrap().join(" "), "mcp add --scope user --transport http x-acme https://mcp.acme.dev/mcp");
        assert_eq!(add_args("codex", "x-acme", &url).unwrap().join(" "), "mcp add x-acme --url https://mcp.acme.dev/mcp");
        let local = json!({ "name": "l", "command": "npx", "args": ["-y", "@acme/mcp"], "env": { "A": "1" } });
        assert_eq!(add_args("claude", "x-l", &local).unwrap().join(" "), "mcp add --scope user x-l --env A=1 -- npx -y @acme/mcp");
        assert_eq!(add_args("codex", "x-l", &local).unwrap().join(" "), "mcp add --env A=1 x-l -- npx -y @acme/mcp");
        assert!(add_args("claude", "x", &json!({ "command": "a & del" })).is_err());
        assert_eq!(entry("acme.tools", "my mcp"), "acme-tools-my-mcp");
    }
}
