//! What starts when: the session list on first use, the phone link at app
//! start when the owner left it on. Nothing runs while Jarwo Terminal was
//! never used.

use std::sync::Once;

use tauri::AppHandle;

use crate::domains::{design, pipeline, remote, session};
use crate::infra::ws_server;

static STARTED: Once = Once::new();

/// The saved session list and the activity ticker, on first use (the window
/// or a hook event).
pub fn ensure_started(app: &AppHandle) {
    STARTED.call_once(|| session::sessions::start(app.clone()));
    pipeline::init(app);
}

/// At app start: the phone link comes back if the owner left it on.
pub fn autostart(app: &AppHandle) {
    // The reference bank from sync-windows.ps1 comes into the library by itself.
    design::refs::watch_sync();
    let phone = remote::config::load();
    if phone.enabled {
        ensure_started(app);
        if !ws_server::running() {
            ws_server::start(phone.port);
        }
    }
}
