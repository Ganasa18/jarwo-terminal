//! `jarwo-terminal-hook uji <folder> -- <command>`: runs a feature test the
//! agent started in its own shell, under its CLI's own permissions, and keeps
//! the proof in the folder Jarwo gave (`.jarwo/uji/<id>`, MCP tool uji_fitur):
//!
//!   start.json   the command, its folder, commit and branch
//!   log.txt      everything it printed (also passed on to the agent)
//!   steps.jsonl  each check it reported, with when: `PASS | name | detail`,
//!                `FAIL | name`, and what test runners print (✔ ✖ ok, not ok)
//!   exit.json    its exit code, or that the owner stopped it
//!   alive        touched while it runs; `stop` appears when the owner stops it
//!
//! The command finds the folder in JARWO_UJI_DIR and saves its screenshots
//! there. With two or more and no video of its own, ffmpeg makes one from them.

use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::mpsc::{channel, RecvTimeoutError};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use serde_json::{json, Value};

const MAX_LOG: usize = 20 * 1024 * 1024;
/// What is still in the pipe once the command ended (a server it left behind keeps it open).
const DRAIN: Duration = Duration::from_secs(2);
const VIDEO_LIMIT: Duration = Duration::from_secs(90);
const GRACE: Duration = Duration::from_secs(8);
pub const VIDEO: &str = "video-jarwo.mp4";

/// The process's exit code: the command's own.
pub fn run(args: &[String]) -> i32 {
    match start(args) {
        Ok(code) => code,
        Err(e) => {
            eprintln!("jarwo uji: {e}");
            2
        }
    }
}

fn now() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or_default()
}

fn start(args: &[String]) -> Result<i32, String> {
    let [dir, dash, words @ ..] = args else { return Err("usage: uji <folder> -- <command>".into()) };
    if dash != "--" || words.is_empty() {
        return Err("usage: uji <folder> -- <command>".into());
    }
    let dir = run_dir(dir)?;
    if dir.join("start.json").exists() {
        return Err("this run was already used; call uji_fitur mulai again for a new one".into());
    }
    let line = command_line(words);
    let cwd = std::env::current_dir().map_err(|e| e.to_string())?;
    let git = |a: &[&str]| {
        let out = Command::new("git").args(a).current_dir(&cwd).stderr(Stdio::null()).output().ok()?;
        out.status.success().then(|| String::from_utf8_lossy(&out.stdout).trim().to_string())
    };
    let begun = Instant::now();
    let started = now();
    save(&dir.join("start.json"), &json!({
        "command": line, "cwd": cwd.to_string_lossy(), "started": started,
        "commit": git(&["rev-parse", "--short", "HEAD"]).unwrap_or_default(),
        "branch": git(&["branch", "--show-current"]).unwrap_or_default(),
        "dirty": git(&["status", "--porcelain", "-uno"]).is_some_and(|s| !s.is_empty()),
    }))?;

    let (mut reader, writer) = std::io::pipe().map_err(|e| e.to_string())?;
    let mut cmd = shell(&line);
    cmd.env("JARWO_UJI_DIR", &dir).stdin(Stdio::null());
    cmd.stdout(writer.try_clone().map_err(|e| e.to_string())?).stderr(writer);
    let spawned = cmd.spawn();
    // The command holds the pipe's writing ends; ours would keep it open.
    drop(cmd);
    let mut child = match spawned {
        Ok(c) => c,
        Err(e) => {
            save(&dir.join("exit.json"), &json!({ "code": Value::Null, "ended": now(), "error": e.to_string() }))?;
            return Err(e.to_string());
        }
    };

    let (tx, rx) = channel::<Vec<u8>>();
    std::thread::spawn(move || {
        let mut chunk = [0u8; 16 * 1024];
        while let Ok(n @ 1..) = reader.read(&mut chunk) {
            if tx.send(chunk[..n].to_vec()).is_err() {
                break;
            }
        }
    });
    let mut out = Output::new(&dir, begun)?;
    let (mut stopped, mut beat) = (false, None::<Instant>);
    let mut ended: Option<(Option<i32>, Instant)> = None;
    let mut deadline: Option<Instant> = None;
    loop {
        match rx.recv_timeout(Duration::from_millis(200)) {
            Ok(bytes) => out.take(&bytes),
            Err(RecvTimeoutError::Timeout) => {}
            // Every end of the pipe is closed: only the exit code is missing.
            Err(RecvTimeoutError::Disconnected) => std::thread::sleep(Duration::from_millis(50)),
        }
        if beat.is_none_or(|b| b.elapsed() > Duration::from_secs(2)) {
            touch(&dir);
            beat = Some(Instant::now());
        }
        if !stopped && dir.join("stop").exists() {
            stopped = true;
            // A runner that said it ends by itself gets a moment to report and tidy up.
            deadline = Some(Instant::now() + if dir.join("rapi").exists() { GRACE } else { Duration::ZERO });
        }
        if ended.is_none() && deadline.is_some_and(|d| Instant::now() >= d) {
            deadline = None;
            kill(&mut child);
        }
        match &ended {
            None => {
                if let Ok(Some(status)) = child.try_wait() {
                    ended = Some((status.code(), Instant::now()));
                }
            }
            Some((_, at)) => {
                if at.elapsed() > DRAIN || matches!(rx.try_recv().map(|b| out.take(&b)), Err(std::sync::mpsc::TryRecvError::Disconnected)) {
                    break;
                }
            }
        }
    }
    out.finish();
    let code = ended.and_then(|(code, _)| code);
    let at = now();
    if !stopped {
        video(&dir, started, at);
    }
    save(&dir.join("exit.json"), &json!({ "code": code, "ended": at, "stopped": stopped }))?;
    let _ = std::fs::remove_file(dir.join("alive"));
    if stopped {
        eprintln!("jarwo uji: the owner stopped this test in Jarwo Terminal. Do not start it again unless they ask.");
    }
    Ok(code.unwrap_or(1))
}

/// Says that it still runs. With something in it: Windows leaves the time of an
/// empty file alone when nothing is written to it again.
fn touch(dir: &Path) {
    let _ = std::fs::write(dir.join("alive"), "1");
}

/// Only a folder Jarwo made: `.jarwo/uji/<id>` with its run.json.
fn run_dir(given: &str) -> Result<PathBuf, String> {
    let dir = std::path::absolute(given).map_err(|e| e.to_string())?;
    let above = |n: usize| dir.ancestors().nth(n).and_then(Path::file_name).and_then(|s| s.to_str());
    if above(1) != Some("uji") || above(2) != Some(".jarwo") || !dir.join("run.json").is_file() {
        return Err(format!("{given} is not a test folder from uji_fitur"));
    }
    Ok(dir)
}

fn save(path: &Path, v: &Value) -> Result<(), String> {
    std::fs::write(path, v.to_string()).map_err(|e| format!("{}: {e}", path.display()))
}

/// The words the agent's shell handed over as one line again; one word is a line already.
fn command_line(words: &[String]) -> String {
    if let [line] = words {
        return line.clone();
    }
    let quoted = |w: &String| {
        if !w.is_empty() && !w.contains(|c: char| c.is_whitespace() || "&|<>^()\"';*$`".contains(c)) {
            return w.clone();
        }
        if cfg!(windows) { format!("\"{}\"", w.replace('"', "\\\"")) } else { format!("'{}'", w.replace('\'', "'\\''")) }
    };
    words.iter().map(quoted).collect::<Vec<_>>().join(" ")
}

#[cfg(windows)]
fn shell(line: &str) -> Command {
    use std::os::windows::process::CommandExt;
    let mut cmd = Command::new("cmd.exe");
    // npm and npx are .cmd files: only cmd runs them by name.
    cmd.raw_arg("/D /S /C ").raw_arg(format!("\"{line}\""));
    cmd
}

#[cfg(not(windows))]
fn shell(line: &str) -> Command {
    let mut cmd = Command::new("sh");
    cmd.arg("-c").arg(line);
    cmd
}

/// With everything it started.
fn kill(child: &mut Child) {
    #[cfg(windows)]
    let _ = Command::new("taskkill").args(["/T", "/F", "/PID", &child.id().to_string()]).stdout(Stdio::null()).stderr(Stdio::null()).status();
    let _ = child.kill();
}

/// What the command prints: passed on, logged, and read for its checks.
struct Output {
    log: std::fs::File,
    steps: std::fs::File,
    logged: usize,
    line: Vec<u8>,
    begun: Instant,
    /// Runners list their failures again at the end.
    failed: Vec<String>,
}

impl Output {
    fn new(dir: &Path, begun: Instant) -> Result<Self, String> {
        let open = |name: &str| std::fs::OpenOptions::new().create(true).append(true).open(dir.join(name)).map_err(|e| e.to_string());
        Ok(Self { log: open("log.txt")?, steps: open("steps.jsonl")?, logged: 0, line: Vec::new(), begun, failed: Vec::new() })
    }

    fn take(&mut self, bytes: &[u8]) {
        // An agent that no longer listens does not end the test. Our own tests stay
        // quiet: their made-up failures would be read as real ones.
        if !cfg!(test) {
            let mut out = std::io::stdout();
            let _ = out.write_all(bytes).and_then(|_| out.flush());
        }
        if self.logged < MAX_LOG {
            let _ = self.log.write_all(bytes);
            self.logged += bytes.len();
        }
        for b in bytes {
            match b {
                b'\n' | b'\r' => self.finish(),
                _ if self.line.len() < 4096 => self.line.push(*b),
                _ => {}
            }
        }
    }

    fn finish(&mut self) {
        let line = std::mem::take(&mut self.line);
        let Some((ok, name, detail)) = step(&String::from_utf8_lossy(&line)) else { return };
        if !ok {
            if self.failed.contains(&name) {
                return;
            }
            self.failed.push(name.clone());
        }
        let at = self.begun.elapsed().as_millis() as u64;
        let _ = writeln!(self.steps, "{}", json!({ "name": name, "ok": ok, "detail": detail, "at": at }));
    }
}

/// The line without its colours.
fn plain(line: &str) -> String {
    let mut out = String::new();
    let mut chars = line.chars();
    while let Some(c) = chars.next() {
        if c == '\u{1b}' {
            if chars.next() == Some('[') {
                for c in chars.by_ref() {
                    if ('@'..='~').contains(&c) {
                        break;
                    }
                }
            }
        } else {
            out.push(c);
        }
    }
    out.trim().to_string()
}

/// "name (12.3ms)" and "name 12ms" → "name": the time is ours.
fn untimed(name: &str) -> &str {
    let name = name.trim();
    let Some((head, last)) = name.rsplit_once(' ') else { return name };
    let t = last.trim_start_matches('(').trim_end_matches(')');
    let number = t.strip_suffix("ms").or_else(|| t.strip_suffix('s')).unwrap_or("");
    if !number.is_empty() && number.chars().all(|c| c.is_ascii_digit() || c == '.') { head.trim() } else { name }
}

/// A check the line reports: whether it passed, its name, what it says besides.
fn step(line: &str) -> Option<(bool, String, String)> {
    let line = plain(line);
    let named = |ok: bool, name: &str, detail: &str| {
        let name = untimed(name);
        // "✖ failing tests:" is a heading.
        (!name.is_empty() && !name.ends_with(':')).then(|| (ok, name.chars().take(200).collect(), detail.trim().chars().take(400).collect()))
    };
    for (word, ok) in [("PASS", true), ("FAIL", false)] {
        if let Some(rest) = line.strip_prefix(word).and_then(|r| r.trim_start().strip_prefix('|')) {
            let (name, detail) = rest.split_once('|').unwrap_or((rest, ""));
            return named(ok, name, detail);
        }
    }
    for (mark, ok) in [("✔ ", true), ("✓ ", true), ("√ ", true), ("✖ ", false), ("✗ ", false), ("✘ ", false), ("× ", false)] {
        if let Some(name) = line.strip_prefix(mark) {
            return named(ok, name, "");
        }
    }
    // TAP: "ok 3 - name".
    for (word, ok) in [("ok ", true), ("not ok ", false)] {
        if let Some((n, name)) = line.strip_prefix(word).and_then(|r| r.split_once(" - ")) {
            return n.chars().all(|c| c.is_ascii_digit()).then(|| named(ok, name, "")).flatten();
        }
    }
    // cargo --nocapture prints a test's name without a line break: its first check
    // stands on the same line, "test module::name ... PASS | check".
    let rest = line.strip_prefix("test ")?;
    if let Some((_, said)) = rest.split_once(" ... ").filter(|(_, r)| r.starts_with("PASS") || r.starts_with("FAIL |")) {
        return step(said);
    }
    // cargo: "test module::name ... ok".
    let (name, result) = rest.rsplit_once(" ... ")?;
    match result {
        "ok" => named(true, name, ""),
        "FAILED" => named(false, name, ""),
        _ => None,
    }
}

/// The run's screenshots, each shown until the next was taken, as one video.
fn video(dir: &Path, started: u64, ended: u64) -> Option<()> {
    let mut pictures: Vec<(u64, String)> = Vec::new();
    for e in std::fs::read_dir(dir).ok()?.flatten() {
        let name = e.file_name().into_string().ok()?;
        match Path::new(&name).extension().and_then(|x| x.to_str()).unwrap_or_default().to_lowercase().as_str() {
            "mp4" | "webm" => return None,
            "png" | "jpg" | "jpeg" if !name.contains('\'') => {
                let at = e.metadata().ok()?.modified().ok()?.duration_since(UNIX_EPOCH).ok()?.as_millis() as u64;
                pictures.push((at.saturating_sub(started), name));
            }
            _ => {}
        }
    }
    if pictures.len() < 2 {
        return None;
    }
    pictures.sort();
    let list = dir.join("frames.txt");
    std::fs::write(&list, frames(&pictures, ended.saturating_sub(started))).ok()?;
    // Still pictures: a long run needs no more frames than this.
    let rate = if ended.saturating_sub(started) > 300_000 { "2" } else { "10" };
    let (w, h) = png_size(&dir.join(&pictures[0].1)).unwrap_or((1440, 900));
    let fit = format!("scale={w}:{h}:force_original_aspect_ratio=decrease,pad={w}:{h}:(ow-iw)/2:(oh-ih)/2:color=0x0a0a0c,setsar=1,format=yuv420p");
    let mut cmd = Command::new("ffmpeg");
    cmd.args(["-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", "frames.txt", "-vf", &fit,
        "-r", rate, "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-movflags", "+faststart", VIDEO]);
    let done = cmd.current_dir(dir).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).spawn().ok().and_then(|mut c| {
        let begun = Instant::now();
        while begun.elapsed() < VIDEO_LIMIT {
            if let Ok(Some(status)) = c.try_wait() {
                return Some(status.success());
            }
            touch(dir);
            std::thread::sleep(Duration::from_millis(100));
        }
        let _ = c.kill().and_then(|_| c.wait());
        None
    });
    let _ = std::fs::remove_file(list);
    if done != Some(true) {
        let _ = std::fs::remove_file(dir.join(VIDEO));
    }
    Some(())
}

/// The first picture's size, at most 1920 wide or high and even: the video takes it over.
fn png_size(path: &Path) -> Option<(u32, u32)> {
    let mut head = [0u8; 24];
    std::fs::File::open(path).ok()?.read_exact(&mut head).ok()?;
    let at = |i: usize| u32::from_be_bytes([head[i], head[i + 1], head[i + 2], head[i + 3]]);
    let (w, h) = (at(16), at(20));
    if &head[12..16] != b"IHDR" || w < 2 || h < 2 {
        return None;
    }
    let scale = (1920.0 / f64::from(w.max(h))).min(1.0);
    let even = |n: u32| ((f64::from(n) * scale) as u32).max(2) / 2 * 2;
    Some((even(w), even(h)))
}

/// ffmpeg's concat list. The first picture stands from the start, so a check's time is the video's.
fn frames(pictures: &[(u64, String)], total: u64) -> String {
    let mut text = String::from("ffconcat version 1.0\n");
    for (i, (at, name)) in pictures.iter().enumerate() {
        let from = if i == 0 { 0 } else { *at };
        let to = pictures.get(i + 1).map_or(total.max(at + 1000), |n| n.0);
        text.push_str(&format!("file '{name}'\nduration {:.3}\n", to.saturating_sub(from).max(40) as f64 / 1000.0));
    }
    // concat drops the last duration unless its file is named again.
    if let Some((_, name)) = pictures.last() {
        text.push_str(&format!("file '{name}'\n"));
    }
    text
}

#[cfg(test)]
mod tests {
    use super::*;

    fn folder(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("jt-uji-{}-{name}", std::process::id())).join(".jarwo").join("uji").join("r1");
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("run.json"), "{}").unwrap();
        dir
    }

    fn args(dir: &Path, words: &[&str]) -> Vec<String> {
        [dir.to_str().unwrap(), "--"].iter().chain(words).map(|s| s.to_string()).collect()
    }

    #[test]
    fn checks_are_read_from_what_runners_print() {
        let s = |l: &str| step(l).map(|(ok, name, detail)| (ok, name, detail));
        assert_eq!(s("PASS | Card shows | 3 options"), Some((true, "Card shows".into(), "3 options".into())));
        assert_eq!(s("FAIL | Card shows"), Some((false, "Card shows".into(), String::new())));
        assert_eq!(s("  \u{1b}[32m✔ adds up (1.42ms)\u{1b}[39m"), Some((true, "adds up".into(), String::new())));
        assert_eq!(s("✖ adds up 12ms").map(|x| x.1), Some("adds up".into()));
        assert_eq!(s("not ok 2 - adds up").map(|x| x.0), Some(false));
        assert_eq!(s("test a::b ... ok"), Some((true, "a::b".into(), String::new())));
        assert_eq!(s("test a::b ... FAILED").map(|x| x.0), Some(false));
        assert_eq!(s("test a::b ... PASS | Covered | asked ... first"), Some((true, "Covered".into(), "asked ... first".into())));
        assert_eq!(s("test a::b ... FAIL | Covered"), Some((false, "Covered".into(), String::new())));
        for other in ["✖ failing tests:", "test a::b ... ignored", "PASSED 3", "ok then", "tests 3", ""] {
            assert_eq!(s(other), None, "{other}");
        }
    }

    #[test]
    fn words_become_one_line_again() {
        let w = |l: &[&str]| command_line(&l.iter().map(|s| s.to_string()).collect::<Vec<_>>());
        assert_eq!(w(&["npm test && echo ok"]), "npm test && echo ok");
        assert_eq!(w(&["npx", "tsx", "x.mts"]), "npx tsx x.mts");
        #[cfg(windows)]
        assert_eq!(w(&["node", "my file.js", "a&b"]), "node \"my file.js\" \"a&b\"");
    }

    #[test]
    fn a_picture_stands_until_the_next_one() {
        let list = frames(&[(1000, "a.png".into()), (3000, "b.png".into())], 5000);
        assert!(list.contains("file 'a.png'\nduration 3.000\nfile 'b.png'\nduration 2.000\nfile 'b.png'"), "{list}");
    }

    #[test]
    fn a_video_takes_the_pictures_size() {
        let path = std::env::temp_dir().join(format!("jt-uji-size-{}.png", std::process::id()));
        let png = |w: u32, h: u32| [b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR".as_slice(), &w.to_be_bytes(), &h.to_be_bytes()].concat();
        std::fs::write(&path, png(1441, 820)).unwrap();
        assert_eq!(png_size(&path), Some((1440, 820)));
        std::fs::write(&path, png(1080, 3840)).unwrap();
        assert_eq!(png_size(&path), Some((540, 1920)));
        std::fs::write(&path, "not a picture, only some words").unwrap();
        assert_eq!(png_size(&path), None);
        std::fs::remove_file(path).unwrap();
    }

    #[test]
    fn only_a_folder_from_jarwo_is_written_to() {
        let other = std::env::temp_dir();
        assert_eq!(run(&args(&other, &["echo", "x"])), 2);
        assert!(!other.join("start.json").exists());
    }

    #[test]
    fn a_run_leaves_its_command_output_checks_and_code() {
        let dir = folder("run");
        assert_eq!(run(&args(&dir, &["echo PASS ^| one& echo FAIL ^| two& echo FAIL ^| two& exit 3"])), 3);
        let read = |n: &str| std::fs::read_to_string(dir.join(n)).unwrap();
        assert_eq!(read("steps.jsonl").lines().count(), 2, "{}", read("steps.jsonl"));
        assert!(read("log.txt").contains("PASS | one"));
        let v: Value = serde_json::from_str(&read("exit.json")).unwrap();
        assert_eq!((&v["code"], &v["stopped"]), (&json!(3), &json!(false)));
        assert!(!dir.join("alive").exists());
        assert_eq!(run(&args(&dir, &["echo again"])), 2, "one folder, one run");
        std::fs::remove_dir_all(dir.ancestors().nth(3).unwrap()).unwrap();
    }

    #[test]
    fn a_quiet_run_stays_alive() {
        let dir = folder("alive");
        let time = || std::fs::metadata(dir.join("alive")).unwrap().modified().unwrap();
        touch(&dir);
        let first = time();
        std::thread::sleep(Duration::from_millis(60));
        touch(&dir);
        assert!(time() > first);
        std::fs::remove_dir_all(dir.ancestors().nth(3).unwrap()).unwrap();
    }

    #[test]
    fn the_owner_stops_a_run() {
        let dir = folder("stop");
        std::fs::write(dir.join("stop"), "").unwrap();
        let begun = Instant::now();
        assert_ne!(run(&args(&dir, &["ping -n 30 127.0.0.1"])), 0);
        assert!(begun.elapsed() < Duration::from_secs(15));
        assert!(std::fs::read_to_string(dir.join("exit.json")).unwrap().contains("\"stopped\":true"));
        std::fs::remove_dir_all(dir.ancestors().nth(3).unwrap()).unwrap();
    }
}
