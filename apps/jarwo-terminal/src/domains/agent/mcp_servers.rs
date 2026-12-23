//! Setelan › MCP: every MCP server in the agents' configs, switched on or off
//! per agent, and servers added from Jarwo.
//!
//! jarwo-terminal (Jarwo's own) goes through mcp_install. Any other server is
//! written in each CLI's own way: Claude Code's `mcp add-json`, Codex's
//! `mcp add` (plus its header lines in config.toml), an entry in OpenCode's
//! config. Pi has no MCP of its own, only Jarwo's bridge.
//!
//! What a server is (address or command) is kept in Jarwo's list, so one
//! switched off everywhere can come back; a server found only in a CLI's config
//! is copied into that list the first time it is switched. An API key is
//! stored encrypted for this Windows user and given to the sessions Jarwo
//! starts as an environment variable; configs only name that variable.

use std::collections::{BTreeMap, BTreeSet};
use std::path::PathBuf;
use std::time::Duration;

use base64::Engine;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use super::{mcp_install, scan};
use crate::infra::platform;

const AGENTS: [(&str, &str); 4] = [("claude", "Claude Code"), ("codex", "Codex"), ("opencode", "OpenCode"), ("pi", "Pi")];
const BUILTIN: [&str; 2] = [mcp_install::NAME, "jarwo-desain"];

/// What a server is: an address (`url`) or a command.
#[derive(Serialize, Deserialize, Clone, Default, Debug, PartialEq)]
pub struct Def {
    pub name: String,
    #[serde(default)]
    pub url: String,
    #[serde(default)]
    pub command: String,
    #[serde(default)]
    pub args: Vec<String>,
    #[serde(default)]
    pub env: BTreeMap<String, String>,
    /// Headers as they were written (no key of ours).
    #[serde(default)]
    pub headers: BTreeMap<String, String>,
    /// The header the stored key goes in ("" = no key).
    #[serde(default)]
    pub key_header: String,
    /// In mcp-servers.json only: the whole Def, DPAPI-sealed, when it holds a
    /// secret (a key in its args, env, headers or address). Empty in memory.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub sealed: String,
}

#[derive(Serialize)]
pub struct AgentInfo {
    pub id: &'static str,
    pub name: &'static str,
    /// It takes servers other than Jarwo's.
    pub any: bool,
}

#[derive(Serialize)]
pub struct Server {
    pub name: String,
    pub builtin: bool,
    /// The address or the command, as shown.
    pub target: String,
    pub on: Vec<&'static str>,
    pub has_key: bool,
}

#[derive(Serialize)]
pub struct Status {
    pub agents: Vec<AgentInfo>,
    pub servers: Vec<Server>,
    pub errors: Vec<String>,
}

fn list_file() -> PathBuf {
    platform::config_dir().join("mcp-servers.json")
}

fn keys_file() -> PathBuf {
    platform::config_dir().join("mcp-keys.json")
}

/// Jarwo's list, sealed entries opened. One written before sealing existed
/// and holding a secret is written again sealed.
fn read_list() -> Vec<Def> {
    let stored: Vec<Def> = std::fs::read(list_file()).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default();
    let reseal = stored.iter().any(|d| d.sealed.is_empty() && holds_secret(d));
    let list: Vec<Def> = stored.into_iter().filter_map(unseal).collect();
    if reseal {
        let _ = write_list(&list);
    }
    list
}

fn write_list(list: &[Def]) -> Result<(), String> {
    let stored = list.iter().map(seal).collect::<Result<Vec<_>, _>>()?;
    std::fs::create_dir_all(platform::config_dir()).map_err(|e| e.to_string())?;
    std::fs::write(list_file(), serde_json::to_vec_pretty(&stored).map_err(|e| e.to_string())?).map_err(|e| e.to_string())
}

/// A value written out, not a `${VAR}` naming one, that is (or is named like) a secret.
fn plain_secret(name: &str, value: &str) -> bool {
    !value.is_empty() && !value.contains("${") && (secret_name(name) || looks_secret(value) || value.split_whitespace().any(looks_secret))
}

pub(super) fn holds_secret(d: &Def) -> bool {
    d.env.iter().chain(d.headers.iter()).any(|(k, v)| plain_secret(k, v)) || shown(d).contains(HIDDEN)
}

pub(super) fn seal(d: &Def) -> Result<Def, String> {
    if !holds_secret(d) {
        return Ok(Def { sealed: String::new(), ..d.clone() });
    }
    let bytes = serde_json::to_vec(&Def { sealed: String::new(), ..d.clone() }).map_err(|e| e.to_string())?;
    let sealed = crate::domains::jev::protect(&bytes)?;
    Ok(Def { name: d.name.clone(), sealed: base64::engine::general_purpose::STANDARD.encode(sealed), ..Def::default() })
}

/// None when it cannot be opened (sealed by another Windows user): the
/// server is then read again from the CLI configs.
pub(super) fn unseal(d: Def) -> Option<Def> {
    if d.sealed.is_empty() {
        return Some(d);
    }
    let bytes = base64::engine::general_purpose::STANDARD.decode(&d.sealed).ok()?;
    let plain = crate::domains::jev::unprotect(&bytes).ok()?;
    serde_json::from_slice::<Def>(&plain).ok().filter(|o| o.name == d.name)
}

fn read_keys() -> BTreeMap<String, String> {
    std::fs::read(keys_file()).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default()
}

fn write_keys(keys: &BTreeMap<String, String>) -> Result<(), String> {
    std::fs::create_dir_all(platform::config_dir()).map_err(|e| e.to_string())?;
    std::fs::write(keys_file(), serde_json::to_vec(keys).map_err(|e| e.to_string())?).map_err(|e| e.to_string())
}

/// The environment variable a server's key is given in.
pub(super) fn key_var(name: &str) -> String {
    let n: String = name.chars().map(|c| if c.is_ascii_alphanumeric() { c.to_ascii_uppercase() } else { '_' }).collect();
    format!("JARWO_MCP_{n}_KEY")
}

/// The keys of the servers added in Jarwo, for a session Jarwo starts.
pub fn session_env() -> Vec<(String, String)> {
    let b64 = base64::engine::general_purpose::STANDARD;
    read_keys()
        .into_iter()
        .filter_map(|(name, sealed)| {
            let plain = crate::domains::jev::unprotect(&b64.decode(sealed).ok()?).ok()?;
            Some((key_var(&name), String::from_utf8(plain).ok()?))
        })
        .collect()
}

pub(super) fn valid_name(name: &str) -> bool {
    !name.is_empty() && name.len() <= 40 && name.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
}

fn found(agent: &str) -> bool {
    scan::cached(agent).is_some_and(|p| p.found)
}

fn home() -> Option<PathBuf> {
    platform::home()
}

fn codex_config() -> Option<PathBuf> {
    let dir = std::env::var_os("CODEX_HOME").map(PathBuf::from).or_else(|| Some(home()?.join(".codex")))?;
    Some(dir.join("config.toml"))
}

/// A JSON entry (Claude Code's or OpenCode's) as a Def.
pub(super) fn from_json(name: &str, v: &Value) -> Def {
    let strings = |v: &Value| -> BTreeMap<String, String> {
        v.as_object().map(|o| o.iter().filter_map(|(k, v)| Some((k.clone(), v.as_str()?.to_string()))).collect()).unwrap_or_default()
    };
    let list = |v: &Value| -> Vec<String> { v.as_array().map(|a| a.iter().filter_map(|x| x.as_str().map(str::to_string)).collect()).unwrap_or_default() };
    let mut def = Def { name: name.to_string(), url: v["url"].as_str().unwrap_or_default().to_string(), headers: strings(&v["headers"]), ..Def::default() };
    match &v["command"] {
        // OpenCode: the command and its arguments in one list.
        Value::Array(_) => {
            let mut all = list(&v["command"]);
            if !all.is_empty() {
                def.command = all.remove(0);
                def.args = all;
            }
            def.env = strings(&v["environment"]);
        }
        Value::String(c) => {
            def.command = c.clone();
            def.args = list(&v["args"]);
            def.env = strings(&v["env"]);
        }
        _ => {}
    }
    // OpenCode's {env:VAR} as ${VAR}, the form kept here.
    let common = |s: &mut String| *s = refs(s, "{env:", "}", "${", "}");
    def.args.iter_mut().for_each(common);
    def.env.values_mut().chain(def.headers.values_mut()).for_each(common);
    def
}

/// Each `open VAR close` in `s` written as `to_open VAR to_close`.
fn refs(s: &str, open: &str, close: &str, to_open: &str, to_close: &str) -> String {
    let mut out = String::new();
    let mut rest = s;
    while let Some(at) = rest.find(open) {
        let after = &rest[at + open.len()..];
        let Some(end) = after.find(close).filter(|&e| e > 0 && after[..e].chars().all(|c| c.is_ascii_alphanumeric() || c == '_')) else {
            out.push_str(&rest[..at + open.len()]);
            rest = after;
            continue;
        };
        out.push_str(&rest[..at]);
        out.push_str(&format!("{to_open}{}{to_close}", &after[..end]));
        rest = &after[end + close.len()..];
    }
    out.push_str(rest);
    out
}

/// `${VAR}` alone: the variable's name.
fn only_ref(s: &str) -> Option<&str> {
    s.strip_prefix("${")?.strip_suffix('}').filter(|v| !v.is_empty() && v.chars().all(|c| c.is_ascii_alphanumeric() || c == '_'))
}

/// `[mcp_servers.NAME]` tables of Codex's config.toml: name → Def (command,
/// args, url, env and headers; enough to write it again elsewhere). Headers
/// Codex takes from a variable are kept as `${VAR}`, like Claude Code writes them.
pub(super) fn codex_servers(text: &str) -> BTreeMap<String, Def> {
    let mut out: BTreeMap<String, Def> = BTreeMap::new();
    let mut current: Option<(String, String)> = None;
    for line in text.lines() {
        let l = line.trim();
        if l.starts_with('[') {
            current = None;
            let inner = l.trim_start_matches('[').trim_end_matches(']');
            if let Some(rest) = inner.strip_prefix("mcp_servers.") {
                let (name, sub) = split_key(rest);
                if !name.is_empty() {
                    out.entry(name.clone()).or_insert_with(|| Def { name: name.clone(), ..Def::default() });
                    current = Some((name, sub));
                }
            }
            continue;
        }
        let Some((name, sub)) = &current else { continue };
        let Some((k, v)) = l.split_once('=') else { continue };
        let (k, v) = (k.trim().trim_matches('"'), v.trim());
        let def = out.get_mut(name).unwrap();
        // A sub-table ([mcp_servers.x.env]) holds what an inline table would.
        let (field, pairs) = if sub.is_empty() {
            (k, inline_table(v))
        } else {
            (sub.as_str(), toml_string(v).map(|s| BTreeMap::from([(k.to_string(), s)])).unwrap_or_default())
        };
        match field {
            "command" => def.command = toml_string(v).unwrap_or_default(),
            "url" => def.url = toml_string(v).unwrap_or_default(),
            "args" => def.args = serde_json::from_str::<Vec<String>>(&v.replace('\'', "\"")).unwrap_or_default(),
            "env" => def.env.extend(pairs),
            "http_headers" => def.headers.extend(pairs),
            "env_http_headers" => def.headers.extend(pairs.into_iter().map(|(h, var)| (h, format!("${{{var}}}")))),
            "bearer_token_env_var" => {
                if let Some(var) = toml_string(v) {
                    def.headers.insert("Authorization".into(), format!("Bearer ${{{var}}}"));
                }
            }
            _ => {}
        }
    }
    out
}

/// `{ K = "v", "Other-Key" = 'w' }` on one line.
fn inline_table(v: &str) -> BTreeMap<String, String> {
    let Some(body) = v.trim().strip_prefix('{').and_then(|b| b.rsplit_once('}')).map(|(b, _)| b) else {
        return BTreeMap::new();
    };
    let (mut parts, mut cur, mut quote) = (Vec::new(), String::new(), None::<char>);
    for c in body.chars() {
        match (c, quote) {
            ('"' | '\'', None) => quote = Some(c),
            (c, Some(q)) if c == q => quote = None,
            (',', None) => {
                parts.push(std::mem::take(&mut cur));
                continue;
            }
            _ => {}
        }
        cur.push(c);
    }
    parts.push(cur);
    parts
        .iter()
        .filter_map(|p| {
            let (k, v) = p.split_once('=')?;
            let k = k.trim().trim_matches('"').trim_matches('\'');
            Some((k.to_string(), toml_string(v.trim())?)).filter(|(k, _)| !k.is_empty())
        })
        .collect()
}

/// "name" or "\"name\"" then an optional ".sub".
fn split_key(rest: &str) -> (String, String) {
    if let Some(q) = rest.strip_prefix('"') {
        let end = q.find('"').unwrap_or(q.len());
        let sub = q[end..].trim_start_matches('"').trim_start_matches('.');
        return (q[..end].to_string(), sub.to_string());
    }
    let (name, sub) = rest.split_once('.').unwrap_or((rest, ""));
    (name.to_string(), sub.to_string())
}

fn toml_string(v: &str) -> Option<String> {
    if let Some(s) = v.strip_prefix('\'') {
        return s.split('\'').next().map(str::to_string);
    }
    serde_json::from_str::<String>(v.split(" #").next().unwrap_or(v).trim()).ok()
}

/// JSONC as JSON: line comments dropped (outside strings).
pub(super) fn strip_comments(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    for line in text.lines() {
        let (mut in_str, mut esc, mut cut) = (false, false, line.len());
        let b = line.as_bytes();
        for i in 0..b.len() {
            let c = b[i];
            if in_str {
                match c {
                    _ if esc => esc = false,
                    b'\\' => esc = true,
                    b'"' => in_str = false,
                    _ => {}
                }
            } else if c == b'"' {
                in_str = true;
            } else if c == b'/' && b.get(i + 1) == Some(&b'/') {
                cut = i;
                break;
            }
        }
        out.push_str(&line[..cut]);
        out.push('\n');
    }
    out
}

/// The servers written in one CLI's config.
fn installed(agent: &str) -> BTreeMap<String, Def> {
    let Some(home) = home() else { return BTreeMap::new() };
    let json_map = |v: &Value| -> BTreeMap<String, Def> {
        v.as_object().map(|o| o.iter().map(|(k, v)| (k.clone(), from_json(k, v))).collect()).unwrap_or_default()
    };
    match agent {
        "claude" => std::fs::read(home.join(".claude.json")).ok().and_then(|b| serde_json::from_slice::<Value>(&b).ok()).map(|v| json_map(&v["mcpServers"])).unwrap_or_default(),
        "codex" => codex_config().and_then(|p| std::fs::read_to_string(p).ok()).map(|t| codex_servers(&t)).unwrap_or_default(),
        "opencode" => mcp_install::opencode_config()
            .and_then(|p| std::fs::read_to_string(p).ok())
            .and_then(|t| serde_json::from_str::<Value>(&strip_comments(&t)).ok())
            .map(|v| json_map(&v["mcp"]))
            .unwrap_or_default(),
        _ => BTreeMap::new(),
    }
}

fn agents() -> Vec<(&'static str, &'static str)> {
    AGENTS.into_iter().filter(|(id, _)| found(id)).collect()
}

pub fn status() -> Status {
    status_with(Vec::new())
}

fn status_with(errors: Vec<String>) -> Status {
    let agents = agents();
    let list = read_list();
    let keys = read_keys();
    let mut on: BTreeMap<String, BTreeSet<&'static str>> = BTreeMap::new();
    let mut defs: BTreeMap<String, Def> = list.iter().map(|d| (d.name.clone(), d.clone())).collect();
    for (id, _) in &agents {
        for (name, def) in installed(id) {
            if BUILTIN.contains(&name.as_str()) {
                continue;
            }
            on.entry(name.clone()).or_default().insert(id);
            defs.entry(name).or_insert(def);
        }
    }
    let builtin_on: Vec<&'static str> = agents.iter().map(|(id, _)| *id).filter(|id| mcp_install::installed_named(id, mcp_install::NAME)).collect();
    let mut servers = vec![Server { name: mcp_install::NAME.into(), builtin: true, target: "jarwo-terminal-hook.exe mcp-design".into(), on: builtin_on, has_key: false }];
    servers.extend(defs.into_values().map(|d| Server {
        target: shown(&d),
        on: on.get(&d.name).map(|s| s.iter().copied().collect()).unwrap_or_default(),
        has_key: keys.contains_key(&d.name),
        builtin: false,
        name: d.name,
    }));
    Status { agents: agents.iter().map(|(id, name)| AgentInfo { id, name, any: *id != "pi" }).collect(), servers, errors }
}

const HIDDEN: &str = "•••";

/// A name that holds a secret: api-key, token, secret, password, auth….
fn secret_name(name: &str) -> bool {
    let n = name.trim_start_matches('-').to_ascii_lowercase();
    ["key", "token", "secret", "password", "passwd", "auth", "bearer", "credential"].iter().any(|w| n.contains(w))
}

/// A word that looks like a key by itself (sk-…, ghp_…, or a long run of letters and digits).
fn looks_secret(word: &str) -> bool {
    let prefixed = ["sk-", "sk_", "ghp_", "gho_", "github_pat_", "xox", "AIza", "ctx7sk"].iter().any(|p| word.starts_with(p)) && word.len() >= 12;
    let long = word.len() >= 32
        && word.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
        && word.chars().any(|c| c.is_ascii_digit())
        && word.chars().any(|c| c.is_ascii_alphabetic());
    prefixed || long
}

/// The address or command as the page shows it, secrets in it hidden: the
/// value after `--api-key`, `TOKEN=…`, `?key=…` and anything that looks like a key.
pub(super) fn shown(d: &Def) -> String {
    if !d.url.is_empty() {
        let Some((base, query)) = d.url.split_once('?') else { return d.url.clone() };
        let query: Vec<String> = query
            .split('&')
            .map(|p| match p.split_once('=') {
                Some((k, v)) if secret_name(k) || looks_secret(v) => format!("{k}={HIDDEN}"),
                _ => p.to_string(),
            })
            .collect();
        return format!("{base}?{}", query.join("&"));
    }
    let mut out = vec![d.command.clone()];
    let mut hide_next = false;
    for arg in &d.args {
        let word = if hide_next {
            HIDDEN.to_string()
        } else if let Some((k, _)) = arg.split_once('=').filter(|(k, v)| secret_name(k) || looks_secret(v)) {
            format!("{k}={HIDDEN}")
        } else if looks_secret(arg) {
            HIDDEN.to_string()
        } else {
            arg.clone()
        };
        hide_next = !hide_next && arg.starts_with('-') && !arg.contains('=') && secret_name(arg);
        out.push(word);
    }
    out.join(" ")
}

/// The headers to send, the stored key's as `${VAR}`.
fn all_headers(d: &Def) -> BTreeMap<String, String> {
    let mut headers = d.headers.clone();
    if !d.key_header.is_empty() {
        headers.insert(d.key_header.clone(), format!("${{{}}}", key_var(&d.name)));
    }
    headers
}

/// Claude Code's `mcp add-json` value (it reads `${VAR}` itself).
pub(super) fn claude_json(d: &Def) -> Value {
    if d.url.is_empty() {
        return json!({ "type": "stdio", "command": d.command, "args": d.args, "env": d.env });
    }
    json!({ "type": "http", "url": d.url, "headers": all_headers(d) })
}

/// OpenCode's entry, `${VAR}` written as its `{env:VAR}`.
pub(super) fn opencode_json(d: &Def) -> Value {
    let oc = |s: &String| refs(s, "${", "}", "{env:", "}");
    let map = |m: &BTreeMap<String, String>| m.iter().map(|(k, v)| (k.clone(), oc(v))).collect::<BTreeMap<_, _>>();
    if d.url.is_empty() {
        let mut command = vec![d.command.clone()];
        command.extend(d.args.iter().map(oc));
        return json!({ "type": "local", "command": command, "environment": map(&d.env), "enabled": true });
    }
    json!({ "type": "remote", "url": d.url, "headers": map(&all_headers(d)), "enabled": true })
}

/// Codex's `mcp add` arguments.
pub(super) fn codex_args(d: &Def) -> Vec<String> {
    let mut a = vec!["mcp".to_string(), "add".into(), d.name.clone()];
    if !d.url.is_empty() {
        a.extend(["--url".to_string(), d.url.clone()]);
        return a;
    }
    for (k, v) in &d.env {
        a.extend(["--env".to_string(), format!("{k}={v}")]);
    }
    a.push("--".into());
    a.push(d.command.clone());
    a.extend(d.args.iter().cloned());
    a
}

/// Codex's header lines, put under the server's table (its `mcp add` has no
/// header option). A header that is only `${VAR}` goes in env_http_headers and
/// `Authorization: Bearer ${VAR}` in bearer_token_env_var: Codex reads no `${}`.
pub(super) fn codex_with_headers(text: &str, d: &Def) -> Option<String> {
    let headers = all_headers(d);
    if d.url.is_empty() || headers.is_empty() {
        return None;
    }
    let heads = [format!("[mcp_servers.{}]", d.name), format!("[mcp_servers.\"{}\"]", d.name)];
    let at = text.lines().position(|l| heads.contains(&l.trim().to_string()))?;
    let inline = |m: &BTreeMap<String, String>| m.iter().map(|(k, v)| format!("{} = {}", json!(k), json!(v))).collect::<Vec<_>>().join(", ");
    let (mut plain, mut from_env, mut bearer) = (BTreeMap::new(), BTreeMap::new(), None);
    for (h, v) in headers {
        if let Some(var) = only_ref(&v) {
            from_env.insert(h, var.to_string());
        } else if let Some(var) = v.strip_prefix("Bearer ").and_then(only_ref).filter(|_| h.eq_ignore_ascii_case("authorization")) {
            bearer = Some(var.to_string());
        } else {
            plain.insert(h, v);
        }
    }
    let mut add = Vec::new();
    if !plain.is_empty() {
        add.push(format!("http_headers = {{ {} }}", inline(&plain)));
    }
    if !from_env.is_empty() {
        add.push(format!("env_http_headers = {{ {} }}", inline(&from_env)));
    }
    if let Some(var) = bearer {
        add.push(format!("bearer_token_env_var = {}", json!(var)));
    }
    let mut lines: Vec<String> = text.lines().map(str::to_string).collect();
    for (i, l) in add.into_iter().enumerate() {
        lines.insert(at + 1 + i, l);
    }
    Some(lines.join("\n") + "\n")
}

/// OpenCode's config with the entry added under "mcp" (made when missing);
/// everything else as written.
pub(super) fn opencode_with(text: &str, name: &str, entry: &Value) -> Option<String> {
    let entry = format!("{}: {}", json!(name), serde_json::to_string(entry).ok()?);
    let bytes = text.as_bytes();
    let mut search = 0;
    while let Some(found) = text[search..].find("\"mcp\"") {
        let mut i = search + found + 5;
        while bytes.get(i).is_some_and(|c| c.is_ascii_whitespace()) {
            i += 1;
        }
        if bytes.get(i) == Some(&b':') {
            i += 1;
            while bytes.get(i).is_some_and(|c| c.is_ascii_whitespace()) {
                i += 1;
            }
            if bytes.get(i) != Some(&b'{') {
                return None;
            }
            let empty = text[i + 1..].trim_start().starts_with('}');
            let sep = if empty { "" } else { "," };
            return Some(format!("{}\n    {entry}{sep}{}", &text[..=i], &text[i + 1..]));
        }
        search += found + 5;
    }
    let open = text.find('{')?;
    let empty = text[open + 1..].trim_start().starts_with('}');
    let sep = if empty { "" } else { "," };
    Some(format!("{}\n  \"mcp\": {{\n    {entry}\n  }}{sep}{}", &text[..=open], &text[open + 1..]))
}

fn cli(agent: &str) -> Result<PathBuf, String> {
    scan::cached(agent).filter(|p| p.found).map(|p| p.path).ok_or_else(|| "CLI ini tidak ditemukan di PC".to_string())
}

fn run(agent: &str, args: &[String]) -> Result<(), String> {
    mcp_install::run_for(&cli(agent)?, args, Duration::from_secs(30)).map(drop)
}

fn write_to(agent: &str, d: &Def) -> Result<(), String> {
    match agent {
        "claude" => run(agent, &["mcp".into(), "add-json".into(), "--scope".into(), "user".into(), d.name.clone(), claude_json(d).to_string()]),
        "codex" => {
            run(agent, &codex_args(d))?;
            let Some(path) = codex_config() else { return Ok(()) };
            let text = std::fs::read_to_string(&path).map_err(|e| e.to_string())?;
            if let Some(next) = codex_with_headers(&text, d) {
                std::fs::write(path.with_extension("toml.jarwo-bak"), &text).map_err(|e| e.to_string())?;
                std::fs::write(&path, next).map_err(|e| e.to_string())?;
            }
            Ok(())
        }
        "opencode" => {
            let path = mcp_install::opencode_config().or_else(|| {
                let dir = std::env::var_os("XDG_CONFIG_HOME").map(PathBuf::from).or_else(|| Some(home()?.join(".config")))?.join("opencode");
                std::fs::create_dir_all(&dir).ok()?;
                let p = dir.join("opencode.json");
                std::fs::write(&p, "{\n  \"$schema\": \"https://opencode.ai/config.json\"\n}\n").ok()?;
                Some(p)
            }).ok_or("config OpenCode tidak bisa dibuat")?;
            let text = std::fs::read_to_string(&path).map_err(|e| e.to_string())?;
            let next = opencode_with(&text, &d.name, &opencode_json(d)).ok_or("config OpenCode tidak terbaca")?;
            mcp_install::write_backed_up(&path, &text, &next)
        }
        _ => Err("Pi hanya memakai MCP Jarwo".into()),
    }
}

fn remove_from(agent: &str, name: &str) -> Result<(), String> {
    match agent {
        "claude" => run(agent, &["mcp".into(), "remove".into(), "--scope".into(), "user".into(), name.into()]),
        "codex" => run(agent, &["mcp".into(), "remove".into(), name.into()]),
        "opencode" => mcp_install::remove_entry("opencode", name),
        _ => Ok(()),
    }
}

/// What a server is: Jarwo's list, else the first config it is found in (then kept in the list).
fn def_of(name: &str) -> Option<Def> {
    let mut list = read_list();
    if let Some(d) = list.iter().find(|d| d.name == name) {
        return Some(d.clone());
    }
    let d = agents().iter().find_map(|(id, _)| installed(id).remove(name))?;
    list.push(d.clone());
    let _ = write_list(&list);
    Some(d)
}

/// Switches a server on or off: for one agent, or (None) for every agent.
pub fn set(name: &str, agent: Option<&str>, on: bool) -> Result<Status, String> {
    let all = agents();
    let targets: Vec<&'static str> = match agent {
        Some(id) => vec![all.iter().find(|(a, _)| *a == id).map(|(a, _)| *a).ok_or("CLI ini tidak ditemukan di PC")?],
        None => all.iter().map(|(a, _)| *a).collect(),
    };
    let mut errors = Vec::new();
    if name == mcp_install::NAME {
        for a in targets {
            if mcp_install::installed_named(a, name) != on {
                if let Err(e) = mcp_install::set(a, on) {
                    errors.push(format!("{a}: {e}"));
                }
            }
        }
        return Ok(status_with(errors));
    }
    let def = def_of(name).ok_or("Server itu tidak dikenal.")?;
    for a in targets {
        if a == "pi" {
            if agent.is_some() {
                errors.push("Pi hanya memakai MCP Jarwo.".into());
            }
            continue;
        }
        let has = installed(a).contains_key(name);
        let step = match (on, has) {
            (true, false) => write_to(a, &def),
            (false, true) => remove_from(a, name),
            _ => Ok(()),
        };
        if let Err(e) = step {
            errors.push(format!("{a}: {e}"));
        }
    }
    Ok(status_with(errors))
}

/// "Header: value", or a bare key sent as a bearer token.
pub(super) fn split_secret(key: &str) -> (String, String) {
    let key = key.trim();
    match key.split_once(':') {
        Some((h, v)) if !h.trim().is_empty() && !h.contains(' ') && !v.trim().is_empty() => (h.trim().to_string(), v.trim().to_string()),
        _ => ("Authorization".to_string(), format!("Bearer {key}")),
    }
}

/// Words of a command line; "double quotes" keep spaces.
pub(super) fn words(line: &str) -> Vec<String> {
    let (mut out, mut cur, mut quoted, mut any) = (Vec::new(), String::new(), false, false);
    for c in line.chars() {
        match c {
            '"' => {
                quoted = !quoted;
                any = true;
            }
            c if c.is_whitespace() && !quoted => {
                if any {
                    out.push(std::mem::take(&mut cur));
                    any = false;
                }
            }
            c => {
                cur.push(c);
                any = true;
            }
        }
    }
    if any {
        out.push(cur);
    }
    out
}

/// Adds a server from an address or a command (and a key), switched on for every agent that takes it.
pub fn add(name: &str, target: &str, key: &str) -> Result<Status, String> {
    let name = name.trim();
    if !valid_name(name) {
        return Err("Nama hanya huruf, angka, - dan _ (paling panjang 40).".into());
    }
    if BUILTIN.contains(&name) || status().servers.iter().any(|s| s.name == name) {
        return Err("Sudah ada server dengan nama itu.".into());
    }
    let target = target.trim();
    let mut def = Def { name: name.into(), ..Def::default() };
    if target.starts_with("https://") || target.starts_with("http://") {
        def.url = target.into();
    } else {
        let mut w = words(target);
        if w.is_empty() {
            return Err("Isi alamat atau perintah.".into());
        }
        def.command = w.remove(0);
        def.args = w;
    }
    if !key.trim().is_empty() {
        if def.url.is_empty() {
            return Err("Kunci API hanya untuk server lewat alamat.".into());
        }
        let (header, value) = split_secret(key);
        let sealed = crate::domains::jev::protect(value.as_bytes())?;
        let mut keys = read_keys();
        keys.insert(name.into(), base64::engine::general_purpose::STANDARD.encode(sealed));
        write_keys(&keys)?;
        def.key_header = header;
    }
    let mut list = read_list();
    list.retain(|d| d.name != name);
    list.push(def);
    write_list(&list)?;
    set(name, None, true)
}

/// Takes a server out of every agent and out of Jarwo's list, with its key.
pub fn remove(name: &str) -> Result<Status, String> {
    if BUILTIN.contains(&name) {
        return Err("MCP bawaan Jarwo tidak bisa dihapus; matikan saja.".into());
    }
    let mut errors = Vec::new();
    for (a, _) in agents() {
        if installed(a).contains_key(name) {
            if let Err(e) = remove_from(a, name) {
                errors.push(format!("{a}: {e}"));
            }
        }
    }
    let mut list = read_list();
    list.retain(|d| d.name != name);
    write_list(&list)?;
    let mut keys = read_keys();
    if keys.remove(name).is_some() {
        write_keys(&keys)?;
    }
    Ok(status_with(errors))
}

#[cfg(test)]
#[path = "mcp_servers_tests.rs"]
mod tests;
