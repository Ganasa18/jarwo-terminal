//! The sessions Buddy runs: their state for the sidebar, the live pseudo
//! console and the last output (a ring) for whoever attaches — the window
//! when it opens, later the phone. Sessions belong to Buddy, not to the
//! window: closing the window leaves them running.
//!
//! State comes from the agent's hooks when it has them (jarwo-terminal-hook passes
//! JARWO_TERMINAL_SESSION through), else from output activity. The list is
//! saved so it survives a restart; a session from before is "terputus" and
//! can be resumed (routes/ipc).

use std::collections::VecDeque;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tauri::{AppHandle, Emitter};

use super::open_turn::Rest;
use super::pty::Pty;
use crate::helpers::time::now_ms;
use crate::infra::events;

/// Output kept per session for re-attaching (and for a handoff from the screen).
const RING_BYTES: usize = 2 * 1024 * 1024;
/// How many finished sessions the sidebar keeps.
const KEEP: usize = 60;
/// No hooks: output within this window means "bekerja".
const BUSY_MS: u64 = 2500;
/// How long a terminal may show nothing before an open turn no longer counts as work.
pub const STALLED_MS: u64 = 120_000;

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct SessionInfo {
    pub id: String,
    pub title: String,
    /// Profile id from domains/agent/scan.rs ("claude", "opencode@20.18.1", "pwsh", …).
    pub agent: String,
    pub workspace: String,
    pub cwd: String,
    #[serde(default)]
    pub managed: bool,
    pub branch: String,
    /// busy | ask | idle | done
    pub state: String,
    pub detail: String,
    pub started_ms: u64,
    pub last_ms: u64,
    /// Agents this work went through, oldest first.
    pub chain: Vec<String>,
    pub turns: u32,
    pub alive: bool,
    /// The CLI's own session id (hooks), for a precise resume.
    #[serde(default)]
    pub cli_session: Option<String>,
    /// The CLI's transcript file when its hooks said where it is.
    #[serde(default)]
    pub transcript: Option<String>,
    #[serde(default)]
    pub hooks_seen: bool,
    /// The title was set by the owner or a handoff, not taken from a prompt.
    #[serde(default)]
    pub named: bool,
    /// The model an orchestrator session runs on, from its model config
    /// ("claude-opus-5-5"), and that config's level ("High"); empty when the CLI picks.
    #[serde(default)]
    pub model: String,
    #[serde(default)]
    pub level: String,
    /// The effort that model runs with ("high").
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub effort: String,
}

pub struct Live {
    pub pty: Pty,
    ring: Mutex<Ring>,
    /// When Jarwo or the owner's phone last sent it a prompt (epoch ms).
    asked: AtomicU64,
}

#[derive(Default)]
struct Ring {
    bytes: VecDeque<u8>,
    /// Total bytes ever written: the phone asks "from seq N".
    seq: u64,
    last_output_ms: u64,
}

/// Process-local hook counters. A resumed session can have the same session ID.
#[derive(Default)]
struct ToolEvents {
    sample: ToolSample,
    previous_read: Option<u64>,
}

#[derive(Clone, Copy, Default, Debug, Serialize, Deserialize)]
pub(crate) struct ToolSample {
    pub generation: u64,
    pub events: u64,
    pub reads: u64,
    pub consecutive_same_file: u64,
}

impl ToolEvents {
    fn record(&mut self, name: &str, input: &Value) {
        use std::hash::{BuildHasher, RandomState};
        static KEYS: std::sync::OnceLock<RandomState> = std::sync::OnceLock::new();
        if self.sample.events == 0 { self.sample.generation = rand::random(); }
        self.sample.events = self.sample.events.saturating_add(1);
        let path = match name {
            "Read" | "read_file" => input["file_path"].as_str().or_else(|| input["path"].as_str()),
            _ => None,
        };
        let key = path.filter(|s| !s.is_empty()).map(|p| KEYS.get_or_init(RandomState::new).hash_one(p));
        if key.is_some() {
            self.sample.reads = self.sample.reads.saturating_add(1);
            if key == self.previous_read {
                self.sample.consecutive_same_file = self.sample.consecutive_same_file.saturating_add(1);
            }
        }
        self.previous_read = key;
    }
}

pub(crate) fn observed_tools(id: &str) -> Option<ToolSample> {
    SESSIONS.lock().unwrap().iter().find(|e| e.info.id == id)
        .map(|e| e.tool_events.sample).filter(|s| s.events > 0)
}

#[test]
fn hook_counters_only_track_adjacent_reads_and_never_store_paths() {
    let mut hooks = ToolEvents::default();
    for name in ["Read", "Read", "Write", "read_file"] {
        hooks.record(name, &serde_json::json!({"file_path":"private/path"}));
    }
    assert_eq!((hooks.sample.events, hooks.sample.reads, hooks.sample.consecutive_same_file), (4,3,1));
    assert!(!serde_json::to_string(&hooks.sample).unwrap().contains("private"));
}

struct Entry {
    tool_events: ToolEvents,
    info: SessionInfo,
    live: Option<Arc<Live>>,
}

static SESSIONS: Mutex<Vec<Entry>> = Mutex::new(Vec::new());
static APP: Mutex<Option<AppHandle>> = Mutex::new(None);

fn store_path() -> PathBuf {
    crate::infra::platform::state_dir().join("terminal").join("sessions.json")
}

pub fn screen_log(id: &str) -> PathBuf {
    crate::infra::platform::state_dir().join("terminal").join("screens").join(format!("{id}.log"))
}

/// Loads the saved list (as not running) and starts the activity ticker.
pub fn start(app: AppHandle) {
    *APP.lock().unwrap() = Some(app);
    match read_stops(&store_path().with_file_name("owner-stops.json")) {
        Ok(ids) => *BY_OWNER.lock().unwrap() = ids,
        Err(e) => {
            STOP_HISTORY_UNREADABLE.store(true, Ordering::Release);
            tracing::error!("Owner stops unreadable, interrupted assignments require reconciliation: {e}");
        }
    }
    let saved: Vec<SessionInfo> = std::fs::read(store_path()).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default();
    {
        let mut list = SESSIONS.lock().unwrap();
        for mut info in saved {
            info.alive = false;
            if info.state != "done" {
                info.state = "done".into();
                info.detail = "terputus — Jarwo Terminal ditutup".into();
            }
            list.push(Entry { info, live: None, tool_events: ToolEvents::default() });
        }
    }
    let _ = std::thread::Builder::new().name("terminal-activity".into()).spawn(|| loop {
        std::thread::sleep(Duration::from_secs(1));
        tick();
    });
}

pub fn list() -> Vec<SessionInfo> {
    SESSIONS.lock().unwrap().iter().map(|e| e.info.clone()).collect()
}

pub fn get(id: &str) -> Option<SessionInfo> {
    SESSIONS.lock().unwrap().iter().find(|e| e.info.id == id).map(|e| e.info.clone())
}

pub fn live(id: &str) -> Option<Arc<Live>> {
    SESSIONS.lock().unwrap().iter().find(|e| e.info.id == id).and_then(|e| e.live.clone())
}

/// A new (or resumed) session is running: it goes to the top of the list.
pub fn insert(mut info: SessionInfo, pty: Pty) -> Arc<Live> {
    let live = Arc::new(Live { pty, ring: Mutex::new(Ring::default()), asked: AtomicU64::new(0) });
    info.alive = true;
    {
        let mut list = SESSIONS.lock().unwrap();
        list.retain(|e| e.info.id != info.id);
        list.insert(0, Entry { info: info.clone(), tool_events: ToolEvents::default(), live: Some(live.clone()) });
        trim(&mut list);
    }
    changed(&info);
    live
}

fn trim(list: &mut Vec<Entry>) {
    let mut dead = 0;
    list.retain(|e| {
        if e.info.alive {
            return true;
        }
        dead += 1;
        dead <= KEEP
    });
}

pub fn update(id: &str, change: impl FnOnce(&mut SessionInfo)) -> Option<SessionInfo> {
    let info = {
        let mut list = SESSIONS.lock().unwrap();
        let entry = list.iter_mut().find(|e| e.info.id == id)?;
        change(&mut entry.info);
        entry.info.clone()
    };
    changed(&info);
    Some(info)
}

/// Removed from the sidebar (only when not running).
pub fn forget(id: &str) -> bool {
    let removed = {
        let mut list = SESSIONS.lock().unwrap();
        let before = list.len();
        list.retain(|e| e.info.id != id || e.info.alive);
        before != list.len()
    };
    if removed {
        let _ = std::fs::remove_file(screen_log(id));
        save();
        emit("terminal-forgot", json!({ "id": id }));
    }
    removed
}

/// Output from the pseudo console: kept in the ring, sent to the window.
pub fn output(id: &str, live: &Live, bytes: &[u8]) {
    let seq = {
        let mut ring = live.ring.lock().unwrap();
        ring.bytes.extend(bytes);
        let over = ring.bytes.len().saturating_sub(RING_BYTES);
        ring.bytes.drain(..over);
        ring.seq += bytes.len() as u64;
        ring.last_output_ms = now_ms();
        ring.seq
    };
    emit("terminal-output", json!({ "id": id, "seq": seq, "data": String::from_utf8_lossy(bytes) }));
    events::output(id, seq, bytes);
}

/// What the terminal shows now: the ring as text, and its sequence number.
pub fn snapshot(id: &str) -> Option<(u64, String)> {
    let live = live(id)?;
    let ring = live.ring.lock().unwrap();
    let (a, b) = ring.bytes.as_slices();
    let mut all = Vec::with_capacity(a.len() + b.len());
    all.extend_from_slice(a);
    all.extend_from_slice(b);
    Some((ring.seq, String::from_utf8_lossy(&all).to_string()))
}

/// Sessions the owner stopped (■ in the sidebar, Hapus), not ended by
/// themselves or by Jarwo. The ticker must not relaunch cancelled cards.
static BY_OWNER: Mutex<Vec<String>> = Mutex::new(Vec::new());

static STOP_HISTORY_UNREADABLE: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

pub(crate) fn stop_history_unreadable() -> bool {
    STOP_HISTORY_UNREADABLE.load(Ordering::Acquire)
}

fn read_stops(path: &std::path::Path) -> std::io::Result<Vec<String>> {
    match std::fs::read(path) {
        Ok(bytes) => Ok(serde_json::from_slice(&bytes)?),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(Vec::new()),
        Err(e) => Err(e),
    }
}

fn record_stop(path: &std::path::Path, stops: &mut Vec<String>, id: &str) -> Result<(), String> {
    stops.retain(|s| s != id);
    stops.push(id.to_owned());
    stops.drain(..stops.len().saturating_sub(200));
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    let bytes = serde_json::to_vec(stops).map_err(|e| e.to_string())?;
    crate::infra::platform::atomic_write(path, &bytes, "owner-stops")
}

/// The owner stops a session.
pub fn stop_by_owner(id: &str) {
    if let Some(live) = live(id) {
        let mut by_owner = BY_OWNER.lock().unwrap();
        let path = store_path().with_file_name("owner-stops.json");
        if let Err(e) = record_stop(&path, &mut by_owner, id) {
            tracing::error!("Owner cancellation retained in memory only: {e}");
        }
        drop(by_owner);
        live.pty.kill();
    }
}

pub fn stopped_by_owner(id: &str) -> bool {
    BY_OWNER.lock().unwrap().iter().any(|x| x == id)
}

/// Jarwo stops a session (a Kanban worker that hung).
pub fn stop(id: &str) {
    if let Some(live) = live(id) {
        live.pty.kill();
    }
}

/// How long a running session has shown nothing (ms): no output, no hook.
pub fn quiet_ms(id: &str) -> Option<u64> {
    let live = live(id)?;
    // At rest by its own log: what it still draws is not work (Codex draws on).
    if get(id).is_some_and(|s| !s.hooks_seen) {
        if let Some(quiet) = rest(id).and_then(|(rest, quiet)| (!rest.open).then_some(quiet)) {
            return Some(quiet);
        }
    }
    let output = live.ring.lock().unwrap().last_output_ms;
    let seen = get(id).map(|s| s.last_ms).unwrap_or(0);
    Some(now_ms().saturating_sub(output.max(seen)))
}

/// How the session's conversation stands by its CLI's own log, and how long it
/// has rested (0 while a turn is open). None when there is no log to read.
pub(crate) fn rest(id: &str) -> Option<(Rest, u64)> {
    let info = get(id)?;
    let rest = super::open_turn::rest(&info)?;
    // A prompt just sent opens a turn a moment later.
    let asked = live(id).map_or(0, |l| l.asked.load(Ordering::Relaxed));
    let quiet = if rest.open { 0 } else { now_ms().saturating_sub(rest.ended.max(info.started_ms).max(asked)) };
    Some((rest, quiet))
}

/// A prompt was sent to the session.
pub(super) fn asked(id: &str) {
    if let Some(live) = live(id) {
        live.asked.store(now_ms(), Ordering::Relaxed);
    }
}

/// The process ended: the screen is kept on disk for a later handoff.
pub fn exited(id: &str, code: Option<u32>) {
    if let Some(live) = live(id) {
        let ring = live.ring.lock().unwrap();
        let path = screen_log(id);
        if let Some(dir) = path.parent() {
            let _ = std::fs::create_dir_all(dir);
        }
        let (a, b) = ring.bytes.as_slices();
        let _ = std::fs::write(&path, [a, b].concat());
    }
    {
        let mut list = SESSIONS.lock().unwrap();
        if let Some(e) = list.iter_mut().find(|e| e.info.id == id) {
            e.live = None;
        }
    }
    update(id, |s| {
        s.alive = false;
        s.state = "done".into();
        s.detail = match code {
            Some(0) | None => "selesai".into(),
            Some(c) => format!("keluar (kode {c})"),
        };
        s.last_ms = now_ms();
    });
}

/// Agents without hooks: busy while output flows or their conversation has an
/// open turn, idle after. A terminal silent too long is not believed to work,
/// and one that only redraws after its turn ended does not work either.
fn tick() {
    let now = now_ms();
    let flips: Vec<(SessionInfo, u64)> = {
        let list = SESSIONS.lock().unwrap();
        list.iter()
            .filter(|e| !e.info.hooks_seen && e.info.alive)
            .filter_map(|e| {
                let last = e.live.as_ref()?.ring.lock().unwrap().last_output_ms;
                let flows = now.saturating_sub(last) < BUSY_MS;
                (flows || e.info.state == "busy").then(|| (e.info.clone(), last))
            })
            .collect()
    };
    for (info, last) in flips {
        let silent = now.saturating_sub(last);
        let flows = silent < BUSY_MS;
        if !flows && silent <= STALLED_MS && super::open_turn::is_open(&info) {
            continue;
        }
        let rested = if flows { rest(&info.id).filter(|(r, quiet)| !r.open && *quiet > BUSY_MS) } else { None };
        let busy = flows && rested.is_none();
        if busy == (info.state == "busy") {
            continue;
        }
        let last = rested.map_or(last, |(r, _)| r.ended);
        update(&info.id, |s| {
            s.state = if busy { "busy" } else { "idle" }.into();
            s.detail = if busy { "ada output".into() } else { "menunggu input".into() };
            // When it rested, not when that was noticed: `quiet_ms` counts from here.
            s.last_ms = s.last_ms.max(last);
        });
    }
}

/// A hook event from an agent running in one of our sessions (agent_hooks
/// pipe → here when the payload carries `jarwo_terminal`).
pub fn on_hook(event: &str, payload: &Value) {
    let Some(id) = payload.get("jarwo_terminal").and_then(Value::as_str).filter(|s| !s.is_empty()) else { return };
    let text = |k: &str| payload.get(k).and_then(Value::as_str).unwrap_or_default().to_string();
    let tool = text("tool_name");
    if event == "PreToolUse" {
        if let Some(e) = SESSIONS.lock().unwrap().iter_mut().find(|e| e.info.id == id) {
            e.tool_events.record(&tool, &payload["tool_input"]);
        }
    }
    let target = tool_target(payload.get("tool_input"));
    update(id, |s| {
        s.hooks_seen = true;
        s.last_ms = now_ms();
        if let Some(cli) = payload.get("session_id").and_then(Value::as_str).filter(|v| !v.is_empty()) {
            s.cli_session = Some(cli.to_string());
        }
        if let Some(path) = payload.get("transcript_path").and_then(Value::as_str).filter(|v| !v.is_empty()) {
            s.transcript = Some(path.to_string());
        }
        match event {
            "SessionStart" => {
                s.state = "idle".into();
                s.detail = "siap".into();
            }
            "UserPromptSubmit" => {
                s.state = "busy".into();
                s.detail = "berpikir…".into();
                s.turns += 1;
                let prompt = text("prompt");
                if !s.named && !prompt.trim().is_empty() {
                    s.title = short(prompt.trim(), 48);
                    s.named = true;
                }
            }
            "PreToolUse" | "PostToolUse" => {
                s.state = "busy".into();
                s.detail = format!("{tool} {target}").trim().to_string();
            }
            "PermissionRequest" => {
                s.state = "ask".into();
                s.detail = format!("{tool} {target}").trim().to_string();
            }
            "Notification" if text("message").to_lowercase().contains("permission") => {
                s.state = "ask".into();
                s.detail = short(&text("message"), 60);
            }
            "Stop" => {
                s.state = "idle".into();
                s.detail = "menunggu input".into();
            }
            "SessionEnd" => {
                s.state = "done".into();
                s.detail = "sesi agen selesai".into();
            }
            _ => {}
        }
    });
    if event == "Stop" {
        activity(id, "done", "Agen selesai menjawab. Buka sesi untuk melihat hasil.");
    } else if event == "PostToolUseFailure" {
        activity(id, "error", &format!("{tool} gagal. Buka sesi untuk melihat detail."));
    }
}
/// "backup.rs", "cargo test -p x", "https://…": what a tool works on.
fn tool_target(input: Option<&Value>) -> String {
    let Some(input) = input else { return String::new() };
    for key in ["file_path", "path", "command", "url", "pattern", "query"] {
        if let Some(v) = input.get(key).and_then(Value::as_str) {
            let v = if key.ends_with("path") { v.rsplit(['/', '\\']).next().unwrap_or(v) } else { v };
            return short(v, 40);
        }
    }
    String::new()
}

pub fn short(text: &str, max: usize) -> String {
    let line = text.lines().next().unwrap_or_default();
    if line.chars().count() <= max {
        line.to_string()
    } else {
        format!("{}…", line.chars().take(max - 1).collect::<String>())
    }
}

fn changed(info: &SessionInfo) {
    save();
    crate::domains::plugin::events::session_changed(info);
    emit("terminal-session", serde_json::to_value(info).unwrap_or(Value::Null));
    events::emit_with(|| json!({ "type": "session", "session": info }));
}

/// Something the owner should know about a session (an answer is ready, a
/// tool failed, a design waits for review): a notification on the phone.
pub fn activity(id: &str, kind: &str, message: &str) {
    static SEQUENCE: AtomicUsize = AtomicUsize::new(0);
    let sequence = SEQUENCE.fetch_add(1, Ordering::Relaxed);
    events::emit(json!({"type":"session_event", "id":id, "kind":kind, "text":message,
        "event_id":format!("{}-{}-{sequence}", std::process::id(), now_ms())}));
}

fn save() {
    // Serialize snapshot and replace together so an older snapshot cannot win.
    static WRITER: Mutex<()> = Mutex::new(());
    let _writer = WRITER.lock().unwrap();
    let list: Vec<SessionInfo> = SESSIONS.lock().unwrap().iter().map(|e| e.info.clone()).collect();
    let path = store_path();
    if let Some(dir) = path.parent() {
        let _ = std::fs::create_dir_all(dir);
    }
    if let Ok(bytes) = serde_json::to_vec_pretty(&list) {
        let _ = crate::infra::platform::atomic_write(&path, &bytes, "terminal-sessions");
    }
}

fn emit(event: &str, payload: Value) {
    if let Some(app) = APP.lock().unwrap().as_ref() {
        let _ = app.emit_to(events::WINDOW, event, payload);
    }
}

/// An event for the window, from a domain that holds no app handle (spec previews).
pub(crate) fn to_window(event: &str, payload: Value) {
    emit(event, payload);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn owner_stops_survive_restart_and_stay_bounded() {
        let path = std::env::temp_dir().join(format!("jt-stops-{}.json", std::process::id()));
        let mut ids: Vec<_> = (0..201).map(|i| i.to_string()).collect();
        super::record_stop(&path, &mut ids, "100").unwrap();
        let restored = super::read_stops(&path).unwrap();
        std::fs::write(&path, b"[").unwrap();
        assert!(super::read_stops(&path).is_err());
        assert_eq!(restored, ids);
        assert_eq!(restored.len(), 200);
        assert_eq!(restored.last().unwrap(), "100");
        assert!(!restored.contains(&"0".to_string()));
        std::fs::remove_file(path).unwrap();
    }

    #[test]
    fn a_tool_is_named_by_what_it_works_on() {
        assert_eq!(tool_target(Some(&json!({ "file_path": "D:\\x\\src\\backup.rs" }))), "backup.rs");
        assert_eq!(tool_target(Some(&json!({ "command": "cargo test -p jarwo-buddy\nmore" }))), "cargo test -p jarwo-buddy");
        assert_eq!(tool_target(None), "");
        assert_eq!(short("abcdef", 4), "abc…");
    }
}
