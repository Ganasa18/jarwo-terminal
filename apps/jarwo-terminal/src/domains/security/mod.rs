//! Optional, owner-configured Safe Anything observation. Never moves a card.
use crate::{helpers::time::now_ms, infra::platform};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    fs,
    io::{Read, Write},
    path::{Path, PathBuf},
    sync::Mutex,
    time::{Duration, Instant},
};

mod cli;
pub mod interactive;
mod snapshot;
#[cfg(test)]
mod tests;

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Mode {
    Off,
    Advisory,
    Enforce,
}

fn config() -> PathBuf {
    platform::config_dir().join("safe-anything.json")
}
#[cfg(test)]
thread_local! {pub(crate) static TEST_MODE:std::cell::Cell<Mode>=const {std::cell::Cell::new(Mode::Off)};}
#[cfg(test)]
pub fn mode() -> Result<Mode, String> {
    Ok(TEST_MODE.get())
}
#[cfg(not(test))]
pub fn mode() -> Result<Mode, String> {
    match fs::read(config()) {
        Ok(data) => serde_json::from_slice(&data).map_err(|_| "Invalid Safe Anything mode".into()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(Mode::Off),
        Err(_) => Err("Cannot read Safe Anything mode".into()),
    }
}
pub fn set(mode: Mode) -> Result<Mode, String> {
    static SAVE: Mutex<()> = Mutex::new(());
    let _guard = SAVE.lock().map_err(|_| "Settings busy")?;
    fs::create_dir_all(platform::config_dir()).map_err(|_| "Settings unavailable")?;
    platform::atomic_write(&config(), &serde_json::to_vec(&mode).unwrap(), "security")?;
    Ok(mode)
}

#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum Status {
    Complete,
    Threshold,
    Incomplete,
    Invalid,
    Missing,
    UntrustedVersion,
    Unsupported,
    AdvisoryUnavailable,
    Environment,
    Permission,
    Timeout,
    Cancelled,
    Stale,
    Limit,
    Busy,
    Budget,
}
impl From<std::io::Error> for Status {
    fn from(e: std::io::Error) -> Self {
        if e.kind() == std::io::ErrorKind::PermissionDenied {
            Self::Permission
        } else {
            Self::Environment
        }
    }
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, PartialOrd, Ord)]
#[serde(rename_all = "lowercase")]
pub enum Severity {
    Critical,
    High,
    Medium,
    Low,
}
#[derive(Debug, Clone, Serialize, PartialEq, Eq, PartialOrd, Ord)]
pub struct Finding {
    severity: Severity,
    rule: String,
    file: String,
    line: u64,
    #[serde(skip)]
    content: String,
    observed_before: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct Report {
    pub status: Status,
    pub code: Option<i32>,
    version: &'static str,
    pub revision: String,
    pub findings: Vec<Finding>,
    duplicates: usize,
    files: usize,
    elapsed_ms: u64,
    at: u64,
    reused: bool,
    #[serde(skip)]
    scope: PathBuf,
}
impl Report {
    pub fn new(status: Status) -> Self {
        Self {
            status,
            version: "1.2.1",
            code: None,
            revision: String::new(),
            findings: vec![],
            duplicates: 0,
            files: 0,
            elapsed_ms: 0,
            at: now_ms(),
            reused: false,
            scope: PathBuf::new(),
        }
    }
    pub fn complete(&self) -> bool {
        matches!(self.status, Status::Complete | Status::Threshold)
    }
    pub fn summary(&self) -> String {
        let mut s = format!(
            "Safe Anything {} offline · {:?} · {} unverified · {} · {}",
            self.version,
            self.status,
            self.findings.len(),
            &self.revision[..self.revision.len().min(16)],
            self.at
        );
        for f in self.findings.iter().take(5) {
            s.push_str(&format!(
                "\n{:?} {} #{}:{}{}",
                f.severity,
                f.rule,
                &f.file[..12],
                f.line,
                if f.observed_before {
                    " (seen before)"
                } else {
                    ""
                }
            ));
        }
        if !self.complete() {
            s.push_str("\nVerification incomplete. Check scanner setup and scope.")
        } else if !self.findings.is_empty() {
            s.push_str("\nReview controls and impact before acting.")
        }
        s
    }
}

fn hex(data: &[u8]) -> String {
    format!("{:x}", Sha256::digest(data))
}
struct Budget<'a> {
    until: Instant,
    cancel: &'a dyn Fn() -> bool,
}
impl Budget<'_> {
    fn check(&self) -> Result<(), Status> {
        if (self.cancel)() {
            Err(Status::Cancelled)
        } else if Instant::now() >= self.until {
            Err(Status::Timeout)
        } else {
            Ok(())
        }
    }
}

// Serialise only scans of the same project. Never queue behind another board
// while holding the pipeline lock. Only sanitized observations are cached.
static CACHE: Mutex<Vec<Report>> = Mutex::new(Vec::new());
static RUNNING: Mutex<Vec<PathBuf>> = Mutex::new(Vec::new());
struct Running(PathBuf);
impl Drop for Running {
    fn drop(&mut self) {
        if let Ok(mut active) = RUNNING.lock() {
            active.retain(|p| p != &self.0);
        }
    }
}

pub fn matches_input(root: &Path, revision: &str) -> bool {
    let budget = Budget {
        until: Instant::now() + Duration::from_secs(3),
        cancel: &|| false,
    };
    snapshot::collect(root, None, &budget).is_ok_and(|input| input.revision == revision)
}
pub fn cached(project: &Path, root: &Path, revision: &str) -> Option<Report> {
    let scope = project.canonicalize().ok()?;
    let hit = CACHE
        .lock()
        .ok()?
        .iter()
        .find(|r| r.scope == scope && r.revision == revision && !r.findings.is_empty())
        .cloned()?;
    matches_input(root, revision).then_some(hit)
}

pub fn scan(root: &Path, cancel: impl Fn() -> bool) -> Report {
    scan_project(root, root, cancel)
}
pub fn scan_project(project: &Path, root: &Path, cancel: impl Fn() -> bool) -> Report {
    observe(project, root, &cli::executable(), &cancel, cli::run).unwrap_or_else(Report::new)
}
fn observe(
    project: &Path,
    root: &Path,
    exe: &Path,
    cancel: &dyn Fn() -> bool,
    run: impl FnOnce(&Path, &Path, &Budget) -> Result<(Option<i32>, Vec<u8>), Status>,
) -> Result<Report, Status> {
    let budget = Budget {
        until: Instant::now() + Duration::from_secs(15),
        cancel,
    };
    budget.check()?;
    let scope = project.canonicalize()?;
    let root = root.canonicalize()?;
    let _running = {
        let mut active = RUNNING.lock().map_err(|_| Status::Busy)?;
        if active.contains(&root) || (!cfg!(test) && active.len() >= 2) {
            return Err(Status::Busy);
        }
        active.push(root.clone());
        Running(root.clone())
    };
    let input = snapshot::collect(&root, None, &budget)?;
    if input.paths.is_empty() {
        return Err(Status::Incomplete);
    }
    if let Some(mut hit) = CACHE
        .lock()
        .map_err(|_| Status::Busy)?
        .iter()
        .find(|x| x.scope == scope && x.revision == input.revision)
        .cloned()
    {
        hit.reused = true;
        return Ok(hit);
    }
    if !exe.try_exists()? {
        return Err(Status::Missing);
    }
    let stage = snapshot::Stage::new()?;
    if snapshot::collect(&root, Some(&stage), &budget)?.revision != input.revision {
        return Err(Status::Stale);
    }
    let (code, bytes) = run(exe, &stage.0, &budget)?;
    drop(stage);
    let mut report = cli::parse(code, &bytes, &input).unwrap_or_else(|status| Report {
        code,
        ..Report::new(status)
    });
    if snapshot::collect(&root, None, &budget)?.revision != input.revision {
        return Err(Status::Stale);
    }
    if report.complete() && report.findings.len() <= 4096 {
        let mut cache = CACHE.lock().map_err(|_| Status::Busy)?;
        // Same rule + location + component content establishes prior observation
        // only. A caller or configuration change still requires a fresh scan.
        report.scope = scope;
        if let Some(older) = cache.iter().rev().find(|r| r.scope == report.scope) {
            for f in &mut report.findings {
                f.observed_before = older
                    .findings
                    .binary_search_by(|old| {
                        (&old.severity, &old.rule, &old.file, old.line, &old.content).cmp(&(
                            &f.severity,
                            &f.rule,
                            &f.file,
                            f.line,
                            &f.content,
                        ))
                    })
                    .is_ok();
            }
        }
        if cache.len() == 16 {
            cache.remove(0);
        }
        cache.push(report.clone());
    }
    report.reused = false;
    Ok(report)
}
