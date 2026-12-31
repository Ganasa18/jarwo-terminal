//! What happened in a blueprint, for the phone's log: kinds with their values
//! and the time, not sentences, so the phone tells them in its own language.
//! `orch.log` keeps the sentences the PC's Workflow page shows.

use super::*;

/// Enough for a few days of a busy board; the oldest go first.
const KEEP: usize = 400;
const VALUE: usize = 200;

#[derive(Serialize, Deserialize, Clone, Default, Debug, PartialEq)]
pub struct Event {
    pub at: u64,
    /// The card it is about; empty for the board.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub id: String,
    pub what: String,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub args: Vec<String>,
    /// Decided on the phone.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub phone: bool,
}

impl Event {
    pub(super) fn new(at: u64, id: &str, what: &str, args: &[&str]) -> Event {
        let short = |a: &&str| a.trim().lines().next().unwrap_or_default().chars().take(VALUE).collect();
        Event { at, id: id.into(), what: what.into(), args: args.iter().map(short).collect(), phone: false }
    }
}

impl Pipeline {
    /// `line` is the same in a sentence, for the PC; "" when it has none.
    pub(super) fn event(&mut self, id: &str, what: &str, args: &[&str], line: impl Into<String>) {
        let mut event = Event::new(crate::helpers::time::now_ms(), id, what, args);
        event.phone = self.orch.by_phone;
        // The worker merges by hand first (stuck.rs). A late conflict has a new session on it soon.
        if matches!(what, "conflict" | "early_conflict") {
            let session = self.cards.iter().find(|c| c.id == id).map(|c| c.session.clone()).unwrap_or_default();
            self.stuck(id, super::stuck::CONFLICT, args.last().unwrap_or(&""), &session, event.at);
        }
        if self.orch.events.is_empty() {
            self.orch.events = older(&self.orch.log);
        }
        self.orch.events.push(event);
        let over = self.orch.events.len().saturating_sub(KEEP);
        self.orch.events.drain(..over);
        let line = line.into();
        if !line.is_empty() {
            self.log(line);
        }
    }

    /// A card's branch went into the dev branch (`branches::merge`'s line).
    pub(super) fn merged(&mut self, id: &str, line: &str) {
        let (issue, dev) = line.split_once(" digabung ke ").unwrap_or((line, ""));
        self.event(id, "merged", &[issue, dev], format!("{id}: {line}"));
    }

    /// A session started on a card: `what` is run, run_after, review_run or qa_run.
    pub(super) fn ran(&mut self, id: &str, what: &str, on: &sessions::SessionInfo, more: &str, line: impl Into<String>) {
        self.event(id, what, &[&on.agent, &on.model, more], line);
    }
}

/// The lines from before events were kept have a time of day (UTC) and no date
/// (`at` 0): the sentence as it was written, and its milliseconds of the day.
fn older(log: &[String]) -> Vec<Event> {
    log.iter().filter_map(|line| {
        let (time, text) = line.split_once(' ')?;
        let mut parts = time.split(':').map(|n| n.parse::<u64>().ok());
        let (h, m, s) = (parts.next()??, parts.next()??, parts.next()??);
        let id = text.split([' ', ':']).next().filter(|w| w.contains('-') && w.ends_with(|c: char| c.is_ascii_digit()) && w.starts_with(|c: char| c.is_ascii_uppercase())).unwrap_or_default();
        let rest = text[id.len()..].trim_start_matches([':', ' ']);
        Some(Event::new(0, id, "line", &[rest, &(((h * 60 + m) * 60 + s) * 1000).to_string()]))
    }).collect()
}

fn told(p: &Pipeline) -> Vec<Event> {
    if p.orch.events.is_empty() { older(&p.orch.log) } else { p.orch.events.clone() }
}

/// Every blueprint of the workspace with what happened in it, oldest first.
pub fn logs(root: &Path) -> Value {
    let boards: Vec<Value> = spec::list(root).iter().filter_map(|b| b["name"].as_str()).filter_map(|name| {
        let p = {
            let _guard = LOCK.lock().unwrap();
            load(root, name).ok()?
        };
        let lines = told(&p);
        (!lines.is_empty()).then(|| json!({ "name": name, "lines": lines }))
    }).collect();
    json!({ "boards": boards })
}

/// One card alone: its own events, and between them what its agents ran.
pub fn card_log(root: &Path, name: &str, id: &str) -> Result<Value, String> {
    let p = {
        let _guard = LOCK.lock().unwrap();
        load(root, name)?
    };
    let card = p.cards.iter().find(|c| c.id == id).ok_or("Kartu tidak ditemukan.")?;
    let mut lines: Vec<Event> = told(&p).into_iter().filter(|e| e.id == id).collect();
    lines.extend(behind::steps(&p, card));
    // Stable: events of the same moment keep their order. Undated lines stay on top.
    lines.sort_by_key(|e| e.at);
    Ok(json!({ "id": id, "title": card.title, "lines": lines }))
}

/// How the workspace's agents are set up on the PC, for the phone to show.
pub fn setup(root: &Path) -> Value {
    let s = orchestration(root);
    json!({ "mode": s.mode, "workers": s.parallel, "reviewers": if s.after_done == "ai" { s.review_parallel } else { 0 } })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn events_are_values_and_the_oldest_go_first() {
        let mut p = Pipeline::default();
        for i in 0..KEEP + 5 {
            p.event("ISS-001", "returned", &[&i.to_string(), &format!("{}\nsecond line", "x".repeat(900))], "");
        }
        assert_eq!(p.orch.events.len(), KEEP);
        assert_eq!(p.orch.events[0].args[0], "5");
        assert_eq!(p.orch.events[0].args[1].len(), VALUE);
        assert!(p.orch.log.is_empty() && p.orch.events[0].at > 0);
        p.merged("ISS-001", "issue/ISS-001 digabung ke dev/toko");
        assert_eq!(p.orch.events.last().unwrap().args, ["issue/ISS-001", "dev/toko"]);
        assert!(p.orch.log[0].ends_with("ISS-001: issue/ISS-001 digabung ke dev/toko"));
    }

    #[test]
    fn an_older_log_keeps_its_time_of_day_and_sentence() {
        let mut p = Pipeline::default();
        p.orch.log = vec!["01:00:02 Orchestrator mulai: 2 paralel".into(), "02:38:29 ISS-017: issue/ISS-017 digabung ke dev/x".into(), "rusak".into()];
        let lines = told(&p);
        assert_eq!(lines.len(), 2);
        assert_eq!((lines[0].at, lines[0].id.as_str(), lines[0].args[1].as_str()), (0, "", "3602000"));
        assert_eq!((lines[1].id.as_str(), lines[1].args[0].as_str()), ("ISS-017", "issue/ISS-017 digabung ke dev/x"));
        // They stay above the first event of the new kind.
        p.event("", "stopped", &[], "berhenti");
        assert_eq!(told(&p).iter().map(|e| e.what.as_str()).collect::<Vec<_>>(), ["line", "line", "stopped"]);
    }

    #[test]
    fn a_decision_on_the_phone_is_marked_and_said_once() {
        let root = std::env::temp_dir().join(format!("jt-log-{}-{}", std::process::id(), crate::helpers::time::now_ms()));
        spec::create(&root, "Toko", "Log test", "").unwrap();
        edit(&root, "Toko", |p| {
            p.cards = vec![Card { id: "ISS-001".into(), title: "Laporan".into(), status: "terblokir".into(), ..Card::default() }];
            Ok(())
        }).unwrap();
        let from_phone = || Guard { note: "dari HP: pindahkan ISS-001 ke backlog".into(), ..Guard::default() };
        guarded(from_phone(), || card_move(&root, "Toko", "ISS-001", "backlog", "")).unwrap();
        let p = load(&root, "Toko").unwrap();
        assert_eq!(p.orch.events.iter().map(|e| (e.what.as_str(), e.phone)).collect::<Vec<_>>(), [("moved", true)]);
        // A change with no event of its own is told by its note.
        guarded(from_phone(), || edit(&root, "Toko", |p| { p.cards[0].updated = 1; Ok(()) })).unwrap();
        card_move(&root, "Toko", "ISS-001", "terblokir", "").unwrap();
        let log = card_log(&root, "Toko", "ISS-001").unwrap();
        assert_eq!(log["lines"].as_array().unwrap().iter().map(|l| l["phone"] == true).collect::<Vec<_>>(), [true, false]);
        let all = logs(&root);
        assert_eq!(all["boards"][0]["lines"][1]["what"], "phone");
        assert_eq!(all["boards"][0]["lines"][1]["args"][0], "pindahkan ISS-001 ke backlog");
        // The PC's own page reads the sentences: the events are not sent along.
        assert!(open(&root, "Toko").unwrap()["pipeline"]["orch"].get("events").is_none());
        std::fs::remove_dir_all(root).unwrap();
    }
}
