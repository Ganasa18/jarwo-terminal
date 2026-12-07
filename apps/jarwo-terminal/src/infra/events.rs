//! The event bus: a domain says what changed, the phone server
//! (infra/ws_server) forwards it to every connected phone. The bus is open
//! only while the phone link runs; otherwise sending costs one atomic load.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;

use serde_json::Value;
use tokio::sync::broadcast;

/// The Jarwo Terminal window's label: what `emit_to` addresses the page by
/// (app/window builds the window with it).
pub const WINDOW: &str = "terminal";

#[derive(Clone)]
pub enum Event {
    /// A session's terminal output: only to phones attached to that session.
    Output { id: String, seq: u64, data: String },
    /// A frame sent as it is to every phone (session, permissions, activity, Pipeline, Spec).
    Json(Value),
}

static BUS: Mutex<Option<broadcast::Sender<Event>>> = Mutex::new(None);
static OPEN: AtomicBool = AtomicBool::new(false);

/// The phone link started: events flow from now on.
pub fn open() {
    let (tx, _) = broadcast::channel(4096);
    *BUS.lock().unwrap() = Some(tx);
    OPEN.store(true, Ordering::SeqCst);
}

/// The phone link stopped (or could not start): events are dropped again.
pub fn close() {
    OPEN.store(false, Ordering::SeqCst);
    *BUS.lock().unwrap() = None;
}

pub fn is_open() -> bool {
    OPEN.load(Ordering::Relaxed)
}

pub fn subscribe() -> Option<broadcast::Receiver<Event>> {
    BUS.lock().unwrap().as_ref().map(|tx| tx.subscribe())
}

fn send(event: impl FnOnce() -> Event) {
    if !is_open() {
        return;
    }
    if let Some(tx) = BUS.lock().unwrap().as_ref() {
        let _ = tx.send(event());
    }
}

/// A session's terminal output.
pub fn output(id: &str, seq: u64, bytes: &[u8]) {
    send(|| Event::Output { id: id.to_string(), seq, data: String::from_utf8_lossy(bytes).to_string() });
}

/// A frame for every phone.
pub fn emit(value: Value) {
    send(|| Event::Json(value));
}

/// A frame for every phone, built only when a phone link is running.
pub fn emit_with(value: impl FnOnce() -> Value) {
    send(|| Event::Json(value()));
}
