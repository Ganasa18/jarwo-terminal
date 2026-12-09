//! The agent CLIs on this PC (Agen di host) and the model servers on its
//! loopback (the Agen page).

use std::path::Path;

use serde_json::{json, Value};

use super::Routed;
use crate::domains::agent::scan;
use crate::helpers::params::{arg, to_value};

pub fn route(method: &str, p: &Value) -> Routed {
    Some(match method {
        "agents" => {
            let fresh = arg::<bool>(p, "rescan").unwrap_or(false);
            let cached: Vec<scan::Profile> = if fresh { Vec::new() } else { scan::all_cached() };
            to_value(if cached.is_empty() { scan::scan() } else { cached })
        }
        "agent_enabled" => enabled(p),
        "agent_add" => add(p),
        "local_models" => to_value(local_models()),
        // The models a CLI offers its login here (Orkestrasi › Model per tugas).
        "agent_models" => arg::<String>(p, "agent").and_then(|agent| to_value(crate::domains::agent::models::list(&agent, arg::<bool>(p, "refresh").unwrap_or(false)))),
        _ => return None,
    })
}

fn enabled(p: &Value) -> Result<Value, String> {
    let id: String = arg(p, "id")?;
    let on: bool = arg(p, "enabled")?;
    let mut prefs = scan::prefs();
    prefs.disabled.retain(|d| d != &id);
    if !on {
        prefs.disabled.push(id);
    }
    scan::save_prefs(&prefs)?;
    to_value(scan::scan())
}

/// A CLI the scan did not find, by its path.
fn add(p: &Value) -> Result<Value, String> {
    let path: String = arg(p, "path")?;
    let name = Path::new(&path).file_stem().map(|s| s.to_string_lossy().to_string()).filter(|s| !s.is_empty()).ok_or("perintah kosong")?;
    let mut prefs = scan::prefs();
    let id = format!("custom-{}", name.to_lowercase());
    prefs.custom.retain(|c| c.id != id);
    prefs.custom.push(scan::Custom { id, name, path });
    scan::save_prefs(&prefs)?;
    to_value(scan::scan())
}

/// Model servers on this PC's loopback (the Agen page): up or not.
fn local_models() -> Value {
    use std::net::{SocketAddr, TcpStream};
    use std::time::Duration;
    let up = |port: u16| TcpStream::connect_timeout(&SocketAddr::from(([127, 0, 0, 1], port)), Duration::from_millis(250)).is_ok();
    Value::Array(
        [("Ollama", 11434u16), ("LM Studio", 1234)]
            .into_iter()
            .map(|(name, port)| json!({ "name": name, "url": format!("127.0.0.1:{port}"), "up": up(port) }))
            .collect(),
    )
}
