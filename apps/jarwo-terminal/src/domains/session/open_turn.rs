//! Whether an agent without hooks is still on a turn. Its terminal pauses in
//! the middle of one (a long command, a model that thinks), so silence alone
//! does not say it waits for the owner; its own log does. Asked every second
//! while such a session is quiet: only what the log gained is read.
//! The other way round too: some CLIs keep drawing their screen at rest, so
//! output alone does not say an agent works.

use std::collections::HashMap;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde_json::Value;

use super::sessions::SessionInfo;
use super::transcript::{Journal, Stopped};
use super::{adapters, handoff, opencode};
use crate::helpers::time::now_ms;

/// The first look at a long log starts this far before its end.
const TAIL_BYTES: u64 = 3 * 1024 * 1024;
/// Looking for a log walks the CLI's session folder: not every second.
const LOOKUP_MS: u64 = 6000;

#[derive(Default)]
struct Log {
    /// (path, what it was looked up with); none yet: looked for at `asked`.
    path: Option<PathBuf>,
    thread: Option<String>,
    explicit: Option<String>,
    asked: u64,
    /// Read up to here, always the start of a line.
    at: u64,
    journal: Journal,
    /// OpenCode: the version last read, and its answer.
    version: String,
    open: bool,
}

static LOGS: Mutex<Option<HashMap<String, Log>>> = Mutex::new(None);

/// How a conversation stands, from the CLI's own log.
#[derive(Clone, Debug, PartialEq)]
pub(crate) struct Rest {
    pub open: bool,
    /// When its last turn ended (epoch ms).
    pub ended: u64,
    /// The error that ended it.
    pub stopped: Option<Stopped>,
    /// It ended with a command still running, whose result will wake it again.
    pub waits: bool,
    /// It ended with one that was never heard of again.
    pub left_open: bool,
    pub last_command: String,
}

/// The conversation of `info` has a turn that has not ended. False when it cannot be read.
pub(super) fn is_open(info: &SessionInfo) -> bool {
    look(info, |log| if adapters::find(&info.agent).is_some_and(|a| a.id == "opencode") { log.database(info) } else { log.file(info) })
}

/// None when there is no log to read, or no turn in it since the session started.
pub(super) fn rest(info: &SessionInfo) -> Option<Rest> {
    if adapters::find(&info.agent).is_none_or(|a| a.id == "opencode") {
        return None;
    }
    look(info, |log| {
        let open = log.file(info);
        let last = log.path.as_ref().and(log.journal.entries.last())?;
        (open || (last.ended > 0 && last.ended + 1000 >= info.started_ms)).then(|| Rest { open, ended: last.ended, stopped: log.journal.stopped.clone(),
            waits: log.journal.in_background(info.started_ms, now_ms()), left_open: !log.journal.background.is_empty(), last_command: log.journal.last_command.clone() })
    })
}

fn look<T>(info: &SessionInfo, read: impl FnOnce(&mut Log) -> T) -> T {
    let kept = LOGS.lock().unwrap().get_or_insert_default().remove(&info.id);
    let mut log = kept.filter(|l| l.thread == info.cli_session && l.explicit == info.transcript).unwrap_or_else(|| Log {
        thread: info.cli_session.clone(),
        explicit: info.transcript.clone(),
        ..Default::default()
    });
    let answer = read(&mut log);
    let mut logs = LOGS.lock().unwrap();
    let logs = logs.get_or_insert_default();
    if logs.len() >= 256 {
        logs.clear();
    }
    logs.insert(info.id.clone(), log);
    answer
}

impl Log {
    fn database(&mut self, info: &SessionInfo) -> bool {
        match opencode::transcript(info, &self.version) {
            Some((version, ..)) if version == self.version => {}
            Some((version, _, open)) => (self.version, self.open) = (version, open),
            None => self.open = false,
        }
        self.open
    }

    fn file(&mut self, info: &SessionInfo) -> bool {
        if self.path.is_none() {
            if now_ms().saturating_sub(self.asked) < LOOKUP_MS {
                return false;
            }
            self.asked = now_ms();
            self.path = handoff::jsonl_path(info);
        }
        let Some(path) = self.path.clone() else { return false };
        if self.read(&path).is_none() {
            // Gone or replaced: looked for again.
            (self.path, self.at, self.journal) = (None, 0, Journal::default());
            return false;
        }
        self.journal.working(info.started_ms)
    }

    fn read(&mut self, path: &Path) -> Option<()> {
        let mut file = std::fs::File::open(path).ok()?;
        let len = file.metadata().ok()?.len();
        if len < self.at {
            return None;
        }
        let first = self.at == 0 && len > TAIL_BYTES;
        let from = if first { len - TAIL_BYTES } else { self.at };
        if len == from {
            return Some(());
        }
        file.seek(SeekFrom::Start(from)).ok()?;
        let mut bytes = Vec::new();
        file.take(len - from).read_to_end(&mut bytes).ok()?;
        // A line still being written is left for the next look.
        let end = bytes.iter().rposition(|b| *b == b'\n').map_or(0, |i| i + 1);
        let mut lines = bytes[..end].split(|b| *b == b'\n');
        if first {
            lines.next();
        }
        for line in lines {
            let Ok(v) = serde_json::from_slice::<Value>(line) else { continue };
            let at = v["timestamp"].as_str().and_then(crate::domains::usage::live::iso_to_ms).unwrap_or(0);
            self.journal.record(&v, at);
            self.journal.record_line(&v, at);
        }
        self.journal.forget_changes();
        self.at = from + end as u64;
        Some(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    #[test]
    fn a_turn_is_open_until_its_end_is_written() {
        let path = std::env::temp_dir().join(format!("jt-open-turn-{}.jsonl", std::process::id()));
        let _ = std::fs::remove_file(&path);
        let add = |text: &str| std::fs::OpenOptions::new().create(true).append(true).open(&path).unwrap().write_all(text.as_bytes()).unwrap();
        let line = |kind: &str| format!("{{\"timestamp\":\"2026-12-24T04:09:12.200Z\",\"type\":\"event_msg\",\"payload\":{{\"type\":\"{kind}\"}}}}\n");
        let mut log = Log::default();
        let mut open = || {
            log.read(&path).unwrap();
            log.journal.working(0)
        };
        add(&line("task_started"));
        assert!(open());
        add(&line("agent_message"));
        assert!(open(), "steps do not end it");
        let end = line("task_complete");
        add(&end[..20]);
        assert!(open(), "half a line is not read yet");
        add(&end[20..]);
        assert!(!open());
        add(&line("task_started"));
        assert!(open());
        add(&line("turn_aborted"));
        assert!(!open());
        // Cut off by the usage limit: the log says so, until the next turn.
        add(&line("task_started"));
        add("{\"timestamp\":\"2026-12-29T05:17:29.978Z\",\"type\":\"event_msg\",\"payload\":{\"type\":\"task_complete\",\"error\":{\"message\":\"You’ve hit your usage limit. Try again at 4:40 PM.\",\"codex_error_info\":\"usage_limit_exceeded\"}}}\n");
        assert!(!open());
        let stopped = log.journal.stopped.clone().unwrap();
        assert!(stopped.limit && stopped.text.contains("4:40 PM"), "{stopped:?}");
        add(&line("task_started"));
        log.read(&path).unwrap();
        assert_eq!(log.journal.stopped, None);
        std::fs::write(&path, "").unwrap();
        assert!(log.read(&path).is_none(), "replaced by a shorter log");
        std::fs::remove_file(path).unwrap();
    }
}
