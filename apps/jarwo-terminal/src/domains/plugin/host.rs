//! The calls a plugin may make to Jarwo (Orca's host API, by Orca's names).
//! Each is checked against who calls (worker or panel) and the permissions
//! the owner gave. What Jarwo has no counterpart of answers `unknown_method`.

use std::collections::HashMap;
use std::path::Path;
use std::sync::{LazyLock, Mutex};
use std::time::Duration;

use serde::Serialize;
use serde_json::{json, Value};

use super::active::{self, Active};
use super::data::{self, Kind};
use super::model::Fail;
use super::{context, events, hooks, worker};
use crate::domains::agent::scan::{self, Profile};
use crate::domains::session::adapters::Resume;
use crate::domains::session::launch::{self, Start};
use crate::domains::session::{sessions, transcript};
use crate::domains::workspace::worktrees;

/// The version of Orca's host API answered here.
pub const API: Api = Api { major: 1, minor: 10 };

#[derive(Serialize)]
pub struct Api {
    major: u32,
    minor: u32,
}

#[derive(Clone, Copy, PartialEq)]
pub enum Surface {
    Worker,
    /// A panel or a custom editor.
    Frame,
}

/// Name, permission ("" for none), for workers, for panels.
const METHODS: [(&str, &str, bool, bool); 36] = [
    ("workspace.readContext", "workspace:read", true, true),
    ("workspace.list", "workspace:read", true, false),
    ("project.list", "workspace:read", true, false),
    ("terminal.list", "workspace:read", true, false),
    ("workspace.open", "workspace:write", true, false),
    ("editor.open", "workspace:write", true, false),
    ("commands.run", "workspace:write", true, false),
    ("terminal.focus", "workspace:write", true, false),
    ("workspace.create", "workspace:create", true, false),
    ("terminal.sendText", "terminal:send", true, false),
    ("terminal.create", "terminal:send", true, false),
    ("terminal.close", "terminal:send", true, false),
    ("terminal.read", "terminal:read", true, false),
    ("agents.list", "agent:read", true, true),
    ("agent.launch", "agent:launch", true, false),
    ("agent.resume", "agent:launch", true, false),
    ("agent.listSessions", "history:read", true, false),
    ("notifications.show", "notifications:show", true, true),
    ("storage.get", "storage:own", true, true),
    ("storage.set", "storage:own", true, true),
    ("storage.delete", "storage:own", true, true),
    ("storage.keys", "storage:own", true, true),
    ("secrets.get", "secrets:own", true, true),
    ("secrets.set", "secrets:own", true, true),
    ("secrets.delete", "secrets:own", true, true),
    ("secrets.protection", "secrets:own", true, true),
    ("settings.get", "settings:own", true, true),
    ("settings.set", "settings:own", true, true),
    ("statusBar.update", "", true, false),
    ("editor.readTypography", "", true, true),
    ("events.subscribe", "", false, true),
    ("plugin.request", "", false, true),
    // Answered by the window itself, which asks the owner first.
    ("shell.openExternal", "", false, true),
    ("files.saveAs", "", false, true),
    // Jarwo's own, behind the `orca` module: what a panel's atoms keep.
    ("atoms.get", "", false, true),
    ("atoms.set", "", false, true),
];

/// The terminals each plugin opened.
static OPENED: LazyLock<Mutex<HashMap<String, Vec<String>>>> = LazyLock::new(Mutex::default);
/// What each plugin's status bar items show now, until Jarwo closes.
static STATUS: LazyLock<Mutex<HashMap<String, Value>>> = LazyLock::new(Mutex::default);

type Answer = Result<Value, Fail>;

pub fn methods(surface: Surface) -> Vec<&'static str> {
    METHODS.iter().filter(|m| if surface == Surface::Worker { m.2 } else { m.3 }).map(|m| m.0).collect()
}

/// "<plugin>/<item>" → what it shows instead of the manifest's.
pub fn status() -> Value {
    json!(*STATUS.lock().unwrap())
}

fn word<'a>(p: &'a Value, key: &str) -> Result<&'a str, Fail> {
    p[key].as_str().filter(|s| !s.is_empty()).ok_or_else(|| Fail::new("invalid_params", format!("{key}: harus diisi")))
}

/// The window does it (opens a workspace, a file, shows a message).
fn window(p: &Active, method: &str, params: &Value) {
    events::emit("plugin-do", json!({ "plugin": p.id, "name": p.manifest.name, "method": method, "params": params }));
}

pub fn call(id: &str, surface: Surface, method: &str, p: &Value) -> Answer {
    let plugin = active::one(id)?;
    let (_, capability, for_worker, for_frame) = METHODS.iter().find(|m| m.0 == method).ok_or_else(|| Fail::new("unknown_method", format!("{method} tidak ada di Jarwo")))?;
    if !(if surface == Surface::Worker { *for_worker } else { *for_frame }) {
        return Err(Fail::new("not_permitted", format!("{method} tidak bisa dipanggil dari sini")));
    }
    if !capability.is_empty() {
        plugin.needs(capability)?;
    }
    match method.split('.').next().unwrap_or_default() {
        "storage" | "secrets" | "settings" | "atoms" => own(&plugin, method, p),
        "terminal" => terminal(&plugin, method, p),
        "agent" | "agents" => agent(&plugin, method, p),
        _ => other(&plugin, method, p),
    }
}

/// What a plugin keeps of its own.
fn own(plugin: &Active, method: &str, p: &Value) -> Answer {
    let id = plugin.id.as_str();
    let done = |r: Result<(), String>| r.map(|_| json!({ "ok": true })).map_err(Fail::from);
    match method {
        "storage.get" => Ok(json!({ "value": data::get(id, Kind::Storage, word(p, "key")?) })),
        "storage.set" => done(data::put(id, Kind::Storage, word(p, "key")?, Some(p["value"].clone()))),
        "storage.delete" => done(data::put(id, Kind::Storage, word(p, "key")?, None)),
        "storage.keys" => Ok(json!({ "keys": data::all(id, Kind::Storage).keys().collect::<Vec<_>>() })),
        "secrets.get" => Ok(json!({ "value": data::secret(id, word(p, "key")?)? })),
        "secrets.set" => done(data::set_secret(id, word(p, "key")?, p["value"].as_str().unwrap_or_default())),
        "secrets.delete" => done(data::put(id, Kind::Secrets, word(p, "key")?, None)),
        "secrets.protection" => Ok(json!({ "status": if cfg!(windows) { "os-keyring" } else { "unavailable" } })),
        "settings.get" => Ok(json!({ "settings": data::settings(plugin) })),
        "settings.set" => data::set_setting(plugin, word(p, "key")?, p["value"].clone()).map(|_| json!({ "ok": true })).map_err(|m| Fail::new("invalid_params", m)),
        "atoms.get" => {
            // "plugin|…" for every run, "<folder>|…" for one workspace.
            let scope = format!("{}|", word(p, "scope")?);
            let values: HashMap<String, Value> = data::all(id, Kind::Atoms).into_iter().filter_map(|(k, v)| Some((k.strip_prefix(&scope)?.to_string(), v))).collect();
            Ok(json!({ "values": values }))
        }
        _ => done(data::put(id, Kind::Atoms, &format!("{}|{}", word(p, "scope")?, word(p, "key")?), Some(p["value"].clone()))),
    }
}

fn begin(plugin: &Active, agent: String, cwd: String, title: Option<String>, prompt: Option<String>, resume: Option<Resume>) -> Result<String, Fail> {
    let start = Start { agent, cwd, title, cols: 120, rows: 30, resume, prompt, chain: Vec::new(), id: None };
    let id = launch::start(start)?.id;
    OPENED.lock().unwrap().entry(plugin.id.clone()).or_default().push(id.clone());
    Ok(id)
}

fn failed(message: &str) -> Fail {
    Fail::new("action_failed", message)
}

fn terminal(plugin: &Active, method: &str, p: &Value) -> Answer {
    match method {
        "terminal.list" => Ok(json!({ "terminals": context::terminals(&context::known(word(p, "workspaceId")?)?), "truncated": false })),
        "terminal.create" => {
            let cwd = context::known(word(p, "workspaceId")?)?;
            let shell = scan::all_cached().into_iter().find(|s| s.shell && s.found).ok_or_else(|| failed("tidak ada terminal biasa di PC ini"))?;
            let id = begin(plugin, shell.id, cwd, p["title"].as_str().map(str::to_string), None, None)?;
            if let Some(command) = p["command"].as_str().filter(|c| !c.trim().is_empty()) {
                let (id, command) = (id.clone(), command.to_string());
                std::thread::spawn(move || {
                    // The shell draws its prompt first.
                    std::thread::sleep(Duration::from_millis(1200));
                    if let Some(live) = sessions::live(&id) {
                        let _ = live.pty.submit_plain(&command);
                    }
                });
            }
            Ok(json!({ "terminalId": id }))
        }
        "terminal.focus" => {
            window(plugin, method, p);
            Ok(json!({ "focused": sessions::get(word(p, "terminalId")?).is_some() }))
        }
        "terminal.close" => {
            let id = word(p, "terminalId")?;
            let mine = OPENED.lock().unwrap().get(&plugin.id).is_some_and(|l| l.iter().any(|t| t == id));
            let here = sessions::get(id).zip(events::focused()).is_some_and(|(s, f)| context::workspace_id(&s.cwd) == f);
            if !mine && !here {
                return Err(failed("terminal ini bukan dibuka plugin ini, dan bukan di workspace yang sedang dibuka"));
            }
            sessions::stop_by_owner(id);
            Ok(json!({ "closed": true }))
        }
        "terminal.read" => {
            let (_, screen) = sessions::snapshot(word(p, "terminalId")?).ok_or_else(|| failed("terminal tidak berjalan"))?;
            let max = p["maxLines"].as_u64().unwrap_or(200).clamp(1, 2000) as usize;
            let text = transcript::strip_ansi(&screen);
            let lines: Vec<&str> = text.lines().collect();
            Ok(json!({ "lines": lines[lines.len().saturating_sub(max)..], "truncated": lines.len() > max }))
        }
        _ => send_text(p),
    }
}

/// `terminal.sendText`, past the plugins that watch it.
fn send_text(p: &Value) -> Answer {
    let id = word(p, "terminalId")?;
    let live = sessions::live(id).ok_or_else(|| failed("terminal tidak berjalan"))?;
    let (mut text, mut enter) = (word(p, "text")?.to_string(), p["enter"] == true);
    if enter && sessions::get(id).is_some_and(|s| !context::is_shell(&s)) {
        // Submitted to an agent: the prompt's own hook decides.
        launch::send_prompt(id, &text, "driving")?;
        return Ok(json!({ "accepted": true }));
    }
    if hooks::wanted("terminal.send") {
        let event = hooks::run("terminal.send", json!({ "terminalId": id, "text": text, "enter": enter, "inputKind": "driving" }))?;
        text = event["text"].as_str().unwrap_or(&text).to_string();
        enter = event["enter"] == true;
    }
    if enter {
        live.pty.submit_plain(&text)?;
    } else {
        live.pty.write(text.as_bytes())?;
    }
    Ok(json!({ "accepted": true }))
}

/// "claude" → the profile found on this PC (an nvm one carries its version).
fn profile(agent: &str) -> Result<Profile, Fail> {
    let cached = scan::all_cached();
    let all = if cached.is_empty() { scan::scan() } else { cached };
    let found = all.into_iter().filter(|p| p.found && !p.shell).find(|p| p.id == agent || p.id.split('@').next() == Some(agent));
    found.ok_or_else(|| Fail::new("action_failed", format!("agen {agent} tidak ada di PC ini")))
}

fn agent(plugin: &Active, method: &str, p: &Value) -> Answer {
    match method {
        "agents.list" => {
            let workspace = match p["workspaceId"].as_str() {
                Some(id) => Some(context::known(id)?),
                None => events::focused(),
            };
            Ok(workspace.map(|w| context::agents(&w)).unwrap_or_else(|| json!({ "agents": [] })))
        }
        "agent.launch" => {
            let cwd = context::known(word(p, "workspaceId")?)?;
            let prompt = p["prompt"].as_str().filter(|t| !t.trim().is_empty()).map(str::to_string);
            Ok(json!({ "terminalId": begin(plugin, profile(word(p, "agent")?)?.id, cwd, None, prompt, None)? }))
        }
        "agent.resume" => {
            let (cwd, session) = (context::known(word(p, "workspaceId")?)?, word(p, "sessionId")?);
            if let Some(s) = sessions::list().into_iter().find(|s| s.alive && s.cli_session.as_deref() == Some(session)) {
                return Ok(json!({ "terminalId": s.id, "started": false }));
            }
            // It goes on a command line.
            if !session.chars().all(|c| c.is_ascii_alphanumeric() || "-_".contains(c)) || session.starts_with('-') {
                return Err(Fail::new("invalid_params", "sessionId tidak sah"));
            }
            let id = begin(plugin, profile(word(p, "agent")?)?.id, cwd, None, None, Some(Resume::Id(session.into())))?;
            Ok(json!({ "terminalId": id, "started": true }))
        }
        _ => Ok(past_sessions(p["workspaceId"].as_str(), p["limit"].as_u64().unwrap_or(50).clamp(1, 200) as usize)),
    }
}

fn past_sessions(workspace: Option<&str>, limit: usize) -> Value {
    let row = |s: sessions::SessionInfo| {
        let (cli, home) = (s.cli_session?, context::workspace_id(&s.cwd));
        let agent = s.agent.split('@').next().unwrap_or_default();
        workspace.is_none_or(|w| w == home).then(|| {
            json!({
                "sessionId": cli, "agent": agent, "title": s.title, "workspaceId": home, "hostId": "local", "branch": s.branch,
                "createdAt": s.started_ms, "updatedAt": s.last_ms, "messageCount": s.turns, "totalTokens": 0, "running": s.alive,
            })
        })
    };
    let mut rows: Vec<Value> = sessions::list().into_iter().filter_map(row).collect();
    let truncated = rows.len() > limit;
    rows.truncate(limit);
    json!({ "sessions": rows, "truncated": truncated })
}

fn other(plugin: &Active, method: &str, p: &Value) -> Answer {
    match method {
        "workspace.readContext" => Ok(context::read()),
        "workspace.list" => Ok(context::workspaces(p["includeStatus"] == true)),
        "project.list" => Ok(context::projects_list()),
        "workspace.open" => {
            context::known(word(p, "workspaceId")?)?;
            window(plugin, method, p);
            Ok(json!({ "opened": true }))
        }
        "editor.open" => {
            let root = context::known(word(p, "workspaceId")?)?;
            let path = word(p, "path")?.replace('\\', "/");
            let inside = path.strip_prefix(&format!("{}/", root.replace('\\', "/"))).unwrap_or(&path).to_string();
            if inside.split('/').any(|s| s == "..") || !Path::new(&root).join(&inside).is_file() {
                return Err(failed("file itu tidak ada di workspace"));
            }
            window(plugin, method, &json!({ "workspaceId": root, "path": inside }));
            Ok(json!({ "opened": true }))
        }
        "commands.run" => {
            word(p, "action")?;
            window(plugin, method, p);
            Ok(json!({ "ran": true }))
        }
        "workspace.create" => create(plugin, p),
        "notifications.show" => {
            word(p, "title")?;
            window(plugin, method, p);
            Ok(json!({ "delivered": true }))
        }
        "statusBar.update" => status_update(plugin, p),
        "editor.readTypography" => Ok(json!({
            "fontFamily": "JetBrains Mono", "cssFontFamily": "\"JetBrains Mono\", Consolas, monospace", "fontSize": 13, "fontWeight": "normal",
            "lineHeight": 20, "fontLigatures": false, "wordWrap": "off", "minimap": false,
        })),
        "events.subscribe" => {
            let event = word(p, "event")?;
            events::may_hear(plugin, event)?;
            // A new listener first hears where the window is.
            let now = if event == "workspace.changed" { json!({ "context": context::read() }) } else { Value::Null };
            Ok(json!({ "ok": true, "now": now }))
        }
        "plugin.request" => {
            let wait = p["timeoutMs"].as_u64().unwrap_or(30_000).clamp(1, 120_000);
            let output = worker::ask(plugin, "panel", word(p, "name")?, p["input"].clone(), p["panel"].clone(), Duration::from_millis(wait))?;
            Ok(json!({ "output": output }))
        }
        _ => Err(Fail::new("unavailable", format!("{method} dijawab jendela Jarwo"))),
    }
}

fn status_update(plugin: &Active, p: &Value) -> Answer {
    let id = word(p, "id")?;
    if !plugin.manifest.list("statusBarItems").iter().any(|s| s["id"] == id) {
        return Err(Fail::new("invalid_params", "id ini tidak ada di statusBarItems"));
    }
    let item = format!("{}/{id}", plugin.id);
    let mut all = STATUS.lock().unwrap();
    let now = all.entry(item.clone()).or_insert_with(|| json!({}));
    for (k, v) in p.as_object().into_iter().flatten() {
        now[k] = v.clone();
    }
    events::emit("plugin-status", json!({ "item": item, "now": now }));
    Ok(json!({ "ok": true }))
}

fn create(plugin: &Active, p: &Value) -> Answer {
    let agent = p["agent"].as_str();
    if agent.is_some() {
        plugin.needs("agent:launch")?;
    }
    let project = context::known(word(p, "projectId")?)?;
    let name = p["name"].as_str().filter(|n| !n.trim().is_empty()).map(worktrees::slug).unwrap_or_else(|| format!("plugin-{:06x}", rand::random::<u32>() & 0xff_ffff));
    let made = worktrees::create(Path::new(&project), &name, p["baseBranch"].as_str().unwrap_or_default())?;
    let mut out = json!({ "workspaceId": made.path });
    if let Some(agent) = agent {
        let prompt = p["prompt"].as_str().map(str::to_string);
        let id = profile(agent).and_then(|a| begin(plugin, a.id, made.path.clone(), None, prompt, None));
        out["terminalId"] = json!(id.map_err(|e| Fail::new("action_failed", format!("{} (workspace {} sudah dibuat)", e.message, made.path)))?);
    }
    if p["open"] == true {
        window(plugin, "workspace.open", &json!({ "workspaceId": made.path }));
    }
    Ok(out)
}
