//! The machines on the owner's tailnet, for the Remote view: read from
//! `tailscale status --json`, so nothing is typed in by hand (no host, port
//! or key). A session on one of them is `tailscale ssh [user@]host` in a
//! PTY, shown in a tab like a local one; Tailscale SSH does the login, Buddy
//! keeps no key or password.

use std::path::PathBuf;

use serde::Serialize;
use serde_json::Value;

use super::remote_config;
use super::scan::{Login, Profile};

/// Agent ids of SSH sessions: `ssh:host` or `ssh:user@host`.
pub const PREFIX: &str = "ssh:";

#[derive(Serialize, Debug, PartialEq)]
pub struct Machine {
    /// Short name ("homeserver").
    pub name: String,
    /// MagicDNS name, what `tailscale ssh` is given.
    pub dns: String,
    pub os: String,
    pub ip: String,
    pub online: bool,
    /// Runs Tailscale SSH (it publishes SSH host keys).
    pub ssh: bool,
    /// This PC.
    pub this: bool,
    pub last_seen: String,
}

#[derive(Serialize, Default)]
pub struct Tailnet {
    pub installed: bool,
    pub machines: Vec<Machine>,
    pub error: String,
}

pub fn status() -> Tailnet {
    if remote_config::tailscale_exe().is_none() {
        return Tailnet::default();
    }
    match remote_config::run(&["status", "--json"]).and_then(|s| serde_json::from_str::<Value>(&s).map_err(|e| e.to_string())) {
        Ok(v) => Tailnet { installed: true, machines: machines(&v), error: String::new() },
        Err(error) => Tailnet { installed: true, machines: Vec::new(), error },
    }
}

/// This PC first, then online machines, then by name.
fn machines(v: &Value) -> Vec<Machine> {
    let mut out: Vec<Machine> = v["Peer"].as_object().into_iter().flatten().filter_map(|(_, p)| machine(p, false)).collect();
    out.sort_by(|a, b| b.online.cmp(&a.online).then_with(|| a.name.cmp(&b.name)));
    if let Some(me) = machine(&v["Self"], true) {
        out.insert(0, me);
    }
    out
}

fn machine(p: &Value, this: bool) -> Option<Machine> {
    let text = |k: &str| p[k].as_str().unwrap_or_default().to_string();
    let dns = text("DNSName").trim_end_matches('.').to_string();
    let name = dns.split('.').next().filter(|s| !s.is_empty()).map(str::to_string).unwrap_or_else(|| text("HostName"));
    if name.is_empty() {
        return None;
    }
    Some(Machine {
        name,
        dns,
        os: text("OS"),
        ip: p["TailscaleIPs"].as_array().and_then(|a| a.first()).and_then(Value::as_str).unwrap_or_default().to_string(),
        online: this || p["Online"].as_bool().unwrap_or(false),
        ssh: p["sshHostKeys"].as_array().is_some_and(|k| !k.is_empty()),
        this,
        last_seen: text("LastSeen"),
    })
}

/// `user@host` as typed in the Remote view: host from the tailnet list,
/// user a plain login name. Nothing that a shell or ssh would read as an
/// option or a second argument.
pub fn valid_target(target: &str) -> bool {
    let (user, host) = target.rsplit_once('@').unwrap_or(("", target));
    let plain = |s: &str, extra: &[char]| s.chars().all(|c| c.is_ascii_alphanumeric() || extra.contains(&c));
    !host.is_empty() && !host.starts_with(['-', '.']) && plain(host, &['-', '.']) && !user.starts_with('-') && plain(user, &['-', '_', '.'])
}

/// The PTY's program for an SSH session's agent id: `tailscale ssh target`.
pub fn profile(id: &str) -> Option<(Profile, Vec<String>)> {
    let target = id.strip_prefix(PREFIX).filter(|t| valid_target(t))?;
    let exe: PathBuf = remote_config::tailscale_exe()?;
    let host = target.rsplit_once('@').map_or(target, |(_, h)| h);
    let profile = Profile {
        id: id.to_string(),
        name: format!("SSH {host}"),
        short: "SH".into(),
        color: "#4b7bec".into(),
        kind: "generic",
        command: format!("tailscale ssh {target}"),
        path: exe,
        version: String::new(),
        runtime: "Tailscale SSH".into(),
        nvm: false,
        node_dir: None,
        login: Login { state: "ok", label: "Tailscale SSH".into() },
        transcript: false,
        enabled: true,
        found: true,
        shell: true,
    };
    Some((profile, vec!["ssh".into(), target.to_string()]))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn lists_this_pc_then_online_peers() {
        let v = json!({
            "Self": { "DNSName": "laptop.tail1.ts.net.", "OS": "windows", "TailscaleIPs": ["100.1.1.1"] },
            "Peer": {
                "a": { "DNSName": "vps.tail1.ts.net.", "OS": "linux", "Online": false, "TailscaleIPs": ["100.1.1.3"] },
                "b": { "DNSName": "homeserver.tail1.ts.net.", "OS": "linux", "Online": true, "TailscaleIPs": ["100.1.1.2"], "sshHostKeys": ["ssh-ed25519 AAA"] }
            }
        });
        let m = machines(&v);
        assert_eq!(m.iter().map(|m| m.name.as_str()).collect::<Vec<_>>(), ["laptop", "homeserver", "vps"]);
        assert!(m[0].this && m[0].online);
        assert!(m[1].ssh && !m[2].ssh);
        assert_eq!(m[1].dns, "homeserver.tail1.ts.net");
    }

    #[test]
    fn targets_cannot_smuggle_options() {
        assert!(valid_target("homeserver.tail1.ts.net"));
        assert!(valid_target("homeserver@homeserver"));
        assert!(!valid_target("-oProxyCommand=calc"));
        assert!(!valid_target("me@-oX"));
        assert!(!valid_target("-me@host"));
        assert!(!valid_target("host name"));
        assert!(!valid_target("host;calc"));
        assert!(!valid_target(""));
    }
}
