//! Calls that need the window itself: moving and closing it (the title bar
//! is drawn by the page) and the folder dialogs modal to it.

use std::path::Path;

use serde_json::Value;
use tauri::WebviewWindow;

use super::Routed;
use crate::domains::workspace::projects;
use crate::helpers::params::{arg, to_value};
use crate::infra::folder_picker;

pub async fn route(window: &WebviewWindow, method: &str, p: &Value) -> Routed {
    Some(match method {
        "window" => match arg::<String>(p, "action") {
            Ok(action) => window_action(window, &action).map(|_| Value::Null),
            Err(e) => Err(e),
        },
        "pick_folder" => pick_folder(window).await,
        "design_export_pick" => {
            let owner = owner(window);
            match tauri::async_runtime::spawn_blocking(move || folder_picker::pick_titled(owner, "Simpan ekspor desain ke folder…")).await {
                Ok(Ok(picked)) => Ok(picked.map(Value::String).unwrap_or(Value::Null)),
                Ok(Err(e)) => Err(e),
                Err(e) => Err(e.to_string()),
            }
        }
        _ => return None,
    })
}

/// The window a dialog is modal to.
fn owner(window: &WebviewWindow) -> isize {
    #[cfg(windows)]
    return window.hwnd().map(|h| h.0 as isize).unwrap_or(0);
    #[cfg(not(windows))]
    {
        let _ = window;
        0
    }
}

/// A new workspace from the folder dialog.
async fn pick_folder(window: &WebviewWindow) -> Result<Value, String> {
    let owner = owner(window);
    let picked = tauri::async_runtime::spawn_blocking(move || folder_picker::pick(owner)).await.map_err(|e| e.to_string())??;
    match picked {
        Some(path) => to_value(projects::add(Path::new(&path))?),
        None => Ok(Value::Null),
    }
}

fn window_action(window: &WebviewWindow, action: &str) -> Result<(), String> {
    let result = match action {
        "drag" => window.start_dragging(),
        "minimize" => window.minimize(),
        "maximize" => match window.is_maximized() {
            Ok(true) => window.unmaximize(),
            _ => window.maximize(),
        },
        "close" => window.destroy(),
        _ => return Err("aksi tidak dikenal".into()),
    };
    result.map_err(|e| e.to_string())
}
