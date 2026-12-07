//! A CLI that updated itself and asked to be restarted ("Update ran
//! successfully! Please restart Codex."): it is started again in the same
//! tab, on the same conversation when it had one, so the new version runs
//! at once. On Windows npm cannot delete the old, still-locked `codex.exe`
//! and leaves it in `node_modules/@openai/.codex-*`; those are removed once
//! the process has exited.

use std::collections::HashMap;
use std::path::Path;
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

use super::adapters::Resume;
use super::launch::{start, Start};
use super::sessions;

/// The last screen says the CLI updated itself and wants a restart.
pub fn asked_restart(screen: &str) -> bool {
    let plain = plain_text(screen).to_lowercase();
    plain.contains("update ran successfully") && plain.contains("restart")
}

/// Terminal text without its escape sequences.
fn plain_text(screen: &str) -> String {
    let mut out = String::with_capacity(screen.len());
    let mut chars = screen.chars().peekable();
    while let Some(c) = chars.next() {
        if c != '\x1b' {
            out.push(c);
            continue;
        }
        match chars.next() {
            // CSI: parameters up to a final letter.
            Some('[') => {
                while let Some(&n) = chars.peek() {
                    chars.next();
                    if n.is_ascii_alphabetic() || n == '~' {
                        break;
                    }
                }
            }
            // OSC: up to BEL or ESC \.
            Some(']') => {
                while let Some(n) = chars.next() {
                    if n == '\x07' {
                        break;
                    }
                    if n == '\x1b' && chars.peek() == Some(&'\\') {
                        chars.next();
                        break;
                    }
                }
            }
            _ => {}
        }
    }
    out
}

/// npm's leftovers next to the package (`.codex-XXXX`), once nothing runs from them.
pub fn clean_leftovers(program: &Path) -> usize {
    let Some(dir) = program.parent().map(|d| d.join("node_modules").join("@openai")) else { return 0 };
    std::fs::read_dir(&dir)
        .map(|entries| {
            entries
                .flatten()
                .filter(|e| e.file_name().to_string_lossy().starts_with(".codex-") && e.file_type().is_ok_and(|t| t.is_dir()))
                .filter(|e| std::fs::remove_dir_all(e.path()).is_ok())
                .count()
        })
        .unwrap_or(0)
}

/// At most one restart a minute per session: a CLI that keeps asking is left alone.
fn first_in_a_while(id: &str) -> bool {
    static LAST: OnceLock<Mutex<HashMap<String, Instant>>> = OnceLock::new();
    let mut last = LAST.get_or_init(Default::default).lock().unwrap();
    if last.get(id).is_some_and(|t| t.elapsed() < Duration::from_secs(60)) {
        return false;
    }
    last.insert(id.to_string(), Instant::now());
    true
}

/// After a session's process ended: Codex that updated itself starts again.
pub fn after_exit(id: &str, program: &Path, cols: u16, rows: u16) {
    let Some(info) = sessions::get(id) else { return };
    if !info.agent.starts_with("codex") {
        return;
    }
    let screen = std::fs::read(sessions::screen_log(id)).map(|b| String::from_utf8_lossy(&b).to_string()).unwrap_or_default();
    if !asked_restart(&screen) || !first_in_a_while(id) {
        return;
    }
    let program = program.to_path_buf();
    std::thread::spawn(move || {
        // The old process lets go of its files first.
        std::thread::sleep(Duration::from_millis(800));
        let cleaned = clean_leftovers(&program);
        tracing::info!(id = %info.id, cleaned, "Codex updated itself: started again");
        let started = start(Start {
            agent: info.agent.clone(),
            cwd: info.cwd.clone(),
            title: None,
            cols,
            rows,
            // Its conversation when it had one; a fresh start otherwise (not someone else's latest).
            resume: info.cli_session.clone().map(Resume::Id),
            prompt: None,
            chain: info.chain.clone(),
            id: Some(info.id.clone()),
        });
        match started {
            Ok(_) => {
                sessions::update(&info.id, |s| s.detail = "diperbarui · dimulai ulang".into());
            }
            Err(e) => tracing::warn!(id = %info.id, %e, "Codex could not be started again after its update"),
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_update_message_is_found_through_colours() {
        let screen = "changed 2 packages in 7s\r\n\x1b[32m\u{1f389}Update ran successfully!\x1b[0m Please restart Codex.\r\n";
        assert!(asked_restart(screen));
        assert!(!asked_restart("Update available! 0.152.0 -> 0.173.0\r\n"));
        assert_eq!(plain_text("\x1b]0;title\x07a\x1b[1;31mb\x1b[0mc"), "abc");
    }

    #[test]
    fn leftovers_beside_the_package_are_removed() {
        let root = std::env::temp_dir().join(format!("jarwo-codex-up-{}", std::process::id()));
        let at = root.join("node_modules").join("@openai");
        std::fs::create_dir_all(at.join(".codex-5Tm5seUJ").join("bin")).unwrap();
        std::fs::create_dir_all(at.join("codex")).unwrap();
        assert_eq!(clean_leftovers(&root.join("codex.cmd")), 1);
        assert!(at.join("codex").is_dir() && !at.join(".codex-5Tm5seUJ").exists());
        let _ = std::fs::remove_dir_all(&root);
    }
}
