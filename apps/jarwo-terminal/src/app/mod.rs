//! The Tauri shell: builds the app, registers the window's commands and
//! starts what runs in the background. No business logic lives here.

mod logging;
pub mod lifecycle;
mod tray;
pub mod window;

use tauri::RunEvent;

pub fn run() {
    logging::extend_path();
    logging::init();
    tracing::info!("Jarwo Terminal {} starting", env!("CARGO_PKG_VERSION"));

    let app = tauri::Builder::default()
        // Must be the first plugin: a second launch brings the window back.
        .plugin(tauri_plugin_single_instance::init(|handle, _args, _cwd| {
            let _ = window::show(handle);
        }))
        .on_window_event(|window, event| {
            if window.label() != window::LABEL {
                return;
            }
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                if let Err(error) = window.hide() {
                    tracing::warn!(%error, "Jarwo Terminal window not hidden");
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            crate::routes::ipc::terminal_call,
            crate::routes::ipc::agent_hooks::agent_hook_ack,
            crate::routes::ipc::agent_hooks::agent_hook_answer,
        ])
        .setup(|app| {
            let handle = app.handle();
            tray::build(handle)?;
            crate::infra::hook_pipe::start(handle.clone());
            crate::domains::usage::spawn();
            crate::domains::knowledge::spawn();
            crate::domains::plugin::events::start(handle.clone());
            // Restore assignments and cancellation records before any recovery tick.
            lifecycle::ensure_started(handle);
            std::thread::spawn(crate::domains::pipeline::resume_all);
            std::thread::spawn(crate::domains::qa::standalone::recover);
            lifecycle::autostart(handle);
            window::show(handle)?;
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
