//! What held the work up, for finding out later why a board was slow: each
//! time a card stood still, with the cause, the rule Jarwo went by, the agent,
//! its last command, how long it took and what set the card going again.
//!
//! While it lasts an entry is in `orch.stuck`; once it is over it becomes a
//! line of `.jarwo/log/macet.jsonl` in the workspace. The Workflow page shows
//! the last day of it.

use super::*;

pub const LOG: &str = ".jarwo/log/macet.jsonl";
/// The oldest half goes when the file gets larger.
const MAX_BYTES: u64 = 2 * 1024 * 1024;
const DAY_MS: u64 = 24 * 60 * 60 * 1000;
const TEXT: usize = 200;
/// Events the page shows.
const SHOWN: usize = 100;

pub(super) const LIMIT: &str = "usage_limit";
pub(super) const OWNER_NEEDED: &str = "needs_owner";
pub(super) const CONFLICT: &str = "file_conflict";
pub(super) const SILENT: &str = "silent";
/// Silent with a command in the background that never came back.
pub(super) const SILENT_OPEN: &str = "silent_with_open_task";
pub(super) const ENDED: &str = "agent_ended";
pub(super) const SERVICE: &str = "service_down";
pub(super) const INCOMPLETE: &str = "incomplete_report";
pub(super) const CLOSED: &str = "app_closed";

#[derive(Serialize, Deserialize, Clone, Default, Debug, PartialEq)]
#[serde(default)]
pub struct Stuck {
    pub at: u64,
    /// 0 while it lasts.
    pub until: u64,
    pub blueprint: String,
    /// Empty: the board (no agent has quota left).
    pub card: String,
    /// The merged card it is in, or its own title.
    pub title: String,
    pub cause: String,
    /// What Jarwo went by, or the owner is asked.
    pub rule: String,
    pub command: String,
    pub session: String,
    pub agent: String,
    pub model: String,
    pub effort: String,
    pub attempt: u32,
    /// moved · again · owner · owner_phone · merged · completed · blocked · paused · quota_back
    pub did: String,
    /// The agent it moved to.
    pub to: String,
}

fn short(text: &str) -> String {
    text.trim().lines().next().unwrap_or_default().chars().take(TEXT).collect()
}

/// The session at work on the card now.
fn active(c: &Card) -> &str {
    match c.status.as_str() {
        "dikerjakan" => &c.session,
        "review" => &c.reviewer,
        "qa" => &c.tester,
        _ => "",
    }
}

/// Nothing goes on with this card until the owner decides.
fn waits_for_owner(c: &Card) -> bool {
    c.status == "terblokir" || (c.status == "review" && c.reviewer.is_empty() && !c.ai_waiting)
}

impl Pipeline {
    /// `id` stands still since `at`; `session`: the agent it is about ("" for none).
    pub(super) fn stuck(&mut self, id: &str, cause: &str, rule: &str, session: &str, at: u64) {
        if self.orch.stuck.iter().any(|x| x.card == id && x.cause == cause) {
            return;
        }
        let info = sessions::get(session);
        let command = sessions::rest(session).map(|(r, _)| r.last_command).unwrap_or_default();
        let attempt = self.cards.iter().find(|c| c.id == id).map_or(0, |c| match c.status.as_str() {
            "review" => c.review_attempts,
            "qa" => c.qa_attempts,
            _ => c.work_attempts,
        });
        let mut entry = Stuck { at, card: id.into(), cause: cause.into(), rule: short(rule), command, session: session.into(), attempt, ..Default::default() };
        if let Some(info) = info {
            (entry.agent, entry.model, entry.effort) = (info.agent, info.model, info.effort);
        }
        // Nobody worked while Jarwo was closed.
        if cause == CLOSED {
            if let Some(last) = self.orch.worked.last_mut().filter(|w| w.1 == 0 && w.0 < at) {
                last.1 = at;
            }
        }
        self.orch.stuck.push(entry);
    }

    /// The same for a session that went quiet: the card stood still from then on.
    pub(super) fn stuck_quiet(&mut self, id: &str, cause: &str, rule: &str, session: &str) {
        let now = crate::helpers::time::now_ms();
        let at = sessions::quiet_ms(session).map(|quiet| now.saturating_sub(quiet)).or_else(|| sessions::get(session).map(|x| x.last_ms)).unwrap_or(now);
        self.stuck(id, cause, rule, session, at);
    }
}

/// What ended the wait, when it is over.
fn over(p: &Pipeline, x: &Stuck) -> Option<(&'static str, String)> {
    let plain = |did| Some((did, String::new()));
    if p.orch.paused || p.orch.halted {
        return plain("paused");
    }
    if x.card.is_empty() {
        return if quota_only(p) { None } else { plain("quota_back") };
    }
    let Some(c) = p.cards.iter().find(|c| c.id == x.card) else { return plain("blocked") };
    match x.cause.as_str() {
        OWNER_NEEDED if waits_for_owner(c) => None,
        OWNER_NEEDED => plain(if p.orch.by_phone { "owner_phone" } else { "owner" }),
        _ if c.status == "terblokir" => plain("blocked"),
        CONFLICT if c.status == "dikerjakan" => None,
        CONFLICT => plain("merged"),
        INCOMPLETE if active(c) == x.session => None,
        INCOMPLETE => plain("completed"),
        _ if c.status == "selesai" => plain("owner"),
        _ if waits_for_owner(c) => plain("blocked"),
        _ => {
            let now = active(c);
            // After a restart the same session goes on.
            if now.is_empty() || (now == x.session && x.cause != CLOSED) {
                return None;
            }
            match sessions::get(now) {
                Some(info) if (&info.agent, &info.model) != (&x.agent, &x.model) => Some(("moved", info.agent)),
                _ => plain("again"),
            }
        }
    }
}

/// New cards wait for an agent's quota and nothing else goes on.
fn quota_only(p: &Pipeline) -> bool {
    p.orch.running && !p.orch.quota_wait.is_empty() && !p.cards.iter().any(|c| !active(c).is_empty())
}

/// Asked at every save: what the cards wait for now, and which waits are over.
pub(super) fn settle(root: &Path, p: &mut Pipeline, now: u64) {
    if !p.orch.paused && !p.orch.halted {
        let waiting: Vec<(String, String, u64)> = p.cards.iter().filter(|c| waits_for_owner(c)).map(|c| {
            let why = if c.status == "review" { "Menunggu review pemilik" } else { c.notes.last().map_or("", String::as_str) };
            (c.id.clone(), why.to_string(), if c.updated == 0 { now } else { c.updated.min(now) })
        }).collect();
        for (id, why, at) in waiting {
            p.stuck(&id, OWNER_NEEDED, &why, "", at);
        }
        if quota_only(p) {
            let why = p.orch.quota_wait.clone();
            p.stuck("", LIMIT, &why, "", now);
        }
    }
    let mut done = Vec::new();
    for x in std::mem::take(&mut p.orch.stuck) {
        match over(p, &x) {
            None => p.orch.stuck.push(x),
            Some((did, to)) => {
                if did == "moved" {
                    cast::moved(p, &x);
                }
                done.push(Stuck { until: now.max(x.at), did: did.into(), to, ..x });
            }
        }
    }
    let working = p.cards.iter().any(|c| !active(c).is_empty());
    match p.orch.worked.last_mut().filter(|w| w.1 == 0) {
        Some(open) if !working => open.1 = now,
        None if working => p.orch.worked.push((now, 0)),
        _ => {}
    }
    p.orch.worked.retain(|w| w.1 == 0 || w.1 + 2 * DAY_MS > now);
    // Over as soon as it began: nothing stood still.
    done.retain(|x| x.until - x.at >= 1000);
    if !done.is_empty() {
        let s = orchestration(root);
        for x in &mut done {
            (x.blueprint, x.title) = (p.name.clone(), title(p, &s, &x.card));
        }
        if let Err(e) = append(root, &done) {
            tracing::warn!(%e, "pipeline: stuck log not written");
        }
    }
}

/// The merged card's name, or the card's own title.
fn title(p: &Pipeline, s: &Orchestration, id: &str) -> String {
    match package::package_of(p, s, id).filter(|x| x.cards.len() > 1) {
        Some(all) => all.name,
        None => p.cards.iter().find(|c| c.id == id).map(|c| c.title.clone()).unwrap_or_default(),
    }
}

fn append(root: &Path, list: &[Stuck]) -> std::io::Result<()> {
    use std::io::Write;
    let path = root.join(LOG);
    std::fs::create_dir_all(path.parent().unwrap())?;
    if path.metadata().is_ok_and(|m| m.len() > MAX_BYTES) {
        let text = std::fs::read_to_string(&path)?;
        let lines: Vec<&str> = text.lines().collect();
        std::fs::write(&path, lines[lines.len() / 2..].join("\n") + "\n")?;
    }
    let text: String = list.iter().filter_map(|x| serde_json::to_string(x).ok()).map(|line| line + "\n").collect();
    std::fs::OpenOptions::new().create(true).append(true).open(path)?.write_all(text.as_bytes())
}

/// The part of `[at, until]` in the last day; `until` 0: up to now.
fn within(at: u64, until: u64, now: u64) -> u64 {
    let until = if until == 0 { now } else { until };
    until.saturating_sub(at.max(now.saturating_sub(DAY_MS)))
}

/// The last day of a blueprint: how long agents worked, what held cards up, by cause and one by one.
pub fn stuck_log(root: &Path, name: &str) -> Result<Value, String> {
    let p = {
        let _guard = LOCK.lock().unwrap();
        load(root, name)?
    };
    let (s, now) = (orchestration(root), crate::helpers::time::now_ms());
    let text = std::fs::read_to_string(root.join(LOG)).unwrap_or_default();
    let mut list: Vec<Stuck> = text.lines().filter_map(|line| serde_json::from_str(line).ok()).filter(|x: &Stuck| x.blueprint == p.name).collect();
    list.extend(p.orch.stuck.iter().map(|x| Stuck { blueprint: p.name.clone(), title: title(&p, &s, &x.card), ..x.clone() }));
    Ok(report(list, &p.orch.worked, now))
}

fn report(mut list: Vec<Stuck>, worked: &[(u64, u64)], now: u64) -> Value {
    list.retain(|x| within(x.at, x.until, now) > 0);
    list.sort_by_key(|x| std::cmp::Reverse(x.at));
    let mut causes: Vec<(String, u64, u32)> = Vec::new();
    for x in &list {
        let ms = within(x.at, x.until, now);
        match causes.iter_mut().find(|c| c.0 == x.cause) {
            Some(c) => (c.1, c.2) = (c.1 + ms, c.2 + 1),
            None => causes.push((x.cause.clone(), ms, 1)),
        }
    }
    causes.sort_by_key(|c| std::cmp::Reverse(c.1));
    json!({
        "worked_ms": worked.iter().map(|w| within(w.0, w.1, now)).sum::<u64>(),
        "lost_ms": causes.iter().map(|c| c.1).sum::<u64>(),
        "causes": causes.iter().map(|(cause, ms, times)| json!({ "cause": cause, "ms": ms, "times": times })).collect::<Vec<_>>(),
        "events": list.into_iter().take(SHOWN).collect::<Vec<_>>(),
        "file": LOG,
        "now": now,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    const MIN: u64 = 60_000;

    fn board(cards: Vec<Card>) -> (PathBuf, Pipeline) {
        let root = std::env::temp_dir().join(format!("jt-stuck-{}-{}", std::process::id(), rand::random::<u32>()));
        std::fs::create_dir_all(&root).unwrap();
        (root, Pipeline { name: "Toko".into(), cards, ..Pipeline::default() })
    }

    fn card(id: &str, status: &str) -> Card {
        Card { id: id.into(), title: format!("Kartu {id}"), status: status.into(), updated: 10 * MIN, ..Card::default() }
    }

    fn written(root: &Path) -> Vec<Stuck> {
        std::fs::read_to_string(root.join(LOG)).unwrap_or_default().lines().map(|l| serde_json::from_str(l).unwrap()).collect()
    }

    #[test]
    fn waiting_for_the_owner_is_one_line_once_they_decided() {
        let (root, mut p) = board(vec![Card { notes: vec!["REQUIREMENT | warna mana?\nrincian".into()], ..card("ISS-001", "terblokir") }]);
        settle(&root, &mut p, 20 * MIN);
        settle(&root, &mut p, 30 * MIN);
        assert_eq!((p.orch.stuck.len(), written(&root).len()), (1, 0));
        p.cards[0].status = "backlog".into();
        p.orch.by_phone = true;
        settle(&root, &mut p, 40 * MIN);
        let log = written(&root);
        assert!(p.orch.stuck.is_empty() && log.len() == 1);
        assert_eq!((log[0].at, log[0].until, log[0].did.as_str()), (10 * MIN, 40 * MIN, "owner_phone"));
        assert_eq!((log[0].rule.as_str(), log[0].title.as_str()), ("REQUIREMENT | warna mana?", "Kartu ISS-001"));
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn a_pause_of_the_owner_is_not_time_lost() {
        let (root, mut p) = board(vec![card("ISS-001", "terblokir")]);
        settle(&root, &mut p, 12 * MIN);
        p.orch.paused = true;
        settle(&root, &mut p, 13 * MIN);
        settle(&root, &mut p, 900 * MIN);
        assert_eq!(written(&root).iter().map(|x| (x.did.as_str(), x.until)).collect::<Vec<_>>(), [("paused", 13 * MIN)]);
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn a_failed_agent_is_stuck_until_another_session_has_the_card() {
        let (root, mut p) = board(vec![Card { session: "one".into(), work_attempts: 1, ..card("ISS-001", "dikerjakan") }]);
        settle(&root, &mut p, 11 * MIN);
        p.stuck("ISS-001", SILENT, "10 menit tanpa output", "one", 20 * MIN);
        p.stuck("ISS-001", SILENT, "again", "one", 25 * MIN);
        (p.cards[0].status, p.cards[0].session) = ("backlog".into(), String::new());
        settle(&root, &mut p, 30 * MIN);
        assert_eq!(p.orch.stuck.len(), 1);
        (p.cards[0].status, p.cards[0].session) = ("dikerjakan".into(), "two".into());
        settle(&root, &mut p, 45 * MIN);
        let log = written(&root);
        assert_eq!((log[0].until - log[0].at, log[0].did.as_str(), log[0].attempt), (25 * MIN, "again", 1));
        // Worked from 11 to 30, and again since 45.
        assert_eq!(p.orch.worked, [(11 * MIN, 30 * MIN), (45 * MIN, 0)]);
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn a_conflict_lasts_until_the_worker_reports_again() {
        let (root, mut p) = board(vec![Card { session: "one".into(), ..card("ISS-001", "dikerjakan") }]);
        p.event("ISS-001", "early_conflict", &["dev/toko", "checkout.ts"], "");
        p.orch.stuck[0].at = 10 * MIN;
        settle(&root, &mut p, 11 * MIN);
        assert_eq!((p.orch.stuck.len(), p.orch.stuck[0].rule.as_str()), (1, "checkout.ts"));
        p.cards[0].status = "review".into();
        p.cards[0].ai_waiting = true;
        settle(&root, &mut p, 58 * MIN);
        assert_eq!(written(&root).iter().map(|x| (x.did.as_str(), x.until)).collect::<Vec<_>>(), [("merged", 58 * MIN)]);
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn the_report_counts_the_last_day_and_names_the_worst_cause_first() {
        let now = 3 * DAY_MS;
        let entry = |cause: &str, from: u64, to: u64| Stuck { at: now - from * MIN, until: if to == 0 { 0 } else { now - to * MIN }, cause: cause.into(), ..Default::default() };
        let out = report(vec![entry(CONFLICT, 100, 80), entry(LIMIT, 26 * 60, 23 * 60), entry(OWNER_NEEDED, 30, 0), entry(LIMIT, 40 * 60, 30 * 60)],
            &[(now - 25 * 60 * MIN, now - 20 * 60 * MIN), (now - 60 * MIN, 0)], now);
        assert_eq!(out["causes"].as_array().unwrap().iter().map(|c| (c["cause"].as_str().unwrap(), c["ms"].as_u64().unwrap() / MIN)).collect::<Vec<_>>(),
            [(LIMIT, 60), (OWNER_NEEDED, 30), (CONFLICT, 20)]);
        assert_eq!((out["lost_ms"].as_u64().unwrap() / MIN, out["worked_ms"].as_u64().unwrap() / MIN), (110, 5 * 60));
        assert_eq!(out["events"].as_array().unwrap().len(), 3);
        assert_eq!(out["events"][0]["cause"], OWNER_NEEDED);
    }
}
