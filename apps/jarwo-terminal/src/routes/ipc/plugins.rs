//! Setelan › Plugin: what is installed and offered, installing, allowing and
//! removing; what the plugins in use put into the window; and the calls of
//! their panels, which the window passes on.

use serde_json::{json, Value};

use super::Routed;
use crate::domains::plugin::{self, catalog, content, desk, events, hooks, host, mine};
use crate::domains::session::launch::{self, Start};
use crate::helpers::params::{arg, size, to_value};

pub fn route(method: &str, p: &Value) -> Routed {
    method.starts_with("plugin").then(|| ask(method, p).unwrap_or_else(|| change(method, p)))
}

fn id(p: &Value) -> Result<String, String> {
    arg(p, "id")
}

/// `{ ok, value }` or `{ ok, error: { code, message } }`, as a panel gets it.
fn outcome(result: Result<Value, impl serde::Serialize>) -> Value {
    match result {
        Ok(value) => json!({ "ok": true, "value": value }),
        Err(error) => json!({ "ok": false, "error": error }),
    }
}

/// Calls that leave the installed plugins as they are; `None` for the rest.
fn ask(method: &str, p: &Value) -> Routed {
    Some((|| match method {
        "plugins" => to_value(mine::overview(arg(p, "again")?)),
        "plugin_catalog" => to_value(catalog::list(arg(p, "again")?)?),
        "plugin_cover" => to_value(catalog::cover(arg(p, "origin")?, &id(p)?)?),
        "plugin_content" => to_value(content::load()),
        "plugin_contributions" => Ok(plugin::contributions()),
        "plugin_details" => desk::details(&id(p)?),
        "plugin_call" => Ok(outcome(host::call(&id(p)?, host::Surface::Frame, arg(p, "method")?, &p["params"]))),
        "plugin_methods" => to_value(host::methods(host::Surface::Frame)),
        "plugin_command" => Ok(outcome(desk::command(&id(p)?, arg(p, "command")?, p["input"].clone()))),
        "plugin_compiled" => {
            let error: Option<String> = arg(p, "error")?;
            plugin::compiled(arg(p, "id")?, error.map_or_else(|| arg(p, "code"), Err));
            Ok(Value::Null)
        }
        "plugin_focus" => {
            events::focus(arg(p, "workspace")?);
            Ok(Value::Null)
        }
        "plugin_save" => to_value(hooks::save(arg(p, "workspace")?, arg(p, "path")?, arg(p, "text")?)?),
        "plugin_template" => to_value(desk::template(&id(p)?, arg(p, "path")?)?),
        "plugin_open_url" => desk::open_url(arg(p, "url")?).map(|_| Value::Null),
        "plugin_save_as" => to_value(desk::save_as(arg(p, "folder")?, arg(p, "name")?, arg(p, "data")?)?),
        "plugin_restart" => {
            desk::restart(&id(p)?);
            Ok(Value::Null)
        }
        "plugin_setting_set" => desk::set_setting(&id(p)?, arg(p, "key")?, p["value"].clone()).and_then(|_| desk::details(&id(p)?)),
        "plugin_server_set" => desk::set_server(&id(p)?, arg(p, "server")?, arg(p, "agent")?, arg(p, "on")?).and_then(|_| desk::details(&id(p)?)),
        "plugin_create" => create(p),
        _ => Err(UNKNOWN.into()),
    })())
    .filter(|r| r.as_ref().err().is_none_or(|e| e != UNKNOWN))
}

const UNKNOWN: &str = "?";

/// A new plugin of the owner's own; with an agent, a session that goes on with it.
fn create(p: &Value) -> Result<Value, String> {
    let dir = plugin::create(arg(p, "plugin")?)?;
    events::refresh();
    let agent: Option<String> = arg(p, "agent")?;
    let Some(agent) = agent.filter(|a| !a.is_empty()) else { return Ok(json!({ "dir": dir })) };
    let (cols, rows) = size(p);
    let prompt = plugin::task(&dir, &arg::<String>(p, "wish")?);
    let start = Start { agent, cwd: dir.display().to_string(), title: None, cols, rows, resume: None, prompt: Some(prompt), chain: Vec::new(), id: None };
    Ok(json!({ "dir": dir, "session": launch::start(start)? }))
}

/// A change answers with the page as it is now.
fn change(method: &str, p: &Value) -> Result<Value, String> {
    match method {
        "plugin_install" => {
            let shown: Option<plugin::Shown> = arg(p, "shown")?;
            plugin::install(arg(p, "origin")?, &id(p)?, &arg::<String>(p, "source")?, shown.as_ref())?;
        }
        "plugin_allow" => plugin::allow(&id(p)?)?,
        "plugin_remove" => {
            desk::forget_servers(&id(p)?);
            plugin::remove(&id(p)?)?;
        }
        "plugin_enable" => {
            let on: bool = arg(p, "on")?;
            if !on {
                desk::forget_servers(&id(p)?);
            }
            plugin::enable(&id(p)?, on)?;
        }
        "plugin_choose" => plugin::choose(&arg::<String>(p, "what")?, &arg::<String>(p, "choice")?)?,
        "plugin_source_add" => mine::add_source(&arg::<String>(p, "url")?)?,
        "plugin_folder_add" => mine::add_folder(&arg::<String>(p, "path")?)?,
        "plugin_source_remove" => mine::remove_source(&arg::<String>(p, "source")?)?,
        _ => return Err(format!("metode tidak dikenal: {method}")),
    }
    events::refresh();
    to_value(mine::overview(false))
}
