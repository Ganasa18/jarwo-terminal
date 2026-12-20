//! Calls that need the window itself: moving and closing it (the title bar
//! is drawn by the page) and the folder and file dialogs modal to it.

use std::path::Path;

use serde_json::Value;
use tauri::WebviewWindow;

use super::Routed;
use crate::domains::session::attach;
use crate::domains::workspace::{projects, repos};
use crate::helpers::params::{arg, to_value};
use crate::infra::folder_picker;

pub async fn route(window: &WebviewWindow, method: &str, p: &Value) -> Routed {
    Some(match method {
        "window" => match arg::<String>(p, "action") {
            Ok(action) => window_action(window, &action).map(|_| Value::Null),
            Err(e) => Err(e),
        },
        // Light or dark, "" to follow Windows: a plugin's theme is one or the other.
        "window_theme" => {
            let theme = match arg::<String>(p, "theme").as_deref() {
                Ok("light") => Some(tauri::Theme::Light),
                Ok("dark") => Some(tauri::Theme::Dark),
                _ => None,
            };
            window.set_theme(theme).map(|_| Value::Null).map_err(|e| e.to_string())
        }
        "plugin_folder_pick" => {
            let owner = owner(window);
            let title = match arg::<String>(p, "for").as_deref() {
                Ok("save") => "Simpan file dari plugin ke folder…",
                Ok("new") => "Pilih folder tempat plugin baru disimpan",
                _ => "Pilih folder berisi plugin",
            };
            match tauri::async_runtime::spawn_blocking(move || folder_picker::pick_titled(owner, title)).await {
                Ok(picked) => picked.map(|p| p.map(Value::String).unwrap_or(Value::Null)),
                Err(e) => Err(e.to_string()),
            }
        }
        "pick_folder" => pick_folder(window).await,
        "design_export_pick" => {
            let owner = owner(window);
            match tauri::async_runtime::spawn_blocking(move || folder_picker::pick_titled(owner, "Simpan ekspor desain ke folder…")).await {
                Ok(Ok(picked)) => Ok(picked.map(Value::String).unwrap_or(Value::Null)),
                Ok(Err(e)) => Err(e),
                Err(e) => Err(e.to_string()),
            }
        }
        "pick_files" => pick_files(window, p).await,
        _ => return None,
    })
}

/// Local files for an agent: their paths (secrets left out), from the file dialog.
async fn pick_files(window: &WebviewWindow, p: &Value) -> Result<Value, String> {
    let owner = owner(window);
    let start: String = arg(p, "dir").unwrap_or_default();
    let picked = tauri::async_runtime::spawn_blocking(move || folder_picker::pick_files(owner, "Lampirkan file ke agen", &start)).await.map_err(|e| e.to_string())??;
    to_value(attach::sort(picked))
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

/// A new workspace from the folder dialog: added at once, or — a folder
/// holding several repos — its repos sent back for the owner to choose how.
async fn pick_folder(window: &WebviewWindow) -> Result<Value, String> {
    let owner = owner(window);
    let picked = tauri::async_runtime::spawn_blocking(move || folder_picker::pick(owner)).await.map_err(|e| e.to_string())??;
    let Some(path) = picked else { return Ok(Value::Null) };
    let found = tauri::async_runtime::spawn_blocking(move || {
        let scan = repos::scan(Path::new(&path));
        if scan.repos.len() >= 2 {
            to_value(serde_json::json!({ "scan": scan }))
        } else {
            to_value(serde_json::json!({ "workspaces": projects::add(Path::new(&path))? }))
        }
    });
    found.await.map_err(|e| e.to_string())?
}

fn window_action(window: &WebviewWindow, action: &str) -> Result<(), String> {
    let result = match action {
        "drag" => window.start_dragging(),
        "minimize" => window.minimize(),
        "maximize" => match window.is_maximized() {
            Ok(true) => window.unmaximize(),
            _ => window.maximize(),
        },
        "close" => window.close(),
        // Brought forward from the tray or behind other windows (a phone's "Buka di PC").
        "focus" => window.unminimize().and_then(|_| window.show()).and_then(|_| window.set_focus()),
        _ => return Err("aksi tidak dikenal".into()),
    };
    result.map_err(|e| e.to_string())
}
