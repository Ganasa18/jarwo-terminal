//! The docker CLI, run without a console window and with a time limit.

use std::io::Read;
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

/// Runs `docker <args>`; its output, or what it said on stderr.
pub(super) fn docker(args: &[&str], secs: u64) -> Result<Vec<u8>, String> {
    let mut cmd = Command::new("docker");
    cmd.args(args).stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }
    let mut child = cmd.spawn().map_err(|e| match e.kind() {
        std::io::ErrorKind::NotFound => "Docker belum terpasang di PC ini.".to_string(),
        _ => format!("docker: {e}"),
    })?;
    // Read both pipes while it runs: a screenshot is bigger than a pipe's buffer.
    let mut out = child.stdout.take().unwrap();
    let mut err = child.stderr.take().unwrap();
    let out = std::thread::spawn(move || {
        let mut b = Vec::new();
        let _ = out.read_to_end(&mut b);
        b
    });
    let err = std::thread::spawn(move || {
        let mut s = String::new();
        let _ = err.read_to_string(&mut s);
        s
    });
    let deadline = Instant::now() + Duration::from_secs(secs);
    let status = loop {
        if let Some(status) = child.try_wait().map_err(|e| e.to_string())? {
            break status;
        }
        if Instant::now() > deadline {
            let _ = child.kill();
            let _ = child.wait();
            return Err(format!("docker {} tidak selesai dalam {secs} detik", args.first().unwrap_or(&"")));
        }
        std::thread::sleep(Duration::from_millis(40));
    };
    let out = out.join().unwrap_or_default();
    let err = err.join().unwrap_or_default();
    if status.success() {
        Ok(out)
    } else {
        Err(plain(&err))
    }
}

/// `docker` as text.
pub(super) fn text(args: &[&str], secs: u64) -> Result<String, String> {
    docker(args, secs).map(|b| String::from_utf8_lossy(&b).trim().to_string())
}

/// What the owner can act on, instead of Docker's raw message.
fn plain(err: &str) -> String {
    let e = err.trim();
    if e.contains("docker_engine") || e.contains("Cannot connect to the Docker daemon") || e.contains("daemon is not running") {
        return "Docker belum jalan. Buka Docker Desktop, lalu tunggu sampai siap.".into();
    }
    e.lines().rev().find(|l| !l.trim().is_empty()).unwrap_or(e).trim().to_string()
}

#[cfg(test)]
mod tests {
    use super::plain;

    #[test]
    fn a_stopped_daemon_is_said_plainly() {
        let raw = "error during connect: this error may indicate that the docker daemon is not running: Get \"http://%2F%2F.%2Fpipe%2Fdocker_engine/v1.24/version\": open //./pipe/docker_engine: The system cannot find the file specified.";
        assert!(plain(raw).starts_with("Docker belum jalan"));
        assert_eq!(plain("warning\nError: No such container: x\n"), "Error: No such container: x");
    }
}
