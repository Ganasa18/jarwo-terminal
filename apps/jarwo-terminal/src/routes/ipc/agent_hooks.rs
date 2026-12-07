//! A permission card in a session's Chat view: the window confirms it has
//! the request, then answers it. Only the Jarwo Terminal window may.

use tauri::WebviewWindow;

use crate::app::window::LABEL;
use crate::infra::hook_pipe::pipe;

fn from_terminal(window: &WebviewWindow) -> Result<(), String> {
    if window.label() == LABEL { Ok(()) } else { Err("Jendela ini tidak boleh memutuskan untuk agen".into()) }
}

/// The window has the request; the long wait for a click may begin.
#[tauri::command]
pub fn agent_hook_ack(window: WebviewWindow, request_id: String) -> Result<bool, String> {
    from_terminal(&window)?;
    Ok(pipe::acknowledge(&request_id))
}

/// Izinkan / Tolak in a session's Chat view. Anything but `allow` is a deny.
#[tauri::command]
pub fn agent_hook_answer(window: WebviewWindow, request_id: String, decision: String) -> Result<bool, String> {
    from_terminal(&window)?;
    Ok(pipe::answer(&request_id, &decision))
}
