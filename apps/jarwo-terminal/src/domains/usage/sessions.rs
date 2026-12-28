//! Tokens per session, for the card it worked on: summed from the CLI's own
//! log like tokens.rs, in the background, and kept because the session list and
//! the CLIs drop old ones. A cost is only what the CLI itself wrote down (Pi,
//! OpenCode): none is worked out from prices. What a CLI starts besides (its
//! own subagents and reviewers) has logs of its own and is not counted.

use std::collections::{BTreeMap, HashSet};
use std::sync::Mutex;
use std::time::Duration;

use serde::{Deserialize, Serialize};

use super::tokens::{self, Totals};
use crate::domains::session::{adapters, handoff, opencode, sessions};
use crate::helpers::time::now_ms;

/// A running session's log is read again this long after the last time.
const AGAIN_MS: u64 = 60_000;
const KEEP: usize = 2000;

#[derive(Clone, Default, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Used {
    pub calls: u64,
    pub input: u64,
    pub output: u64,
    pub cache_read: u64,
    pub cache_write: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cost: Option<f64>,
    pub read_ms: u64,
    /// Read after the session ended: final.
    pub closed: bool,
}

impl Used {
    fn of(t: &Totals, now: u64, closed: bool) -> Used {
        Used {
            calls: t.requests,
            input: t.input,
            output: t.output,
            cache_read: t.cache_read,
            cache_write: t.cache_write,
            cost: (t.cost > 0.0).then_some(t.cost),
            read_ms: now,
            closed,
        }
    }

    /// Without what was used before `o`.
    pub fn take(&mut self, o: &Used) {
        for (n, before) in [(&mut self.calls, o.calls), (&mut self.input, o.input), (&mut self.output, o.output), (&mut self.cache_read, o.cache_read), (&mut self.cache_write, o.cache_write)] {
            *n = n.saturating_sub(before);
        }
        self.cost = self.cost.map(|c| (c - o.cost.unwrap_or_default()).max(0.0));
    }

    pub fn add(&mut self, o: &Used) {
        self.calls += o.calls;
        self.input += o.input;
        self.output += o.output;
        self.cache_read += o.cache_read;
        self.cache_write += o.cache_write;
        if let Some(cost) = o.cost {
            *self.cost.get_or_insert(0.0) += cost;
        }
    }
}

type Kept = BTreeMap<String, Used>;
static KEPT: Mutex<Option<Kept>> = Mutex::new(None);
static RUNNING: Mutex<Option<HashSet<String>>> = Mutex::new(None);

fn path() -> std::path::PathBuf {
    crate::infra::platform::state_dir().join("terminal").join("session-usage.json")
}

fn with<T>(f: impl FnOnce(&mut Kept) -> T) -> T {
    let mut kept = KEPT.lock().unwrap();
    f(kept.get_or_insert_with(|| std::fs::read(path()).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default()))
}

/// What a session used, as last read.
pub fn kept(session: &str) -> Option<Used> {
    with(|k| k.get(session).cloned())
}

/// Reads the logs of these sessions again in the background, those that can have grown.
pub fn kick(ids: impl Iterator<Item = String>) {
    if cfg!(test) {
        return;
    }
    let now = now_ms();
    let mut running = RUNNING.lock().unwrap();
    let running = running.get_or_insert_default();
    let due: Vec<_> = ids
        .filter_map(|id| sessions::get(&id))
        // An ended session may have been resumed since.
        .filter(|s| kept(&s.id).is_none_or(|u| if u.closed { s.last_ms > u.read_ms } else { now.saturating_sub(u.read_ms) >= AGAIN_MS }))
        .filter(|s| running.insert(s.id.clone()))
        .collect();
    if due.is_empty() {
        return;
    }
    let work = move || {
        for info in &due {
            // Before the log is read: what it gains after is read next time.
            let closed = !sessions::get(&info.id).is_some_and(|s| s.alive);
            // A session with no readable log is asked for again later, and given up on when it ended.
            let used = read(info).map_or_else(|| Used { read_ms: now_ms(), closed, ..kept(&info.id).unwrap_or_default() }, |t| Used::of(&t, now_ms(), closed));
            with(|k| k.insert(info.id.clone(), used));
            std::thread::sleep(Duration::from_millis(20));
        }
        save();
        if let Some(running) = RUNNING.lock().unwrap().as_mut() {
            due.iter().for_each(|s| { running.remove(&s.id); });
        }
    };
    let _ = std::thread::Builder::new().name("session-usage".into()).spawn(work);
}

fn read(info: &sessions::SessionInfo) -> Option<Totals> {
    match adapters::find(&info.agent)?.id {
        "opencode" => tokens::opencode_session(&opencode::resume_id(info)?),
        cli @ ("claude" | "codex" | "pi") => Some(tokens::of_log(cli, &handoff::jsonl_path(info)?)),
        _ => None,
    }
}

fn save() {
    let bytes = with(|k| {
        while k.len() > KEEP {
            let Some(oldest) = k.iter().min_by_key(|(_, u)| u.read_ms).map(|(id, _)| id.clone()) else { break };
            k.remove(&oldest);
        }
        serde_json::to_vec(k)
    });
    if let Ok(bytes) = bytes {
        let _ = crate::infra::platform::atomic_write(&path(), &bytes, "session-usage");
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_cost_is_only_what_a_cli_wrote_down() {
        let one = Totals { input: 10, output: 5, cache_read: 100, cache_write: 1, requests: 2, cost: 0.0 };
        let mut sum = Used::of(&one, 1, true);
        assert_eq!((sum.calls, sum.cost), (2, None));
        sum.add(&Used::of(&Totals { cost: 0.25, requests: 1, ..Default::default() }, 1, true));
        sum.add(&Used::of(&one, 1, true));
        assert_eq!((sum.calls, sum.input, sum.cache_read, sum.cost), (5, 20, 200, Some(0.25)));
    }
}
