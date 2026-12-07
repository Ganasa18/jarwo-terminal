//! Remote: the phone link (switch, server, pairing, paired phones,
//! Tailscale serve) and the machines on the owner's tailnet (SSH sessions).

use serde_json::{json, Value};

use super::Routed;
use crate::domains::remote::{config, tailnet};
use crate::domains::session::launch::{self, Start};
use crate::helpers::params::{arg, size, to_value};
use crate::infra::ws_server;

pub fn route(method: &str, p: &Value) -> Routed {
    match method {
        "remote_status" | "remote_enable" | "remote_pair" | "remote_device_remove" | "remote_serve" | "tailnet" | "ssh_open" => Some(call(method, p)),
        _ => None,
    }
}

fn call(method: &str, p: &Value) -> Result<Value, String> {
    match method {
        "remote_status" => status(),
        "remote_enable" => {
            let on: bool = arg(p, "enabled")?;
            let saved = config::set_enabled(on)?;
            if on {
                ws_server::start(saved.port);
            } else {
                ws_server::stop();
            }
            status()
        }
        "remote_pair" => {
            let (code, until_ms) = config::start_pairing();
            to_value(json!({ "code": code, "until_ms": until_ms }))
        }
        "remote_device_remove" => {
            config::remove_device(&arg::<String>(p, "id")?)?;
            status()
        }
        "remote_serve" => {
            config::serve(config::load().port, arg(p, "on")?)?;
            status()
        }
        "tailnet" => to_value(tailnet::status()),
        "ssh_open" => ssh_open(p),
        _ => unreachable!("routed above"),
    }
}

/// The phone link: switch, server, paired phones, Tailscale.
fn status() -> Result<Value, String> {
    let saved = config::load();
    to_value(json!({
        "enabled": saved.enabled,
        "running": ws_server::running(),
        "port": saved.port,
        "devices": config::devices(),
        "pairing_until_ms": config::pairing_open(),
        "tailscale": config::tailscale(saved.port),
    }))
}

/// A session that is `ssh <machine>` on the owner's tailnet.
fn ssh_open(p: &Value) -> Result<Value, String> {
    let target: String = arg(p, "target")?;
    if !tailnet::valid_target(&target) {
        return Err("nama mesin tidak sah".into());
    }
    let home = std::env::var("USERPROFILE").or_else(|_| std::env::var("HOME")).map_err(|_| "folder home tidak diketahui")?;
    let (cols, rows) = size(p);
    let host = target.rsplit_once('@').map_or(target.as_str(), |(_, h)| h);
    to_value(launch::start(Start {
        agent: format!("{}{target}", tailnet::PREFIX),
        cwd: home,
        title: Some(format!("SSH · {}", host.split('.').next().unwrap_or(host))),
        cols,
        rows,
        resume: None,
        prompt: None,
        chain: Vec::new(),
        id: None,
    })?)
}
