//! What happens in Jarwo, told to the plugins that listen: workers get a
//! message, open panels hear it through the window. Costs one atomic load
//! while no plugin listens.

use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{channel, Sender};
use std::sync::{LazyLock, Mutex, OnceLock};

use serde_json::{json, Value};
use tauri::{AppHandle, Emitter};

use super::active::{self, Active};
use super::data::Kind;
use super::{context, frames, hooks, worker};
use crate::domains::session::sessions::SessionInfo;
use crate::helpers::time::now_ms;
use crate::infra::events::WINDOW;

static APP: OnceLock<AppHandle> = OnceLock::new();
static LISTENING: AtomicBool = AtomicBool::new(false);
/// Each plugin with a worker, and the events it may hear.
static WORKERS: Mutex<Vec<(String, Vec<String>)>> = Mutex::new(Vec::new());
static FOCUS: Mutex<Option<String>> = Mutex::new(None);
/// Session changes wait here, so a session never waits for a plugin.
static QUEUE: LazyLock<Mutex<Sender<SessionInfo>>> = LazyLock::new(|| {
    let (tx, rx) = channel::<SessionInfo>();
    std::thread::spawn(move || {
        let mut seen: HashMap<String, String> = HashMap::new();
        while let Ok(info) = rx.recv() {
            let is_new = !seen.contains_key(&info.id);
            let state = if info.alive { info.state.clone() } else { "gone".into() };
            let before = seen.insert(info.id.clone(), state.clone());
            if before.as_deref() == Some(state.as_str()) {
                continue;
            }
            session_moved(&info);
            if is_new || !info.alive {
                workspace_changed();
            }
        }
    });
    Mutex::new(tx)
});

fn capability(event: &str) -> Option<&'static str> {
    match event.split('.').next().unwrap_or_default() {
        "workspace" => Some("workspace:read"),
        "agent" => Some("agent:read"),
        _ => None,
    }
}

/// A panel or worker may hear this event.
pub fn may_hear(p: &Active, event: &str) -> Result<(), super::model::Fail> {
    if !["workspace.created", "workspace.removed", "workspace.changed", "agent.status.changed", "editor.typography.changed"].contains(&event) {
        return Err(super::model::Fail::new("invalid_params", format!("{event}: tidak dikenal")));
    }
    capability(event).map_or(Ok(()), |c| p.needs(c))
}

/// At app start: the plugins in use come up.
pub fn start(app: AppHandle) {
    let _ = APP.set(app);
    frames::start();
    std::thread::spawn(refresh);
}

/// The plugins changed (installed, on, off, allowed): workers and listeners follow.
pub fn refresh() {
    let all = active::all();
    worker::keep_only(&all);
    hooks::set(&all);
    let hears = |p: &Active| p.manifest.main.is_some() || p.can("agent:read") || p.can("workspace:read");
    LISTENING.store(all.iter().any(hears), Ordering::Relaxed);
    let events = |p: &Active| p.manifest.list("events").iter().filter_map(|e| e["on"].as_str().or(e.as_str())).filter(|e| may_hear(p, e).is_ok()).map(str::to_string).collect();
    *WORKERS.lock().unwrap() = all.iter().filter(|p| p.manifest.main.is_some()).map(|p| (p.id.clone(), events(p))).collect();
    for p in all.iter().filter(|p| p.manifest.main.is_some()) {
        let m = &p.manifest;
        if ["statusBarItems", "events", "hooks"].iter().any(|k| !m.list(k).is_empty()) {
            if let Err(e) = worker::ensure(p) {
                super::log::add(&p.id, "error", &e.message);
            }
        }
    }
}

/// To the window.
pub fn emit(event: &str, payload: Value) {
    if let Some(app) = APP.get() {
        let _ = app.emit_to(WINDOW, event, payload);
    }
}

fn deliver(event: &str, payload: Value) {
    let hearing: Vec<String> = WORKERS.lock().unwrap().iter().filter(|(_, events)| events.iter().any(|e| e == event)).map(|(id, _)| id.clone()).collect();
    for id in hearing {
        worker::tell(&id, &json!({ "t": "event", "name": event, "payload": payload }));
    }
    emit("plugin-event", json!({ "event": event, "payload": payload }));
}

/// A session started, worked, asked or ended.
pub fn session_changed(info: &SessionInfo) {
    if LISTENING.load(Ordering::Relaxed) {
        let _ = QUEUE.lock().unwrap().send(info.clone());
    }
}

fn session_moved(info: &SessionInfo) {
    if context::is_shell(info) {
        return;
    }
    let workspace = context::workspace_id(&info.cwd);
    let payload = json!({
        "workspaceId": workspace,
        "workspaceListId": workspace,
        "paneKey": info.id,
        "terminalId": info.id,
        "title": info.title,
        "state": context::agent_state(info),
        "receivedAt": now_ms(),
        "sessionId": info.cli_session.clone().unwrap_or_default(),
    });
    deliver("agent.status.changed", payload);
}

/// The workspace the window shows now.
pub fn focus(path: Option<String>) {
    let changed = std::mem::replace(&mut *FOCUS.lock().unwrap(), path.clone()) != path;
    if changed {
        workspace_changed();
    }
}

pub fn focused() -> Option<String> {
    FOCUS.lock().unwrap().clone()
}

pub fn workspace_changed() {
    if LISTENING.load(Ordering::Relaxed) {
        deliver("workspace.changed", json!({ "context": context::read() }));
    }
}

pub fn workspace_created(path: &str, branch: &str) {
    if LISTENING.load(Ordering::Relaxed) {
        deliver("workspace.created", json!({ "workspaceId": path, "workspaceListId": path, "kind": "worktree", "path": path, "branch": branch }));
    }
}

pub fn workspace_removed(path: &str) {
    if LISTENING.load(Ordering::Relaxed) {
        deliver("workspace.removed", json!({ "workspaceId": path, "workspaceListId": path, "kind": "worktree", "path": path }));
    }
}

/// A worker listens from now on: it hears where the window is.
pub fn worker_ready(id: &str) {
    let hears = WORKERS.lock().unwrap().iter().any(|(w, events)| w == id && events.iter().any(|e| e == "workspace.changed"));
    if hears {
        worker::tell(id, &json!({ "t": "event", "name": "workspace.changed", "payload": { "context": context::read() } }));
    }
}

/// A worker's message to its own panels.
pub fn post(id: &str, event: &str, payload: &Value, panel: Option<&str>) {
    emit("plugin-post", json!({ "plugin": id, "event": event, "payload": payload, "panel": panel }));
}

/// A plugin's storage, settings or secrets changed.
pub fn data_changed(id: &str, kind: Kind, key: &str) {
    worker::tell(id, &json!({ "t": "change", "what": kind.name(), "key": key }));
    emit("plugin-data", json!({ "plugin": id, "what": kind.name(), "key": key }));
}

/// A file of the window's own build (the plugin frame's scripts).
pub fn asset(path: &str) -> Option<Vec<u8>> {
    APP.get()?.asset_resolver().get(path.into()).map(|a| a.bytes)
}
