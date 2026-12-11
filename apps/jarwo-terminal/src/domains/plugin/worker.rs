//! A plugin's worker: its code in a Node process of its own, talked to in
//! JSON lines over stdin and stdout (runtime.mjs on the other side). One per
//! plugin; it ends when the plugin goes off or changes, or Jarwo closes.

use std::collections::{HashMap, VecDeque};
use std::io::{BufRead, BufReader, Write};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::mpsc::{channel, Sender};
use std::sync::{Arc, Condvar, LazyLock, Mutex};
use std::time::Duration;

use serde_json::{json, Value};

use super::active::Active;
use super::model::{safe_path, Fail};
use super::{events, host, log, store};
use crate::domains::agent::host::find_on_path;
use crate::helpers::time::now_ms;

const RUNTIME: &str = include_str!("runtime.mjs");
const START: Duration = Duration::from_secs(15);
/// More starts than this within a minute: it keeps crashing.
const MAX_STARTS: usize = 4;
/// What a worker gets of Jarwo's environment.
const ENV: [&str; 34] = [
    "PATH", "SYSTEMROOT", "SYSTEMDRIVE", "WINDIR", "COMSPEC", "PATHEXT", "TEMP", "TMP", "TMPDIR", "HOME", "USERPROFILE", "HOMEDRIVE", "HOMEPATH", "USERNAME", "USER", "APPDATA", "LOCALAPPDATA",
    "PROGRAMDATA", "PROGRAMFILES", "PROGRAMFILES(X86)", "PROGRAMW6432", "NUMBER_OF_PROCESSORS", "PROCESSOR_ARCHITECTURE", "OS", "LANG", "LC_ALL", "SHELL", "TZ", "SSH_AUTH_SOCK", "HTTP_PROXY", "HTTPS_PROXY",
    "NO_PROXY", "XDG_RUNTIME_DIR", "DBUS_SESSION_BUS_ADDRESS",
];

enum State {
    Starting,
    Ready,
    Dead(String),
}

type Answer = Result<Value, Fail>;

pub struct Worker {
    id: String,
    /// What it was started from; another means it has to start again.
    key: String,
    stdin: Mutex<ChildStdin>,
    child: Mutex<Child>,
    state: Mutex<State>,
    ready: Condvar,
    pending: Mutex<HashMap<u64, Sender<Answer>>>,
    next: AtomicU64,
}

static WORKERS: LazyLock<Mutex<HashMap<String, Arc<Worker>>>> = LazyLock::new(Mutex::default);
static STARTS: LazyLock<Mutex<HashMap<String, VecDeque<u64>>>> = LazyLock::new(Mutex::default);

fn key(p: &Active) -> String {
    format!("{}|{}|{}", p.dir.display(), p.manifest.version, p.manifest.fingerprint())
}

impl Worker {
    fn send(&self, message: &Value) -> Result<(), String> {
        let mut line = message.to_string();
        line.push('\n');
        self.stdin.lock().unwrap().write_all(line.as_bytes()).map_err(|e| e.to_string())
    }

    fn die(&self, why: &str) {
        let mut state = self.state.lock().unwrap();
        if !matches!(*state, State::Dead(_)) {
            *state = State::Dead(why.into());
        }
        self.ready.notify_all();
        self.pending.lock().unwrap().clear();
    }

    fn wait_ready(&self) -> Result<(), Fail> {
        let state = self.state.lock().unwrap();
        let (state, _) = self.ready.wait_timeout_while(state, START, |s| matches!(s, State::Starting)).unwrap();
        match &*state {
            State::Ready => Ok(()),
            State::Dead(why) => Err(Fail::new("unavailable", format!("worker plugin berhenti: {why}"))),
            State::Starting => Err(Fail::new("unavailable", "worker plugin tidak siap dalam 15 detik")),
        }
    }

    /// Asks it something and waits for the answer.
    fn ask(&self, kind: &str, name: &str, input: Value, panel: Value, wait: Duration) -> Answer {
        self.wait_ready()?;
        let id = self.next.fetch_add(1, Ordering::Relaxed);
        let (tx, rx) = channel();
        self.pending.lock().unwrap().insert(id, tx);
        let sent = self.send(&json!({ "t": "req", "id": id, "kind": kind, "name": name, "input": input, "panel": panel }));
        let answer = match sent {
            Ok(()) => rx.recv_timeout(wait),
            Err(e) => return Err(Fail::new("unavailable", e)),
        };
        if self.pending.lock().unwrap().remove(&id).is_some() {
            let _ = self.send(&json!({ "t": "cancel", "id": id }));
        }
        answer.unwrap_or_else(|_| match &*self.state.lock().unwrap() {
            State::Dead(why) => Err(Fail::new("unavailable", format!("worker plugin berhenti: {why}"))),
            _ => Err(Fail::new("timeout", "worker plugin terlalu lama menjawab")),
        })
    }
}

/// A line from the worker.
fn heard(worker: &Arc<Worker>, m: Value) {
    let word = |k: &str| m[k].as_str().unwrap_or_default().to_string();
    match m["t"].as_str().unwrap_or_default() {
        "ready" => {
            *worker.state.lock().unwrap() = State::Ready;
            worker.ready.notify_all();
            events::worker_ready(&worker.id);
        }
        "fail" => {
            log::add(&worker.id, "error", &word("error"));
            worker.die(word("error").lines().next().unwrap_or_default());
        }
        "log" => log::add(&worker.id, &word("level"), &word("text")),
        "post" => events::post(&worker.id, &word("event"), &m["payload"], m["panel"].as_str()),
        "res" => {
            let waiting = m["id"].as_u64().and_then(|id| worker.pending.lock().unwrap().remove(&id));
            if let Some(tx) = waiting {
                let answer = if m["ok"] == true { Ok(m["value"].clone()) } else { Err(serde_json::from_value(m["error"].clone()).unwrap_or_else(|_| Fail::new("action_failed", "gagal"))) };
                let _ = tx.send(answer);
            }
        }
        "call" => {
            let worker = worker.clone();
            std::thread::spawn(move || {
                let reply = match host::call(&worker.id, host::Surface::Worker, m["method"].as_str().unwrap_or_default(), &m["params"]) {
                    Ok(value) => json!({ "t": "res", "id": m["id"], "ok": true, "value": value }),
                    Err(error) => json!({ "t": "res", "id": m["id"], "ok": false, "error": error }),
                };
                let _ = worker.send(&reply);
            });
        }
        _ => {}
    }
}

fn spawn(p: &Active) -> Result<Arc<Worker>, Fail> {
    let gone = |m: String| Fail::new("unavailable", m);
    let main = p.manifest.main.as_deref().filter(|m| safe_path(m)).ok_or_else(|| gone("plugin ini tidak punya worker".into()))?;
    {
        let mut starts = STARTS.lock().unwrap();
        let times = starts.entry(p.id.clone()).or_default();
        times.retain(|t| now_ms().saturating_sub(*t) < 60_000);
        if times.len() >= MAX_STARTS {
            return Err(gone("worker plugin ini berhenti terus; matikan lalu nyalakan lagi pluginnya".into()));
        }
        times.push_back(now_ms());
    }
    let node = find_on_path("node").ok_or_else(|| gone("Node.js belum terpasang di PC ini; plugin ini membutuhkannya".into()))?;
    let root = store::root();
    let runtime = root.join("runtime.mjs");
    std::fs::create_dir_all(&root).map_err(|e| gone(e.to_string()))?;
    if std::fs::read(&runtime).map_or(true, |b| b != RUNTIME.as_bytes()) {
        std::fs::write(&runtime, RUNTIME).map_err(|e| gone(e.to_string()))?;
    }
    let mut cmd = Command::new(node);
    cmd.arg("--no-warnings").arg(&runtime).current_dir(&p.dir).env_clear();
    cmd.envs(ENV.iter().filter_map(|k| std::env::var_os(k).map(|v| (*k, v)))).env("GIT_TERMINAL_PROMPT", "0");
    cmd.stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }
    let mut child = cmd.spawn().map_err(|e| gone(format!("Node.js tidak bisa dijalankan: {e}")))?;
    let (stdin, stdout, stderr) = (child.stdin.take().unwrap(), child.stdout.take().unwrap(), child.stderr.take().unwrap());
    let worker = Arc::new(Worker {
        id: p.id.clone(),
        key: key(p),
        stdin: Mutex::new(stdin),
        child: Mutex::new(child),
        state: Mutex::new(State::Starting),
        ready: Condvar::new(),
        pending: Mutex::default(),
        next: AtomicU64::new(1),
    });
    let listener = worker.clone();
    std::thread::spawn(move || {
        for line in BufReader::new(stdout).lines().map_while(Result::ok) {
            if let Ok(message) = serde_json::from_str(&line) {
                heard(&listener, message);
            }
        }
        listener.die("prosesnya selesai");
        let mut workers = WORKERS.lock().unwrap();
        if workers.get(&listener.id).is_some_and(|w| Arc::ptr_eq(w, &listener)) {
            workers.remove(&listener.id);
        }
        drop(workers);
        let _ = listener.child.lock().unwrap().wait();
    });
    let id = p.id.clone();
    std::thread::spawn(move || {
        for line in BufReader::new(stderr).lines().map_while(Result::ok) {
            log::add(&id, "error", &line);
        }
    });
    let start = json!({ "t": "start", "main": p.dir.join(main), "api": host::API, "capabilities": p.manifest.capabilities, "methods": host::methods(host::Surface::Worker) });
    worker.send(&start).map_err(gone)?;
    Ok(worker)
}

/// A plugin's worker, started when it is not running.
pub fn ensure(p: &Active) -> Result<Arc<Worker>, Fail> {
    let mut workers = WORKERS.lock().unwrap();
    if let Some(w) = workers.get(&p.id).filter(|w| w.key == key(p)) {
        return Ok(w.clone());
    }
    if let Some(old) = workers.remove(&p.id) {
        end(&old);
    }
    let worker = spawn(p)?;
    workers.insert(p.id.clone(), worker.clone());
    Ok(worker)
}

pub fn ask(p: &Active, kind: &str, name: &str, input: Value, panel: Value, wait: Duration) -> Answer {
    ensure(p)?.ask(kind, name, input, panel, wait)
}

/// Something for a worker that is running; one that is not hears nothing.
pub fn tell(id: &str, message: &Value) {
    let worker = WORKERS.lock().unwrap().get(id).cloned();
    if let Some(w) = worker {
        let _ = w.send(message);
    }
}

fn end(worker: &Arc<Worker>) {
    let _ = worker.send(&json!({ "t": "stop" }));
    let worker = worker.clone();
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_millis(2500));
        let _ = worker.child.lock().unwrap().kill();
    });
}

/// Ends the workers of plugins that are off, gone or changed.
pub fn keep_only(active: &[Active]) {
    let mut workers = WORKERS.lock().unwrap();
    workers.retain(|id, w| {
        let keep = active.iter().any(|p| p.id == *id && key(p) == w.key);
        if !keep {
            end(w);
        }
        keep
    });
    STARTS.lock().unwrap().retain(|id, _| active.iter().any(|p| p.id == *id));
}

/// Ends a plugin's worker; the next thing that needs it starts it anew.
pub fn stop(id: &str) {
    if let Some(w) = WORKERS.lock().unwrap().remove(id) {
        end(&w);
    }
}
