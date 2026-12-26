//! Renders one at a time, each in the background, each stoppable. A result
//! counts only after it was read back and has the size and the number of
//! frames the plan asks for; then it is kept as a version.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Instant;

use sha2::{Digest, Sha256};

use super::engine::{Engine, Job, Probe, Rendered};
use super::model::{Production, State, Version};
use super::{intake, store};
use crate::helpers::time::now_ms;

static JOBS: Mutex<Option<HashMap<String, Arc<AtomicBool>>>> = Mutex::new(None);
/// Two renders side by side starve each other and the agents.
static ONE: Mutex<()> = Mutex::new(());

fn jobs<T>(f: impl FnOnce(&mut HashMap<String, Arc<AtomicBool>>) -> T) -> T {
    f(JOBS.lock().unwrap_or_else(|e| e.into_inner()).get_or_insert_with(HashMap::new))
}

pub fn running(id: &str) -> bool {
    jobs(|j| j.contains_key(id))
}

/// A render anywhere, or one that waits its turn.
pub fn busy() -> bool {
    jobs(|j| !j.is_empty())
}

/// Leaves the list however the job ends, also by a panic.
struct Listed(String);
impl Drop for Listed {
    fn drop(&mut self) {
        jobs(|j| j.remove(&self.0));
    }
}

pub fn start(root: &Path, id: &str, draft: bool) -> Result<(), String> {
    start_with(Engine::here(), root, id, draft).map(drop)
}

fn start_with(engine: Engine, root: &Path, id: &str, draft: bool) -> Result<std::thread::JoinHandle<()>, String> {
    let problem = engine.status().problem;
    if !problem.is_empty() {
        return Err(problem);
    }
    let dir = store::folder(root, id)?;
    // Written as it is now: one left at "dirender" by a closed Jarwo becomes one that can render again.
    store::edit(root, id, |p| if p.scenes.is_empty() { Err("Tulis rencana adegannya dulu.".into()) } else { Ok(()) })?;
    intake::check(&dir.join("composition"))?;
    let stop = Arc::new(AtomicBool::new(false));
    if jobs(|j| j.contains_key(id) || j.insert(id.to_string(), stop.clone()).is_some()) {
        return Err("Produksi ini sedang dirender.".into());
    }
    let listed = Listed(id.to_string());
    let p = store::edit(root, id, |p| {
        p.go(State::Rendering)?;
        Ok(p.clone())
    })?;
    let root = root.to_path_buf();
    Ok(std::thread::spawn(move || {
        let done = work(&engine, &dir, &p, draft, &stop);
        // Out of the list only once the end is written: `open` must not call it cut off.
        let end = store::edit(&root, &p.id, |now| match done {
            Ok(Some(v)) => { now.go(if draft { State::Building } else { State::Ready })?; now.versions.push(v); Ok(()) }
            Ok(None) => { now.go(State::Stopped) }
            Err(why) => { now.go(State::Failed)?; now.problem = why; Ok(()) }
        });
        if let Err(e) = end { tracing::warn!("produksi {}: {e}", p.id); }
        drop(listed);
    }))
}

fn work(engine: &Engine, dir: &Path, p: &Production, draft: bool, stop: &AtomicBool) -> Result<Option<Version>, String> {
    let _turn = ONE.lock().unwrap_or_else(|e| e.into_inner());
    if stop.load(Ordering::SeqCst) { return Ok(None); }
    let renders = dir.join("renders");
    std::fs::create_dir_all(&renders).map_err(|e| e.to_string())?;
    let n = p.versions.iter().map(|v| v.n).max().unwrap_or(0) + 1;
    let part = Part(renders.join(format!("part-{n}.mp4")));
    let began = Instant::now();
    let probe = match engine.render(&Job { composition: &dir.join("composition"), out: &part.0, fps: p.fps, draft }, stop)? {
        Rendered::Done(probe) => probe,
        Rendered::Stopped => return Ok(None),
    };
    matches_plan(p, &probe)?;
    let (sha256, bytes) = digest(&part.0)?;
    let file = format!("renders/v{n}.mp4");
    std::fs::rename(&part.0, dir.join(&file)).map_err(|e| e.to_string())?;
    Ok(Some(Version { n, draft, file, width: probe.width, height: probe.height, frames: probe.frames, sound: probe.sound, bytes, sha256, at: now_ms(), took_ms: began.elapsed().as_millis() as u64 }))
}

/// Half a file never stays behind.
struct Part(PathBuf);
impl Drop for Part {
    fn drop(&mut self) {
        let _ = std::fs::remove_file(&self.0);
    }
}

fn matches_plan(p: &Production, probe: &Probe) -> Result<(), String> {
    let (w, h) = p.pixels();
    if (probe.width, probe.height) != (w, h) {
        return Err(format!("Ukuran hasilnya {}×{}, seharusnya {w}×{h}.", probe.width, probe.height));
    }
    if probe.rate != format!("{}/1", p.fps) {
        return Err(format!("Hasilnya {} frame per detik, seharusnya {}.", probe.rate, p.fps));
    }
    if probe.frames != p.frames() {
        return Err(format!("Hasilnya {} frame, rencananya {} ({} detik). Samakan data-duration dengan rencana.", probe.frames, p.frames(), p.seconds(p.frames())));
    }
    Ok(())
}

fn digest(file: &Path) -> Result<(String, u64), String> {
    let mut hash = Sha256::new();
    let mut input = std::fs::File::open(file).map_err(|e| e.to_string())?;
    let bytes = std::io::copy(&mut input, &mut hash).map_err(|e| e.to_string())?;
    Ok((format!("{:x}", hash.finalize()), bytes))
}

/// Stop a render, or put a production that is not rendering aside.
pub fn cancel(root: &Path, id: &str) -> Result<(), String> {
    if let Some(stop) = jobs(|j| j.get(id).cloned()) {
        stop.store(true, Ordering::SeqCst);
        return Ok(());
    }
    store::edit(root, id, |p| p.go(State::Stopped))
}

/// To its end, with the engine of the live tests (engine/tests.rs).
#[cfg(test)]
pub(super) fn start_live(root: &Path, id: &str, draft: bool) {
    start_with(super::engine::tests::live(), root, id, draft).unwrap().join().unwrap();
}

#[cfg(test)]
mod tests;
