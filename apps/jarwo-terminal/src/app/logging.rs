//! Logging to the state folder, and the PATH a desktop launcher forgets.

use crate::infra::platform;

pub fn init() {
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
pub fn extend_path() {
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
