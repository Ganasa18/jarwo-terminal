//! The server end of jarwo-terminal-hook's named pipe (Windows only), and the
//! requests still waiting for a click. What a message means is decided in
//! routes/hook.

pub mod pipe;
#[cfg(windows)]
pub mod win;

use tauri::AppHandle;

pub fn start(app: AppHandle) {
    #[cfg(windows)]
    pipe::start(app);
    #[cfg(not(windows))]
    let _ = app;
}
