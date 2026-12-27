//! HyperFrames, the renderer: one pinned version in Jarwo's own folder with
//! its own browser, cache and settings. Nothing outside this module knows its
//! commands, so another renderer can take its place.
//!
//! A render has no network. HyperFrames' own switch only closes private
//! addresses, a page could still send what it reads to a public one. So every
//! address is named private (`PRODUCER_NON_PUBLIC_CIDRS`), and guard.mjs
//! closes what the renderer fetches by itself. Its usage data is off, and it
//! gets none of the owner's environment but what a program needs to start.

mod guide;
mod probe;
mod process;

use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::Duration;

use serde::Serialize;
use serde_json::Value;

use crate::domains::agent::host::find_on_path;
use crate::infra::{platform, shell};
use process::{Done, End};

pub use guide::topics;
pub use probe::Probe;

pub const VERSION: &str = "0.10.70";
const PACKAGE: &str = include_str!("package.json");
const LOCK: &str = include_str!("package-lock.json");
const GUARD: &str = include_str!("guard.mjs");
/// Written last: an install that was cut off does not count.
const DONE: &str = "installed.json";
const RENDER_LIMIT: Duration = Duration::from_secs(45 * 60);
/// Each one is a browser of its own (about 300 MB): the PC stays usable.
const WORKERS: &str = "2";
const KEEP_ENV: [&str; 16] = [
    "PATH", "SYSTEMROOT", "SYSTEMDRIVE", "WINDIR", "COMSPEC", "PATHEXT", "PROGRAMDATA", "PROGRAMFILES", "PROGRAMFILES(X86)", "NUMBER_OF_PROCESSORS", "PROCESSOR_ARCHITECTURE", "OS", "LANG", "LC_ALL", "HOME", "USERPROFILE",
];

static INSTALLING: AtomicBool = AtomicBool::new(false);
static INSTALL_ERROR: Mutex<String> = Mutex::new(String::new());

pub struct Engine {
    dir: PathBuf,
}

#[derive(Serialize)]
pub struct Status {
    pub version: &'static str,
    pub installed: bool,
    pub installing: bool,
    /// Why it cannot render, for the owner; empty when it can.
    pub problem: String,
}

/// What to render, already checked by intake.
pub struct Job<'a> {
    pub composition: &'a Path,
    /// A new file; its folder exists.
    pub out: &'a Path,
    pub fps: u32,
    pub draft: bool,
}

pub enum Rendered {
    Done(Probe),
    Stopped,
}

impl Engine {
    pub fn here() -> Engine {
        Engine { dir: platform::state_dir().join("hyperframes").join(VERSION) }
    }

    fn installed(&self) -> bool {
        self.dir.join(DONE).is_file() && self.dir.join("node_modules/hyperframes/bin/hyperframes.mjs").is_file()
    }

    pub fn status(&self) -> Status {
        let installing = INSTALLING.load(Ordering::SeqCst);
        let failed = INSTALL_ERROR.lock().unwrap().clone();
        let missing = missing_tools();
        let problem = if !missing.is_empty() {
            format!("Belum terpasang di PC ini: {}.", missing.join(", "))
        } else if installing {
            "HyperFrames sedang dipasang.".into()
        } else if !self.installed() {
            if failed.is_empty() { "HyperFrames belum dipasang.".into() } else { failed }
        } else {
            String::new()
        };
        Status { version: VERSION, installed: self.installed(), installing, problem }
    }

    /// Off in the background; `status` tells how it goes. Asked by the owner only.
    pub fn install(self) -> Result<(), String> {
        let missing = missing_tools();
        if !missing.is_empty() {
            return Err(format!("Belum terpasang di PC ini: {}.", missing.join(", ")));
        }
        if INSTALLING.swap(true, Ordering::SeqCst) {
            return Ok(());
        }
        INSTALL_ERROR.lock().unwrap().clear();
        std::thread::spawn(move || {
            if let Err(e) = self.fetch() {
                tracing::warn!("HyperFrames: {e}");
                *INSTALL_ERROR.lock().unwrap() = format!("HyperFrames tidak berhasil dipasang: {e}");
            }
            INSTALLING.store(false, Ordering::SeqCst);
        });
        Ok(())
    }

    /// Taken off this PC; the videos stay. It can be installed again at any time.
    pub fn remove(&self) -> Result<(), String> {
        if INSTALLING.load(Ordering::SeqCst) {
            return Err("HyperFrames sedang dipasang. Tunggu sampai selesai.".into());
        }
        INSTALL_ERROR.lock().unwrap().clear();
        // First what says it is installed: half a folder is not one that works.
        let _ = std::fs::remove_file(self.dir.join(DONE));
        match std::fs::remove_dir_all(&self.dir) {
            Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(format!("Sebagian berkas HyperFrames belum terhapus: {e}")),
            _ => Ok(()),
        }
    }

    /// The newest version npm has. Jarwo moves to it with an update of its own:
    /// the lock file, the guides and the network guard belong to one version.
    pub fn latest() -> Result<String, String> {
        let said = shell::run(&std::env::temp_dir(), "npm view hyperframes version", Duration::from_secs(60))?;
        let version = said.output.trim();
        if said.code != Some(0) || version.is_empty() || version.len() > 30 || !version.chars().all(|c| c.is_ascii_alphanumeric() || ".-".contains(c)) {
            return Err("Versi terbaru tidak bisa diperiksa. Periksa koneksi internet.".into());
        }
        Ok(version.to_string())
    }

    /// Exactly the packages of our lock file, none of their scripts, then the browser it renders with.
    fn fetch(&self) -> Result<(), String> {
        std::fs::create_dir_all(&self.dir).map_err(|e| e.to_string())?;
        let _ = std::fs::remove_file(self.dir.join(DONE));
        for (name, text) in [("package.json", PACKAGE), ("package-lock.json", LOCK)] {
            std::fs::write(self.dir.join(name), text).map_err(|e| e.to_string())?;
        }
        let npm = shell::run(&self.dir, "npm ci --ignore-scripts --no-audit --no-fund", Duration::from_secs(900))?;
        if npm.code != Some(0) {
            return Err(tail(&npm.output));
        }
        let browser = self.run(&["browser", "ensure"], &self.dir, true, Duration::from_secs(900), &AtomicBool::new(false))?;
        if browser.end != End::Code(0) {
            return Err(tail(&(browser.out + &browser.log.join("\n"))));
        }
        let doctor = self.doctor()?;
        std::fs::write(self.dir.join(DONE), doctor.to_string()).map_err(|e| e.to_string())?;
        self.drop_older();
        Ok(())
    }

    /// The versions an earlier Jarwo used, beside this one: folders named like a version.
    fn drop_older(&self) {
        let Some(home) = self.dir.parent() else { return };
        for e in std::fs::read_dir(home).into_iter().flatten().flatten() {
            let name = e.file_name().to_string_lossy().into_owned();
            let version = name.split('.').count() == 3 && name.split('.').all(|n| !n.is_empty() && n.chars().all(|c| c.is_ascii_digit()));
            if version && e.path() != self.dir && e.path().join("package-lock.json").is_file() {
                let _ = std::fs::remove_dir_all(e.path());
            }
        }
    }

    /// Its own examination of this PC; an error when it says it cannot render.
    fn doctor(&self) -> Result<Value, String> {
        let done = self.run(&["doctor", "--json"], &self.dir, false, Duration::from_secs(120), &AtomicBool::new(false))?;
        let v: Value = serde_json::from_str(&done.out).map_err(|_| "Pemeriksaan HyperFrames tidak terbaca.".to_string())?;
        if v["renderReady"] == true {
            return Ok(v);
        }
        let bad: Vec<&str> = v["checks"].as_array().into_iter().flatten().filter(|c| c["ok"] != true && c["optional"] != true).filter_map(|c| c["name"].as_str()).collect();
        Err(format!("HyperFrames belum siap merender di PC ini: {}", if bad.is_empty() { "alasannya tidak disebutkan".into() } else { bad.join(", ") }))
    }

    fn run(&self, args: &[&str], cwd: &Path, online: bool, limit: Duration, stop: &AtomicBool) -> Result<Done, String> {
        let node = find_on_path("node").ok_or("Node.js belum terpasang di PC ini.")?;
        let temp = self.dir.join("tmp").join(crate::domains::session::launch::new_id());
        std::fs::create_dir_all(&temp).map_err(|e| e.to_string())?;
        let mut cmd = Command::new(node);
        cmd.env_clear().envs(KEEP_ENV.iter().filter_map(|k| std::env::var_os(k).map(|v| (*k, v))));
        cmd.envs(["TEMP", "TMP", "TMPDIR"].map(|k| (k, &temp)));
        cmd.env("LOCALAPPDATA", self.dir.join("config")).env("APPDATA", self.dir.join("config"));
        cmd.env("HYPERFRAMES_CACHE_DIR", self.dir.join("cache")).env("HYPERFRAMES_CONFIG_DIR", self.dir.join("config")).env("HYPERFRAMES_EXTRACT_CACHE_DIR", temp.join("frames"));
        for off in ["HYPERFRAMES_NO_TELEMETRY", "DO_NOT_TRACK", "HYPERFRAMES_NO_UPDATE_CHECK", "HYPERFRAMES_SKIP_SKILLS", "HYPERFRAMES_NO_WARM_CHECK"] {
            cmd.env(off, "1");
        }
        // Jarwo has its own queue (render.rs); its own would make a render wait unseen for one started elsewhere.
        cmd.env("HYPERFRAMES_RENDER_LOCK", "off");
        if !online {
            let guard = self.dir.join("guard.mjs");
            std::fs::write(&guard, GUARD).map_err(|e| e.to_string())?;
            cmd.env("PRODUCER_RESTRICT_PAGE_NETWORK", "true").env("PRODUCER_NON_PUBLIC_CIDRS", "0.0.0.0/0,::/0");
            cmd.env("NODE_OPTIONS", format!("--import={}", file_url(&guard)));
        }
        cmd.arg(self.dir.join("node_modules/hyperframes/bin/hyperframes.mjs")).args(args).current_dir(cwd);
        let done = process::run(cmd, limit, stop);
        // A browser that was just ended may hold a file for a moment.
        for _ in 0..20 {
            if std::fs::remove_dir_all(&temp).is_ok() || !temp.exists() { break; }
            std::thread::sleep(Duration::from_millis(100));
        }
        done
    }

    /// Render and read the file back. What a page could not load is a
    /// failure here, though HyperFrames itself would go on without it.
    pub fn render(&self, job: &Job, stop: &AtomicBool) -> Result<Rendered, String> {
        let problem = self.status().problem;
        if !problem.is_empty() {
            return Err(problem);
        }
        // One render at a time (render.rs): what is here was left by a Jarwo that closed.
        let _ = std::fs::remove_dir_all(self.dir.join("tmp"));
        let (dir, out, fps) = (job.composition.to_string_lossy(), job.out.to_string_lossy(), job.fps.to_string());
        let args = [
            "render", &dir, "-o", &out, "-f", &fps, "-q", if job.draft { "draft" } else { "delivery" }, "-w", WORKERS, "--format", "mp4", "--sdr", "--json", "--strict", "--no-best-effort", "--refuse-outside-files",
        ];
        let done = self.run(&args, &self.dir, false, RENDER_LIMIT, stop)?;
        match done.end {
            End::Stopped => return Ok(Rendered::Stopped),
            End::TimedOut => return Err(format!("Render dihentikan setelah {} menit.", RENDER_LIMIT.as_secs() / 60)),
            End::Code(code) => {
                if let Some(why) = refused(&done.log) {
                    return Err(why);
                }
                if code != 0 {
                    let said = done.log.iter().chain([&done.out]).find_map(|l| serde_json::from_str::<Value>(l).ok()?["error"]["message"].as_str().map(str::to_string));
                    return Err(tail(&said.unwrap_or_else(|| done.log.join("\n"))));
                }
            }
        }
        probe::probe(job.out).map(Rendered::Done)
    }
}

/// What the log says a composition tried and may not.
fn refused(log: &[String]) -> Option<String> {
    let hit = |what: &str| log.iter().find(|l| l.contains(what));
    if let Some(l) = hit("outside the project folder") {
        let src = l.split("\"src\":\"").nth(1).and_then(|s| s.split('"').next()).unwrap_or_default();
        return Some(format!("Komposisi memakai berkas di luar foldernya: {src}"));
    }
    if hit("invalid_parent_traversal").is_some() {
        return Some("Komposisi memakai berkas di luar foldernya. Salin berkasnya ke composition/assets.".into());
    }
    // The renderer asks Google for every font first and then takes its own: only
    // one it has not got is a failure.
    if let Some(l) = hit("No deterministic font mapping for: ") {
        let fonts = l.rsplit("for: ").next().unwrap_or_default().split(r"\x0a").next().unwrap_or_default();
        return Some(format!("Huruf {fonts} tidak ada di PC ini. Simpan berkas hurufnya di composition/assets dan sebut dengan @font-face, atau pakai Inter."));
    }
    if let Some(l) = log.iter().find(|l| l.contains("[jarwo] refused ") && !l.ends_with(" fonts.googleapis.com") && !l.ends_with(" fonts.gstatic.com")) {
        return Some(format!("Komposisi mencoba membuka internet ({}). Simpan berkasnya di composition/assets.", l.rsplit(' ').next().unwrap_or_default()));
    }
    hit("[CaptureProxy:REFUSED]").map(|_| "Komposisi mencoba membuka jaringan. Simpan berkasnya di composition/assets.".into())
}

fn missing_tools() -> Vec<&'static str> {
    [("node", "Node.js 22.19"), ("ffmpeg", "FFmpeg"), ("ffprobe", "FFprobe")].into_iter().filter(|(bin, _)| find_on_path(bin).is_none()).map(|(_, name)| name).collect()
}

/// The last lines that say something, short enough for a card.
fn tail(text: &str) -> String {
    let lines: Vec<&str> = text.lines().map(str::trim).filter(|l| !l.is_empty()).collect();
    let end = lines[lines.len().saturating_sub(6)..].join("\n");
    let skip = end.chars().count().saturating_sub(900);
    end.chars().skip(skip).collect()
}

/// NODE_OPTIONS splits on spaces, so the path goes in as a URL.
fn file_url(path: &Path) -> String {
    let mut url = String::from("file:///");
    for b in path.to_string_lossy().replace('\\', "/").trim_start_matches('/').bytes() {
        if b.is_ascii_alphanumeric() || b"/:._-~".contains(&b) { url.push(b as char) } else { url.push_str(&format!("%{b:02X}")) }
    }
    url
}

#[cfg(test)]
pub(super) mod tests;
