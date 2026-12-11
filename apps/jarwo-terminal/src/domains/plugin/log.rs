//! What each plugin said lately (its worker's and panels' messages), for the
//! plugin's page in Setelan. Kept in memory only.

use std::collections::{HashMap, VecDeque};
use std::sync::{LazyLock, Mutex};

use serde::Serialize;

use crate::helpers::time::now_ms;

const KEEP: usize = 300;

#[derive(Clone, Serialize)]
pub struct Line {
    at: u64,
    /// "info", "warn" or "error".
    level: String,
    text: String,
}

static LOGS: LazyLock<Mutex<HashMap<String, VecDeque<Line>>>> = LazyLock::new(Mutex::default);

pub fn add(id: &str, level: &str, text: &str) {
    let mut logs = LOGS.lock().unwrap();
    let log = logs.entry(id.to_string()).or_default();
    if log.len() >= KEEP {
        log.pop_front();
    }
    log.push_back(Line { at: now_ms(), level: level.into(), text: text.trim_end().chars().take(2000).collect() });
}

pub fn read(id: &str) -> Vec<Line> {
    LOGS.lock().unwrap().get(id).map(|l| l.iter().cloned().collect()).unwrap_or_default()
}
