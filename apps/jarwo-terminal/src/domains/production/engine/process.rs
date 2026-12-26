//! One program run to its end, with everything it started: lines as they
//! come, a time limit, and a stop that leaves nothing behind.

use std::io::{BufRead, BufReader, Read};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{mpsc, Arc, Mutex};
use std::time::{Duration, Instant};

/// The end of the output is what says why it failed.
const KEEP_LINES: usize = 400;

#[derive(Debug, PartialEq)]
pub enum End {
    Code(i32),
    Stopped,
    TimedOut,
}

pub struct Done {
    pub end: End,
    pub out: String,
    pub log: Vec<String>,
}

pub fn run(mut cmd: Command, limit: Duration, stop: &AtomicBool) -> Result<Done, String> {
    cmd.stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }
    #[cfg(not(windows))]
    {
        use std::os::unix::process::CommandExt;
        cmd.process_group(0);
    }
    let mut child = cmd.spawn().map_err(|e| format!("{} tidak bisa dijalankan: {e}", cmd.get_program().to_string_lossy()))?;
    #[cfg(windows)]
    let job = {
        use std::os::windows::io::AsRawHandle;
        crate::domains::session::pty::job::Job::for_process(child.as_raw_handle() as _)
    };
    let (mut stdout, stderr) = (child.stdout.take().ok_or("stdout")?, child.stderr.take().ok_or("stderr")?);
    let (tx, answer) = mpsc::channel();
    std::thread::spawn(move || {
        let mut text = Vec::new();
        let _ = stdout.by_ref().take(8 * 1024 * 1024).read_to_end(&mut text);
        let _ = std::io::copy(&mut stdout, &mut std::io::sink());
        let _ = tx.send(String::from_utf8_lossy(&text).into_owned());
    });
    let log = Arc::new(Mutex::new(Vec::new()));
    let (ended, all_read) = mpsc::channel::<()>();
    {
        let log = log.clone();
        std::thread::spawn(move || {
            let mut lines = BufReader::new(stderr);
            let mut line = Vec::new();
            while lines.read_until(b'\n', &mut line).is_ok_and(|n| n > 0) {
                let mut log = log.lock().unwrap();
                if log.len() >= KEEP_LINES { log.remove(0); }
                log.push(String::from_utf8_lossy(&line).trim_end().chars().take(1_000).collect::<String>());
                line.clear();
            }
            drop(ended);
        });
    }
    let last = Instant::now() + limit;
    let end = loop {
        match child.try_wait().map_err(|e| e.to_string())? {
            Some(status) => break End::Code(status.code().unwrap_or(-1)),
            None if stop.load(Ordering::SeqCst) => break End::Stopped,
            None if Instant::now() >= last => break End::TimedOut,
            None => std::thread::sleep(Duration::from_millis(100)),
        }
    };
    // Its browsers and encoders end with it, also after a normal end.
    #[cfg(windows)]
    if let Some(job) = &job { job.terminate(); }
    #[cfg(not(windows))]
    let _ = Command::new("kill").args(["-9", "--", &format!("-{}", child.id())]).stderr(Stdio::null()).status();
    let _ = child.kill();
    let _ = child.wait();
    let out = answer.recv_timeout(Duration::from_secs(5)).unwrap_or_default();
    let _ = all_read.recv_timeout(Duration::from_secs(5));
    let log = log.lock().unwrap().clone();
    Ok(Done { end, out, log })
}
