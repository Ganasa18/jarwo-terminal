//! One command line of the owner's, run to its end in a folder: its output
//! (both streams as they came), its exit code, and nothing of it left running.

use std::io::Read;
use std::path::Path;
use std::process::{Command, Stdio};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

/// The end of the output is what says why a test failed.
const KEEP: usize = 64 * 1024;

pub struct Done {
    /// None: stopped at the time limit, or killed.
    pub code: Option<i32>,
    pub timed_out: bool,
    pub output: String,
}

fn shell(line: &str) -> Command {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        let mut c = Command::new("cmd.exe");
        // cmd's own quoting: with /S the line between the outer quotes is taken as it is.
        c.raw_arg("/D /S /C \"").raw_arg(line).raw_arg("\"");
        c.creation_flags(0x0800_0000);
        c
    }
    #[cfg(not(windows))]
    {
        use std::os::unix::process::CommandExt;
        let mut c = Command::new("sh");
        c.arg("-c").arg(line).process_group(0);
        c
    }
}

pub fn run(dir: &Path, line: &str, limit: Duration) -> Result<Done, String> {
    let (mut read, write) = std::io::pipe().map_err(|e| e.to_string())?;
    let mut cmd = shell(line);
    // CI: test runners that would stay open to watch files run once and end.
    cmd.current_dir(dir).env("CI", "1").stdin(Stdio::null());
    cmd.stdout(write.try_clone().map_err(|e| e.to_string())?).stderr(write);
    let mut child = cmd.spawn().map_err(|e| e.to_string())?;
    // It holds the pipe's writing ends: the reader would never see the end.
    drop(cmd);
    #[cfg(windows)]
    let job = {
        use std::os::windows::io::AsRawHandle;
        crate::domains::session::pty::job::Job::for_process(child.as_raw_handle() as _)
    };
    let output = Arc::new(Mutex::new(Vec::new()));
    let reader = {
        let output = output.clone();
        std::thread::spawn(move || {
            let mut chunk = [0u8; 8192];
            while let Ok(n) = read.read(&mut chunk) {
                if n == 0 { break; }
                let mut out = output.lock().unwrap();
                out.extend_from_slice(&chunk[..n]);
                let over = out.len().saturating_sub(KEEP);
                out.drain(..over);
            }
        })
    };
    let end = Instant::now() + limit;
    let mut timed_out = false;
    let code = loop {
        match child.try_wait() {
            Ok(Some(status)) => break status.code(),
            Ok(None) if Instant::now() >= end => {
                timed_out = true;
                break None;
            }
            Ok(None) => std::thread::sleep(Duration::from_millis(50)),
            Err(e) => return Err(e.to_string()),
        }
    };
    // What the command left behind goes too, else it would hold the pipe open.
    #[cfg(windows)]
    if let Some(job) = &job { job.terminate(); }
    #[cfg(not(windows))]
    let _ = Command::new("kill").args(["-9", "--", &format!("-{}", child.id())]).stderr(Stdio::null()).status();
    let _ = child.kill();
    let _ = child.wait();
    let last = Instant::now() + Duration::from_secs(2);
    while !reader.is_finished() && Instant::now() < last {
        std::thread::sleep(Duration::from_millis(10));
    }
    let bytes = output.lock().unwrap().clone();
    Ok(Done { code, timed_out, output: String::from_utf8_lossy(&bytes).into_owned() })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn both_streams_the_exit_code_and_the_limit() {
        let dir = std::env::temp_dir();
        let done = run(&dir, "echo out && echo err 1>&2 && exit 3", Duration::from_secs(20)).unwrap();
        assert!(done.output.contains("out") && done.output.contains("err"), "{}", done.output);
        assert_eq!((done.code, done.timed_out), (Some(3), false));
        let line = if cfg!(windows) { "echo \"a b\" & ping -n 30 127.0.0.1" } else { "echo '\"a b\"'; sleep 30" };
        let start = Instant::now();
        let done = run(&dir, line, Duration::from_millis(1500)).unwrap();
        assert!(done.timed_out && done.code.is_none() && done.output.contains("\"a b\""), "{}", done.output);
        assert!(start.elapsed() < Duration::from_secs(10));
    }
}
