//! The Jarwo Terminal window. It is made when opened and destroyed when
//! closed; the sessions belong to the app (tray) and keep running without it.
//! Solid, not glass: it is a terminal.

use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindowBuilder};

use super::lifecycle::ensure_started;

pub const LABEL: &str = crate::infra::events::WINDOW;

/// Opens (or brings back) the window.
pub fn show(handle: &AppHandle) -> tauri::Result<()> {
    ensure_started(handle);
    if let Some(window) = handle.get_webview_window(LABEL) {
        window.unminimize()?;
        window.show()?;
        return window.set_focus();
    }
    // Off the calling thread: WebView2 deadlocks when a window is built
    // inside a sync command or an event handler.
    let handle = handle.clone();
    tauri::async_runtime::spawn(async move {
        if let Err(error) = build(&handle) {
            tracing::warn!(%error, "Jarwo Terminal window not created");
        }
    });
    Ok(())
}

fn build(handle: &AppHandle) -> tauri::Result<()> {
    WebviewWindowBuilder::new(handle, LABEL, WebviewUrl::App("terminal.html".into()))
        .title("Jarwo Terminal")
        .inner_size(1360.0, 820.0)
        .min_inner_size(860.0, 520.0)
        .decorations(false)
        .shadow(true)
        .resizable(true)
        .center()
        // Tauri's own drop handler swallows HTML drops on Windows (the canvas showed a "no drop"
        // cursor for library pictures and components): the page handles drops itself.
        .disable_drag_drop_handler()
        .build()?;
    Ok(())
}
