//! pipeline.json: load → change → save under one lock, announced to the
//! window and the phones; the guard a remote change is checked against.

use super::*;

/// load → change → save, one at a time (the window, the agents' tools and
/// the orchestrator all write the same file).
pub(super) static LOCK: Mutex<()> = Mutex::new(());
pub(super) static APP: Mutex<Option<AppHandle>> = Mutex::new(None);
/// Pipelines whose orchestrator runs: (workspace root, blueprint name).
pub(super) static RUNNING: Mutex<Vec<(PathBuf, String)>> = Mutex::new(Vec::new());
pub(super) static TICKER: std::sync::Once = std::sync::Once::new();

pub fn init(app: &AppHandle) {
    *APP.lock().unwrap() = Some(app.clone());
}

pub(super) fn changed(root: &Path, name: &str, revision: u64) {
    let root = root.display().to_string();
    if let Some(app) = APP.lock().unwrap().as_ref() {
        let _ = app.emit_to(crate::infra::events::WINDOW, "flow-changed", json!({ "root": root, "name": name }));
    }
    crate::infra::events::emit(json!({ "type": "pipeline_changed", "root": root, "name": name.trim(), "revision": revision }));
}

/// The window, for work only it can do (drawing a design's screen).
pub(crate) fn app() -> Option<AppHandle> {
    APP.lock().unwrap().clone()
}

pub const STALE: &str = "Data berubah di PC. Muat ulang lalu coba lagi.";

/// What a remote caller saw before asking for a change, and the line the
/// log keeps of it. Checked in the first `edit` of the call, under the same
/// lock as the change: two devices deciding at once cannot both pass.
#[derive(Default, Clone)]
pub struct Guard {
    /// The revision the caller had; older than the file's → STALE.
    pub revision: Option<u64>,
    /// (stage, round) the caller decided on; another round → STALE.
    pub round: Option<(String, u32)>,
    /// (card, its `updated`) the caller decided on; changed since → STALE. Other
    /// cards may move meanwhile: a busy board must not refuse every decision.
    pub card: Option<(String, u64)>,
    /// Logged with the change, e.g. "dari HP: setujui PRD".
    pub note: String,
}

thread_local! {
    pub(super) static GUARD: std::cell::RefCell<Option<Guard>> = const { std::cell::RefCell::new(None) };
}

/// Runs `f` with `guard` applied to its first change.
pub fn guarded<T>(guard: Guard, f: impl FnOnce() -> T) -> T {
    struct Clear;
    impl Drop for Clear {
        fn drop(&mut self) {
            GUARD.with(|g| g.borrow_mut().take());
        }
    }
    GUARD.with(|g| *g.borrow_mut() = Some(guard));
    let _clear = Clear;
    f()
}

pub(super) fn check_guard(p: &mut Pipeline, guard: &Guard) -> Result<(), String> {
    if guard.revision.is_some_and(|seen| seen < p.revision) {
        return Err(STALE.into());
    }
    if let Some((stage, round)) = &guard.round {
        if p.review(stage)?.round != *round {
            return Err(STALE.into());
        }
    }
    if let Some((id, seen)) = &guard.card {
        if p.cards.iter().find(|c| c.id == *id).is_none_or(|c| c.updated != *seen) {
            return Err(STALE.into());
        }
    }
    Ok(())
}

pub(super) fn path(root: &Path, name: &str) -> Result<PathBuf, String> {
    Ok(spec::folder(root, name)?.join(FILE))
}

pub(super) fn load(root: &Path, name: &str) -> Result<Pipeline, String> {
    // The blueprint must exist; its pipeline starts empty.
    let state = spec::load_state(root, name)?;
    let p = match std::fs::read_to_string(path(root, name)?) {
        Ok(text) => serde_json::from_str(&text).map_err(|e| format!("pipeline.json rusak: {e}"))?,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Pipeline { revision: first_revision(), ..Pipeline::default() },
        Err(e) => return Err(format!("pipeline.json tidak bisa dibaca: {e}")),
    };
    Ok(Pipeline { name: state.name, existing: state.existing, ..p })
}

pub(super) fn save(root: &Path, p: &mut Pipeline) -> Result<(), String> {
    let now = crate::helpers::time::now_ms();
    for card in &mut p.cards {
        diagnostics::observe(card, now);
        cast::note(card, now);
    }
    stuck::settle(root, p, now);
    write(root, p)
}

/// Saved as it is: nothing is concluded from it (recovery::checkpoint).
pub(super) fn write(root: &Path, p: &mut Pipeline) -> Result<(), String> {
    crate::domains::usage::sessions::kick(diagnostics::runs(p));
    p.revision += 1;
    let text = serde_json::to_string_pretty(p).map_err(|e| e.to_string())?;
    crate::infra::platform::atomic_write(&path(root, &p.name)?, text.as_bytes(), "pipeline")
}

/// One change under the lock, saved and announced.
pub(super) fn edit<T>(root: &Path, name: &str, change: impl FnOnce(&mut Pipeline) -> Result<T, String>) -> Result<T, String> {
    edit_if_changed(root, name, |p| change(p).map(|out| (out, true)))
}

/// An acknowledged replay must not bump the remote revision or fire a change event.
pub(super) fn edit_if_changed<T>(root: &Path, name: &str, change: impl FnOnce(&mut Pipeline) -> Result<(T, bool), String>) -> Result<T, String> {
    let (out, revision) = {
        let _guard = LOCK.lock().unwrap();
        let mut p = load(root, name)?;
        let remote = GUARD.with(|g| g.borrow_mut().take());
        if let Some(guard) = &remote {
            check_guard(&mut p, guard)?;
        }
        let note = remote.map(|g| g.note).unwrap_or_default();
        p.orch.by_phone = !note.is_empty();
        let told = p.orch.events.last().cloned();
        let (out, dirty) = change(&mut p)?;
        if !dirty { return Ok(out); }
        if !note.is_empty() {
            if p.orch.events.last() == told.as_ref() {
                p.event("", "phone", &[note.trim_start_matches("dari HP: ")], "");
            }
            p.log(note);
        }
        save(root, &mut p)?;
        (out, p.revision)
    };
    changed(root, name, revision);
    Ok(out)
}
