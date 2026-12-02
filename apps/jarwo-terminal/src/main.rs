//! Jarwo Terminal: the agent CLIs already installed and logged in on this PC
//! (Claude Code, Codex, OpenCode, Pi, …) in tabs and splits, with the
//! canvas, spec, IDE and phone views around them. One window; the sessions
//! keep running in the tray while it is closed.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod agent_hooks;
mod diff;
mod folder_picker;
mod host_agents;
mod platform;
mod terminal;
mod usage;
mod usage_live;

use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, RunEvent};

fn init_logging() {
    let dir = platform::state_dir();
    let _ = std::fs::create_dir_all(&dir);
    let filter = tracing_subscriber::EnvFilter::try_from_default_env().unwrap_or_else(|_| "info".into());
    match std::fs::OpenOptions::new().create(true).append(true).open(dir.join("jarwo-terminal.log")) {
        Ok(file) => tracing_subscriber::fmt().with_env_filter(filter).with_ansi(false).with_writer(std::sync::Mutex::new(file)).init(),
        Err(_) => tracing_subscriber::fmt().with_env_filter(filter).init(),
    }
}

/// On Linux, CLIs installed per user are not always on the PATH a desktop
/// launcher gives.
fn extend_path() {
    #[cfg(target_os = "linux")]
    if let Some(home) = platform::home() {
        let mut paths = vec![home.join(".local/bin"), home.join(".cargo/bin")];
        if let Some(path) = std::env::var_os("PATH") {
            paths.extend(std::env::split_paths(&path));
        }
        if let Ok(path) = std::env::join_paths(paths) {
            std::env::set_var("PATH", path);
        }
    }
}

fn tray(app: &AppHandle) -> tauri::Result<()> {
    let open = MenuItem::with_id(app, "open", "Buka Jarwo Terminal", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Keluar", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&open, &PredefinedMenuItem::separator(app)?, &quit])?;
    let mut builder = TrayIconBuilder::with_id("main")
        .tooltip("Jarwo Terminal")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "open" => {
                let _ = terminal::show(app);
            }
            // Ends every session with the process (each runs in a job object).
            "quit" => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = event {
                let _ = terminal::show(tray.app_handle());
            }
        });
    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }
    builder.build(app)?;
    Ok(())
}

fn main() {
    extend_path();
    init_logging();
    tracing::info!("Jarwo Terminal {} starting", env!("CARGO_PKG_VERSION"));

    let app = tauri::Builder::default()
        // Must be the first plugin: a second launch brings the window back.
        .plugin(tauri_plugin_single_instance::init(|handle, _args, _cwd| {
            let _ = terminal::show(handle);
        }))
        .invoke_handler(tauri::generate_handler![
            terminal::terminal_open_window,
            terminal::commands::terminal_call,
            agent_hooks::agent_hook_ack,
            agent_hooks::agent_hook_answer,
        ])
        .setup(|app| {
            let handle = app.handle();
            tray(handle)?;
            agent_hooks::start(handle.clone());
            usage::spawn();
            terminal::autostart(handle);
            terminal::show(handle)?;
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("Jarwo Terminal failed to start");

    app.run(|_, event| {
        // Closing the window is not quitting: sessions live on in the tray.
        if let RunEvent::ExitRequested { code: None, api, .. } = event {
            api.prevent_exit();
        }
    });
}
