//! Per binding, independent of terminal output and the noVNC viewer.
//! Never retain screenshots, typed text, URLs or command arguments here.
use std::collections::HashMap;
use std::sync::{LazyLock, Mutex};
use std::time::{Duration, Instant};

static RUNS: LazyLock<Mutex<HashMap<String, Run>>> = LazyLock::new(Default::default);

struct Run {
    tester: String,
    start: Instant,
    progress: Instant,
    last_screen: Option<u64>,
    observations: u32,
    actions: u32,
    same: u32,
}

impl Run {
    fn new(tester: &str, now: Instant) -> Self {
        Self { tester: tester.into(), start: now, progress: now, last_screen: None, observations: 0, actions: 0, same: 0 }
    }

    fn observe(&mut self, hash: u64, action: bool, now: Instant) {
        self.observations = self.observations.saturating_add(1);
        let changed = self.last_screen != Some(hash);
        self.same = if changed { 0 } else { self.same.saturating_add(1) };
        if self.last_screen.is_none() || (action && (self.actions == 0 || changed)) {
            self.progress = now;
        }
        if action { self.actions = self.actions.saturating_add(1); }
        self.last_screen = Some(hash);
    }

    fn stage(&self) -> String {
        if self.observations == 0 {
            return "Menunggu layar pertama atau hasil tes CLI. Periksa sesi penguji.".into();
        }
        format!("{} layar · {} aksi · {} layar berulang · menunggu laporan", self.observations, self.actions, self.same)
    }

    fn timeout(&self, now: Instant) -> bool {
        // CLI-only tests can run without the display. Bound those by total time.
        now.duration_since(self.start) >= Duration::from_secs(3600)
            || (self.observations > 0 && now.duration_since(self.progress) >= Duration::from_secs(900))
    }
}

pub(super) fn bind(vm: &str, session: &str) {
    RUNS.lock().unwrap().insert(vm.into(), Run::new(session, Instant::now()));
}

pub(super) fn clear(vm: &str) {
    RUNS.lock().unwrap().remove(vm);
}

pub(super) fn observe(vm: &str, session: &str, hash: u64, action: bool) {
    if let Some(r) = RUNS.lock().unwrap().get_mut(vm).filter(|r| r.tester == session) {
        r.observe(hash, action, Instant::now());
    }
}

pub fn stage(vm: &str) -> String {
    RUNS.lock().unwrap().get(vm).map(Run::stage)
        .unwrap_or_else(|| "Belum ada koneksi penguji. Periksa sesi dan MCP.".into())
}

pub fn stalled(vm: &str, session: &str) -> Option<String> {
    let runs = RUNS.lock().unwrap();
    let r = runs.get(vm).filter(|r| r.tester == session)?;
    r.timeout(Instant::now()).then(|| format!("Batas waktu QA tercapai. {}", r.stage()))
}

#[test]
fn only_meaningful_actions_extend_the_display_deadline() {
    let t = Instant::now();
    let at = |seconds| t + Duration::from_secs(seconds);
    let mut r = Run::new("tester", t);
    assert!(!r.timeout(at(950)));
    assert!(r.timeout(at(3600)));
    r.observe(1, false, t);
    r.observe(2, false, at(800));
    assert!(r.timeout(at(900)));
    r.observe(2, true, at(901));
    assert!(!r.timeout(at(1000)));
    r.observe(2, true, at(1700));
    assert!(r.timeout(at(1801)));
    r.observe(3, true, at(1802));
    assert!(!r.timeout(at(1803)));
}
