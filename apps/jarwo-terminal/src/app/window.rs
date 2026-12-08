//! The Jarwo Terminal window. Closing hides it in the tray so the same
//! window and sessions are available when opened again.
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
        // WebView2 may send no paste event on Ctrl+V when nothing editable has focus (the
        // design canvas): the page then reads a pasted picture with navigator.clipboard.read().
        .enable_clipboard_access()
        .build()?;
    Ok(())
}
