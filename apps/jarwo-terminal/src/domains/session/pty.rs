//! One pseudo console (ConPTY on Windows, via portable-pty) running a CLI.
//! Output goes to a callback on a reader thread; the exit code to another.
//!
//! npm installs CLIs as `.cmd` shims. Run through cmd.exe, a path or an
//! argument with a space breaks cmd's quoting, so the shim is read instead
//! and its script is run with node directly; cmd.exe is only the fallback.

use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use portable_pty::{native_pty_system, ChildKiller, CommandBuilder, MasterPty, PtySize};

#[cfg(test)]
fn deliver_prompt(writer: &mut dyn Write, text: &str, bracketed: bool, pause: impl FnOnce(std::time::Duration)) -> std::io::Result<()> {
    deliver(writer, text, bracketed, false, pause)
}

/// [keep_lines]: a message the owner typed keeps its line breaks inside the
/// paste frame (as `\n`, which a CLI takes as a new line, never as Enter).
fn deliver(writer: &mut dyn Write, text: &str, bracketed: bool, keep_lines: bool, pause: impl FnOnce(std::time::Duration)) -> std::io::Result<()> {
    // Frame text as a paste so a CLI can finish buffering it before Enter.
    // Strip terminal control bytes supplied in a prompt, including CR/LF.
    let keep = keep_lines && bracketed;
    let text = if keep { text.replace("\r\n", "\n").replace('\r', "\n") } else { text.to_string() };
    let text: String = text.chars().map(|c| if c.is_control() && !(keep && c == '\n') { ' ' } else { c }).collect();
    let packet = if bracketed { format!("\x1b[200~{}\x1b[201~", text.trim()) } else { text.trim().to_string() };
    writer.write_all(packet.as_bytes())?;
    writer.flush()?;
    pause(paste_settle(packet.len()));
    writer.write_all(b"\r")?;
    writer.flush()
}

/// How long a CLI needs to take in a paste before Enter: a pipeline prompt is
/// several KB, and through ConPTY an Enter sent 400 ms after it arrived while
/// the paste was still being read, so the text stayed in the box unsent.
fn paste_settle(bytes: usize) -> std::time::Duration {
    std::time::Duration::from_millis((400 + bytes as u64 / 40).min(2000))
}

pub struct Spawn<'a> {
    pub program: &'a Path,
    pub args: &'a [String],
    pub cwd: &'a Path,
    /// Put first on PATH (an nvm version's folder).
    pub node_dir: Option<&'a Path>,
    pub env: &'a [(&'a str, String)],
    pub cols: u16,
    pub rows: u16,
}

pub struct Pty {
    master: Mutex<Box<dyn MasterPty + Send>>,
    writer: Mutex<Box<dyn Write + Send>>,
    killer: Mutex<Box<dyn ChildKiller + Send + Sync>>,
    /// The session's process tree (Windows): ended with the session or with
    /// Buddy. npm CLIs run node, which runs the real CLI (codex.exe…);
    /// killing node alone left those running (owner 2026-10-25, Task Manager).
    #[cfg(windows)]
    job: Option<job::Job>,
}

impl Pty {
    pub fn spawn(
        s: Spawn<'_>,
        on_output: impl Fn(&[u8]) + Send + 'static,
        on_exit: impl FnOnce(Option<u32>) + Send + 'static,
    ) -> Result<Pty, String> {
        let pair = native_pty_system()
            .openpty(PtySize {
                rows: s.rows.max(5),
                cols: s.cols.max(20),
                pixel_width: 0,
                pixel_height: 0,
            })
            .map_err(|e| format!("pseudo console: {e}"))?;
        let mut cmd = command(s.program, s.args, s.node_dir);
        cmd.cwd(s.cwd);
        if let Some(dir) = s.node_dir {
            let path = std::env::var_os("PATH").unwrap_or_default();
            let mut dirs = vec![dir.to_path_buf()];
            dirs.extend(std::env::split_paths(&path));
            if let Ok(joined) = std::env::join_paths(dirs) {
                cmd.env("PATH", joined);
            }
        }
        cmd.env("TERM", "xterm-256color");
        cmd.env("COLORTERM", "truecolor");
        for (key, value) in s.env {
            cmd.env(key, value);
        }
        let mut child = pair
            .slave
            .spawn_command(cmd)
            .map_err(|e| format!("tidak bisa menjalankan {}: {e}", s.program.display()))?;
        drop(pair.slave);
        #[cfg(windows)]
        let job = child
            .as_raw_handle()
            .and_then(|h| job::Job::for_process(h as _));
        let killer = child.clone_killer();
        let mut reader = pair.master.try_clone_reader().map_err(|e| e.to_string())?;
        let writer = pair.master.take_writer().map_err(|e| e.to_string())?;

        std::thread::Builder::new()
            .name("terminal-read".into())
            .spawn(move || {
                let mut buf = [0u8; 16 * 1024];
                loop {
                    match reader.read(&mut buf) {
                        Ok(0) | Err(_) => break,
                        Ok(n) => on_output(&buf[..n]),
                    }
                }
            })
            .map_err(|e| e.to_string())?;
        std::thread::Builder::new()
            .name("terminal-wait".into())
            .spawn(move || {
                let code = child.wait().ok().map(|status| status.exit_code());
                on_exit(code);
            })
            .map_err(|e| e.to_string())?;

        Ok(Pty {
            master: Mutex::new(pair.master),
            writer: Mutex::new(writer),
            killer: Mutex::new(killer),
            #[cfg(windows)]
            job,
        })
    }

    pub fn write(&self, data: &[u8]) -> Result<(), String> {
        let mut w = self.writer.lock().unwrap();
        w.write_all(data)
            .and_then(|_| w.flush())
            .map_err(|e| e.to_string())
    }

    /// Paste plus one Enter, holding the writer across the settling delay.
    pub fn submit(&self, text: &str) -> Result<(), String> {
        self.submit_mode(text, true)
    }

    pub fn submit_plain(&self, text: &str) -> Result<(), String> {
        self.submit_mode(text, false)
    }

    /// A message typed on the phone: line breaks kept when [bracketed].
    pub fn submit_typed(&self, text: &str, bracketed: bool) -> Result<(), String> {
        self.submit_with(text, bracketed, true)
    }

    fn submit_mode(&self, text: &str, bracketed: bool) -> Result<(), String> {
        self.submit_with(text, bracketed, false)
    }

    fn submit_with(&self, text: &str, bracketed: bool, keep_lines: bool) -> Result<(), String> {
        if text.trim().is_empty() { return Err("Prompt kosong.".into()); }
        if text.len() > 1024 * 1024 { return Err("Prompt terlalu besar.".into()); }
        let mut writer = self.writer.lock().unwrap();
        deliver(&mut **writer, text, bracketed, keep_lines, std::thread::sleep).map_err(|e| e.to_string())
    }

    /// Writes a short sequence as separate key events while holding the PTY
    /// writer. Interactive commands such as Codex `/model` must not become a
    /// paste or interleave with input from another remote connection.
    pub fn write_keys(&self, keys: &[String]) -> Result<(), String> {
        let mut w = self.writer.lock().unwrap();
        for (index, key) in keys.iter().enumerate() {
            w.write_all(key.as_bytes())
                .and_then(|_| w.flush())
                .map_err(|e| e.to_string())?;
            if index + 1 < keys.len() {
                std::thread::sleep(std::time::Duration::from_millis(45));
            }
        }
        Ok(())
    }

    /// (cols, rows) as the CLI sees them.
    pub fn size(&self) -> Option<(u16, u16)> {
        self.master.lock().unwrap().get_size().ok().map(|s| (s.cols, s.rows))
    }

    pub fn resize(&self, cols: u16, rows: u16) -> Result<(), String> {
        self.master
            .lock()
            .unwrap()
            .resize(PtySize {
                rows: rows.max(5),
                cols: cols.max(20),
                pixel_width: 0,
                pixel_height: 0,
            })
            .map_err(|e| e.to_string())
    }

    /// Ends the session: on Windows its whole process tree.
    pub fn kill(&self) {
        #[cfg(windows)]
        if let Some(job) = &self.job {
            job.terminate();
        }
        let _ = self.killer.lock().unwrap().kill();
    }
}

/// Microsoft's ConPTY (conpty.dll + OpenConsole.exe, scripts/install-conpty.ps1)
/// sits beside the exe: portable-pty then uses it instead of the one built
/// into Windows, which left Claude Code blank.
pub fn sideloaded() -> bool {
    std::env::current_exe()
        .ok()
        .and_then(|exe| {
            exe.parent()
                .map(|d| d.join("conpty.dll").is_file() && d.join("OpenConsole.exe").is_file())
        })
        .unwrap_or(false)
}

fn command(program: &Path, args: &[String], node_dir: Option<&Path>) -> CommandBuilder {
    if is_shim(program) {
        if let Some((runner, script)) = shim_target(program, node_dir) {
            let mut cmd = CommandBuilder::new(runner);
            if let Some(script) = script {
                cmd.arg(script);
            }
            cmd.args(args);
            return cmd;
        }
        let mut cmd = CommandBuilder::new("cmd.exe");
        cmd.args(["/d", "/c"]);
        cmd.arg(program);
        cmd.args(args);
        return cmd;
    }
    let mut cmd = CommandBuilder::new(program);
    cmd.args(args);
    cmd
}

fn is_shim(path: &Path) -> bool {
    path.extension()
        .is_some_and(|e| e.eq_ignore_ascii_case("cmd") || e.eq_ignore_ascii_case("bat"))
}

/// What an npm shim runs: (node, script) or (an .exe, nothing).
fn shim_target(shim: &Path, node_dir: Option<&Path>) -> Option<(PathBuf, Option<PathBuf>)> {
    let text = std::fs::read_to_string(shim).ok()?;
    let dir = shim.parent()?;
    let target = shim_script(&text)?;
    let target = dir.join(target.replace('/', "\\"));
    if !target.exists() {
        return None;
    }
    if target
        .extension()
        .is_some_and(|e| e.eq_ignore_ascii_case("exe"))
    {
        return Some((target, None));
    }
    let node = [
        Some(dir.join("node.exe")),
        node_dir.map(|d| d.join("node.exe")),
    ]
    .into_iter()
    .flatten()
    .find(|p| p.is_file())
    .or_else(|| crate::domains::agent::host::find_on_path("node"))?;
    Some((node, Some(target)))
}

/// The script path in an npm cmd-shim: the last `"%dp0%\…"` (or
/// `"%~dp0\…"`) that is not node.exe itself, relative to the shim.
pub fn shim_script(text: &str) -> Option<String> {
    let mut found = None;
    for marker in ["\"%dp0%\\", "\"%~dp0\\"] {
        let mut rest = text;
        while let Some(at) = rest.find(marker) {
            let after = &rest[at + marker.len()..];
            let Some(end) = after.find('"') else { break };
            let candidate = &after[..end];
            if !candidate.eq_ignore_ascii_case("node.exe") && !candidate.is_empty() {
                found = Some(candidate.to_string());
            }
            rest = &after[end..];
        }
    }
    found
}

/// A Job Object holding one session's processes. KILL_ON_JOB_CLOSE: when the
/// handle closes — the session dropped, or Buddy exits or crashes — Windows
/// ends every process still in it. Children started after the CLI join it
/// on their own.
#[cfg(windows)]
pub(crate) mod job {
    use windows_sys::Win32::Foundation::{CloseHandle, HANDLE};
    use windows_sys::Win32::System::JobObjects::{
        AssignProcessToJobObject, CreateJobObjectW, JobObjectExtendedLimitInformation,
        SetInformationJobObject, TerminateJobObject, JOBOBJECT_EXTENDED_LIMIT_INFORMATION,
        JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
    };

    pub struct Job(HANDLE);

    // The handle is only used through the calls below, which are thread-safe.
    unsafe impl Send for Job {}
    unsafe impl Sync for Job {}

    impl Job {
        pub fn for_process(process: HANDLE) -> Option<Job> {
            unsafe {
                let job = CreateJobObjectW(std::ptr::null(), std::ptr::null());
                if job.is_null() {
                    return None;
                }
                let job = Job(job);
                let mut info: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = std::mem::zeroed();
                info.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
                let set = SetInformationJobObject(
                    job.0,
                    JobObjectExtendedLimitInformation,
                    &info as *const _ as *const core::ffi::c_void,
                    std::mem::size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32,
                );
                if set == 0 || AssignProcessToJobObject(job.0, process) == 0 {
                    tracing::warn!(
                        "Jarwo Terminal: session not in a job; its child processes may outlive it"
                    );
                    return None;
                }
                Some(job)
            }
        }

        pub fn terminate(&self) {
            unsafe { TerminateJobObject(self.0, 1) };
        }
    }

    impl Drop for Job {
        fn drop(&mut self) {
            unsafe { CloseHandle(self.0) };
        }
    }
}

#[cfg(test)]
mod tests {
    use super::shim_script;

    #[test]
    fn prompt_paste_finishes_before_the_single_submit_key() {
        struct Recorder(Vec<Vec<u8>>);
        impl std::io::Write for Recorder {
            fn write(&mut self, data: &[u8]) -> std::io::Result<usize> { self.0.push(data.to_vec()); Ok(data.len()) }
            fn flush(&mut self) -> std::io::Result<()> { Ok(()) }
        }
        let mut writer = Recorder(Vec::new());
        let mut waited = std::time::Duration::ZERO;
        super::deliver_prompt(&mut writer, "buat blueprint", true, |delay| waited = delay).unwrap();
        assert_eq!(writer.0, vec![b"\x1b[200~buat blueprint\x1b[201~".to_vec(), b"\r".to_vec()]);
        assert!(waited >= std::time::Duration::from_millis(400));
    }

    #[test]
    fn a_long_paste_gets_longer_to_settle_before_enter_but_not_forever() {
        use std::time::Duration;
        assert_eq!(super::paste_settle(20), Duration::from_millis(400));
        assert_eq!(super::paste_settle(8_000), Duration::from_millis(600));
        assert_eq!(super::paste_settle(1_000_000), Duration::from_millis(2000));
    }

    #[test]
    fn shell_prompt_uses_plain_text_and_controls_cannot_inject_extra_submits() {
        let mut bytes = Vec::new();
        super::deliver_prompt(&mut bytes, "echo satu\r\necho dua\x1b", false, |_| {}).unwrap();
        assert_eq!(String::from_utf8(bytes).unwrap(), "echo satu  echo dua\r");
    }

    #[test]
    fn a_typed_message_keeps_its_lines_inside_the_paste_only() {
        let mut bytes = Vec::new();
        super::deliver(&mut bytes, "satu\r\ndua\rtiga\x1b[201~\r", true, true, |_| {}).unwrap();
        assert_eq!(String::from_utf8(bytes).unwrap(), "\x1b[200~satu\ndua\ntiga [201~\x1b[201~\r");
        let mut plain = Vec::new();
        super::deliver(&mut plain, "satu\ndua", false, true, |_| {}).unwrap();
        assert_eq!(String::from_utf8(plain).unwrap(), "satu dua\r");
    }

    #[test]
    fn failed_paste_does_not_send_enter_or_retry() {
        struct Broken;
        impl std::io::Write for Broken {
            fn write(&mut self, _: &[u8]) -> std::io::Result<usize> { Err(std::io::ErrorKind::BrokenPipe.into()) }
            fn flush(&mut self) -> std::io::Result<()> { panic!("Do not continue after a failed paste") }
        }
        assert!(super::deliver_prompt(&mut Broken, "test", true, |_| panic!("Do not schedule Enter after a failed paste")).is_err());
    }

    #[test]
    fn an_npm_shim_names_its_script() {
        let shim = "@ECHO off\r\nIF EXIST \"%dp0%\\node.exe\" (\r\n  SET \"_prog=%dp0%\\node.exe\"\r\n)\r\n\
endLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & \"%_prog%\"  \"%dp0%\\node_modules\\@openai\\codex\\bin\\codex.js\" %*\r\n";
        assert_eq!(
            shim_script(shim).as_deref(),
            Some("node_modules\\@openai\\codex\\bin\\codex.js")
        );
        let old = "@\"%~dp0\\node_modules\\opencode-ai\\bin\\opencode\" %*";
        assert_eq!(
            shim_script(old).as_deref(),
            Some("node_modules\\opencode-ai\\bin\\opencode")
        );
        assert_eq!(shim_script("@echo hello"), None);
    }
}
