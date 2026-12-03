//! Where Jarwo Terminal keeps its files, and small file/time helpers.
//!
//! Windows: everything under `%LOCALAPPDATA%\JarwoTerminal`.
//! Elsewhere: `$XDG_CONFIG_HOME/jarwo-terminal` and `$XDG_DATA_HOME/jarwo-terminal`.
use std::path::{Path, PathBuf};

pub fn home() -> Option<PathBuf> {
    std::env::var_os(if cfg!(windows) { "USERPROFILE" } else { "HOME" }).map(PathBuf::from)
}

/// Sessions, screens, caches, the hook relay.
pub fn state_dir() -> PathBuf {
    #[cfg(windows)]
    {
        std::env::var_os("LOCALAPPDATA").map(PathBuf::from).unwrap_or_else(std::env::temp_dir).join("JarwoTerminal")
    }
    #[cfg(not(windows))]
    {
        std::env::var_os("XDG_DATA_HOME")
            .map(PathBuf::from)
            .or_else(|| home().map(|path| path.join(".local/share")))
            .unwrap_or_else(std::env::temp_dir)
            .join("jarwo-terminal")
    }
}

/// Settings the owner made (workspaces, phone link, agent list).
pub fn config_dir() -> PathBuf {
    #[cfg(windows)]
    {
        state_dir()
    }
    #[cfg(not(windows))]
    {
        std::env::var_os("XDG_CONFIG_HOME")
            .map(PathBuf::from)
            .or_else(|| home().map(|path| path.join(".config")))
            .unwrap_or_else(std::env::temp_dir)
            .join("jarwo-terminal")
    }
}

/// The design reference library, asset cache and usage files.
pub fn buddy_dir() -> Option<PathBuf> {
    Some(state_dir())
}

pub fn now_ms() -> u64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_millis() as u64)
}

/// Write to a temporary file beside `target`, then swap it in, so a crash
/// never leaves half a file.
pub fn atomic_write(target: &Path, bytes: &[u8], id: &str) -> Result<(), String> {
    use std::io::Write;
    let name = target.file_name().ok_or("nama file tidak valid")?.to_string_lossy();
    let tmp = target.with_file_name(format!(".{name}.{id}.jarwo-tmp"));
    let written = (|| {
        let mut file = std::fs::File::create(&tmp)?;
        file.write_all(bytes)?;
        file.sync_all()
    })();
    if let Err(e) = written {
        let _ = std::fs::remove_file(&tmp);
        return Err(format!("tidak bisa menulis: {e}"));
    }
    if let Err(e) = replace(&tmp, target) {
        let _ = std::fs::remove_file(&tmp);
        return Err(format!("tidak bisa mengganti file: {e}"));
    }
    Ok(())
}

#[cfg(windows)]
fn replace(from: &Path, to: &Path) -> std::io::Result<()> {
    use std::os::windows::ffi::OsStrExt;
    #[link(name = "kernel32")]
    extern "system" {
        fn MoveFileExW(from: *const u16, to: *const u16, flags: u32) -> i32;
    }
    let wide = |p: &Path| p.as_os_str().encode_wide().chain(Some(0)).collect::<Vec<u16>>();
    let (from, to) = (wide(from), wide(to));
    // MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH
    if unsafe { MoveFileExW(from.as_ptr(), to.as_ptr(), 0x1 | 0x8) } == 0 {
        return Err(std::io::Error::last_os_error());
    }
    Ok(())
}

#[cfg(not(windows))]
fn replace(from: &Path, to: &Path) -> std::io::Result<()> {
    std::fs::rename(from, to)
}

/// Paths whose content must never reach a model: credentials and keys,
/// and this app's own state.
pub fn refused(path: &Path) -> bool {
    let resolved = path.canonicalize().unwrap_or_else(|_| path.to_path_buf());
    if [state_dir(), config_dir()].iter().any(|dir| {
        path.starts_with(dir) || resolved.starts_with(dir.canonicalize().unwrap_or_else(|_| dir.clone()))
    }) {
        return true;
    }
    let lower = path.to_string_lossy().replace('/', "\\").to_lowercase();
    let name = lower.rsplit('\\').next().unwrap_or_default().to_owned();
    const PARTS: &[&str] = &[
        "\\.jarwo-buddy\\keys", "\\.ssh", "\\.gnupg", "\\.aws", "\\.azure", "\\.kube", "\\.docker",
        "\\microsoft\\credentials", "\\microsoft\\protect", "\\microsoft\\vault",
        "\\google\\chrome\\user data", "\\microsoft\\edge\\user data", "\\mozilla\\firefox\\profiles",
        "\\bravesoftware", "\\opera software", "\\.hermes", "\\.mozilla", "\\keyrings", "\\.config\\google-chrome", "\\.config\\chromium",
    ];
    const NAMES: &[&str] = &[
        ".credentials.json", "auth.json", ".env", ".netrc", ".git-credentials", ".npmrc", ".pypirc",
        "login data", "cookies", "web data", "local state", "key4.db", "logins.json",
    ];
    PARTS.iter().any(|p| lower.contains(p) || lower.ends_with(&p[..]))
        || NAMES.contains(&name.as_str())
        || name.starts_with(".env.")
        || name.starts_with("id_rsa") || name.starts_with("id_ed25519") || name.starts_with("id_ecdsa")
        || [".pem", ".key", ".pfx", ".p12", ".kdbx", ".ppk"].iter().any(|ext| name.ends_with(ext))
}

#[cfg(target_os = "linux")]
pub fn pick_folder() -> Result<Option<String>, String> {
    let output = std::process::Command::new("zenity")
        .args(["--file-selection", "--directory", "--title=Jarwo Terminal"])
        .output()
        .map_err(|_| "Dialog folder memerlukan zenity".to_owned())?;
    if output.status.code() == Some(1) {
        return Ok(None);
    }
    if !output.status.success() {
        return Err("dialog folder tidak bisa dibuka".into());
    }
    let selected = String::from_utf8_lossy(&output.stdout).trim_end_matches(['\r', '\n']).to_owned();
    Ok((!selected.is_empty()).then_some(selected))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keys_and_own_state_are_refused() {
        assert!(refused(Path::new("/home/u/.ssh/id_ed25519")));
        assert!(refused(Path::new("C:\\Users\\u\\project\\.env.local")));
        assert!(refused(&state_dir().join("terminal").join("sessions.json")));
        assert!(!refused(Path::new("/home/u/project/src/main.rs")));
    }

    #[test]
    fn atomic_write_replaces_the_file() {
        let dir = std::env::temp_dir().join(format!("jt-atomic-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let file = dir.join("a.json");
        atomic_write(&file, b"1", "t").unwrap();
        atomic_write(&file, b"2", "t").unwrap();
        assert_eq!(std::fs::read(&file).unwrap(), b"2");
        let _ = std::fs::remove_dir_all(dir);
    }
}
