//! Diagnostic history only. Persisted records never authorize transitions.
use super::*;
use crate::domains::qa;
use crate::domains::usage::sessions::Used;
use std::collections::BTreeMap;

#[derive(Default, Clone, Debug, Serialize, Deserialize)]
#[serde(default)]
pub(super) struct Metrics {
    stage: String,
    since_ms: u64,
    elapsed_ms: BTreeMap<String, u64>,
    last_report: Option<Value>,
    last_desktop_build: Option<Value>,
    pub(super) last_vm_route: Option<String>,
    last_qa_report: Option<String>,
    observed_review_returns: u32,
    observed_qa_returns: u32,
    blocked: bool,
    started_in_progress: bool,
    stale_reports: u32,
    /// Every session that worked on the card, and as what: whose tokens are its.
    #[serde(skip_serializing_if = "BTreeMap::is_empty")]
    runs: BTreeMap<String, String>,
    /// What a session shared with other cards (chain.rs) had used when it came
    /// to this card, and when it went on to the next.
    #[serde(skip_serializing_if = "BTreeMap::is_empty")]
    joined: BTreeMap<String, Used>,
    #[serde(skip_serializing_if = "BTreeMap::is_empty")]
    left: BTreeMap<String, Used>,
    #[serde(skip_serializing_if = "BTreeMap::is_empty")]
    tool_samples: BTreeMap<String, sessions::ToolSample>,
    #[serde(skip_serializing_if = "Option::is_none")]
    observed_hooks: Option<HookTotals>,
}

#[derive(Clone, Default, Debug, Serialize, Deserialize)]
struct HookTotals {
    pre_tool_events: u64,
    file_reads: u64,
    consecutive_same_file: u64,
}

impl Metrics {
    // A worker can report again after review. Count only new events within a
    // session generation, and keep one cursor per role across replacements.
    fn sample(&mut self, role: &str, current: sessions::ToolSample) {
        let previous = self
            .tool_samples
            .insert(role.into(), current)
            .filter(|s| s.generation == current.generation)
            .unwrap_or_default();
        let totals = self.observed_hooks.get_or_insert_with(Default::default);
        totals.pre_tool_events = totals
            .pre_tool_events
            .saturating_add(current.events.saturating_sub(previous.events));
        totals.file_reads = totals
            .file_reads
            .saturating_add(current.reads.saturating_sub(previous.reads));
        totals.consecutive_same_file = totals.consecutive_same_file.saturating_add(
            current
                .consecutive_same_file
                .saturating_sub(previous.consecutive_same_file),
        );
    }
}

fn stage(c: &Card) -> &'static str {
    match c.status.as_str() {
        "backlog" => "backlog",
        "dikerjakan" if c.session.is_empty() => "worker_queue",
        "dikerjakan" => "worker",
        "review" if c.ai_waiting => "review_queue",
        "review" if c.reviewer.is_empty() => "owner_review",
        "review" => "review",
        "qa" if c.tester.is_empty() => "qa_queue",
        "qa" => "qa",
        "terblokir" => "blocked",
        "selesai" => "done",
        _ => "unknown",
    }
}

/// The same with what each session was: worker, review or qa.
pub(super) fn card_runs(c: &Card) -> Vec<(String, String)> {
    c.diagnostics.iter().flat_map(|m| m.runs.clone()).collect()
}

/// Every session that ever worked on the card, reviewed or tested it.
pub(super) fn card_sessions(c: &Card) -> Vec<String> {
    c.diagnostics.iter().flat_map(|m| m.runs.keys().cloned()).collect()
}

impl Metrics {
    fn accrue(&mut self, now: u64) {
        if !self.stage.is_empty() && self.stage != "done" {
            let n = self.elapsed_ms.entry(self.stage.clone()).or_default();
            *n = n.saturating_add(now.saturating_sub(self.since_ms));
        }
    }
}

pub(super) fn observe(c: &mut Card, now: u64) {
    let next = stage(c);
    let m = c.diagnostics.get_or_insert_with(Metrics::default);
    if m.stage.is_empty() {
        m.started_in_progress = !matches!(next, "backlog" | "worker_queue" | "worker");
    }
    for (session, role) in [(&c.session, "worker"), (&c.reviewer, "review"), (&c.tester, "qa")] {
        if !session.is_empty() && !m.runs.contains_key(session) {
            m.runs.insert(session.clone(), role.into());
        }
    }
    if m.stage != next {
        m.accrue(now);
        m.stage = next.into();
        m.since_ms = now;
        m.blocked |= next == "blocked";
    }
}

pub(super) fn current_build(c: &Card) -> Option<Value> {
    if c.vm.is_empty()
        || !qa::bound()
            .iter()
            .any(|(s, v)| s == &c.tester && v == &c.vm)
    {
        return None;
    }
    let mut b = qa::build_observation(&c.vm, &c.tester)?;
    b["issue_id"] = json!(c.id);
    b["qa_attempt"] = json!(c.qa_attempts);
    b["execution_id"] = json!(c.tester);
    b["assignment_revision"] = json!(c.qa_revision);
    b["assignment_tree"] = json!(c.verification_tree);
    Some(b)
}

pub(super) fn capture_build(c: &mut Card) {
    if let Some(b) = current_build(c) {
        c.diagnostics
            .get_or_insert_with(Metrics::default)
            .last_desktop_build = Some(b);
    }
}

pub(super) fn contradicts_pass(build: Option<&Value>) -> bool {
    build.is_some_and(|b| b["job"] != "opened")
}

pub(super) fn report(c: &mut Card, session: &str, status: &str, note: &str, build: Option<Value>) {
    let role = stage(c);
    let m = c.diagnostics.get_or_insert_with(Metrics::default);
    let check = if convergence::failed_check(note) {
        "agent_reported_failure_unverified"
    } else if convergence::passed_check(note) {
        "agent_reported_unverified"
    } else {
        "unavailable"
    };
    let tools = sessions::observed_tools(session);
    if let Some(sample) = tools {
        m.sample(role, sample);
    }
    m.last_report = Some(json!({
        "stage": role, "execution_id": session, "reported_status": status,
        "verification": check, "observed_session_pre_tool_hooks": tools.map(|s| s.events),
        "work_attempt": c.work_attempts, "review_attempt": c.review_attempts, "qa_attempt": c.qa_attempts,
        "recorded_ms": crate::helpers::time::now_ms()
    }));
    if role == "qa" {
        m.last_qa_report = Some(status.into());
        if let Some(b) = build {
            m.last_desktop_build = Some(b);
        }
        if status == "revisi" {
            m.observed_qa_returns = m.observed_qa_returns.saturating_add(1);
        }
    } else if role == "review" && status == "revisi" {
        m.observed_review_returns = m.observed_review_returns.saturating_add(1);
    }
}

/// Stage, reported status and time of the card's last report.
pub(super) fn last_report(c: &Card) -> Option<(String, String, u64)> {
    let last = c.diagnostics.as_ref()?.last_report.as_ref()?;
    let text = |key: &str| last[key].as_str().map(str::to_string);
    Some((text("stage")?, text("reported_status")?, last["recorded_ms"].as_u64()?))
}

pub(super) fn stale_report(c: &mut Card, session: &str, status: &str, note: &str) {
    report(c, session, status, note, None);
    let m = c.diagnostics.as_mut().unwrap();
    m.stale_reports = m.stale_reports.saturating_add(1);
    if let Some(last) = &mut m.last_report {
        last["disposition"] = json!("rejected_stale");
    }
}

/// The card's worker goes on with another card: what it used so far is this card's.
pub(super) fn left(c: &mut Card, session: &str, used: &Used) {
    c.diagnostics.get_or_insert_with(Metrics::default).left.insert(session.into(), used.clone());
}

/// The card gets a worker that did another card before: counted from here on.
pub(super) fn joined(c: &mut Card, session: &str, used: &Used) {
    let m = c.diagnostics.get_or_insert_with(Metrics::default);
    m.joined.insert(session.into(), used.clone());
    if let Some(sample) = sessions::observed_tools(session) {
        m.tool_samples.insert("worker".into(), sample);
    }
}

/// The sessions whose logs the summary wants read.
pub(super) fn runs(p: &Pipeline) -> impl Iterator<Item = String> + '_ {
    p.cards.iter().filter_map(|c| c.diagnostics.as_ref()).flat_map(|m| m.runs.keys().cloned())
}

/// What the card's sessions used, as their CLIs logged it; `unread` of its
/// `sessions` have no readable log (yet). Null when none has.
fn usage(m: &Metrics, kept: impl Fn(&str) -> Option<Used>) -> Value {
    let mut total = Used::default();
    let mut roles: BTreeMap<&str, u64> = BTreeMap::new();
    let mut read = 0;
    for (session, role) in &m.runs {
        let mut whole = m.left.get(session).cloned().or_else(|| kept(session));
        if let (Some(used), Some(before)) = (&mut whole, m.joined.get(session)) {
            used.take(before);
        }
        let Some(used) = whole.filter(|u| u.calls > 0) else { continue };
        read += 1;
        *roles.entry(role).or_default() += used.input + used.output + used.cache_read + used.cache_write;
        total.add(&used);
    }
    if read == 0 {
        return Value::Null;
    }
    json!({
        "calls": total.calls, "input": total.input, "output": total.output,
        "cache_read": total.cache_read, "cache_write": total.cache_write, "cost": total.cost,
        "roles": roles, "sessions": m.runs.len(), "unread": m.runs.len() - read,
    })
}

/// How a note starts when the owner asked for changes (kanban::card_revise).
pub(super) const OWNER_RETURN: &str = "Pemilik meminta revisi: ";

pub(super) fn summary(p: &Pipeline, now: u64) -> Vec<Value> {
    p.cards.iter().map(|c| {
        let mut m = c.diagnostics.clone();
        if let Some(metric) = &mut m { metric.accrue(now); }
        let times = m.as_ref().map(|v| &v.elapsed_ms);
        let total = |keys: &[&str]| times.map(|t| keys.iter().filter_map(|k| t.get(*k))
            .copied().fold(0u64, u64::saturating_add));
        let first = m.as_ref().filter(|v| !v.started_in_progress && c.status == "selesai" && c.work_attempts > 0)
            .map(|v| c.work_attempts == 1 && c.review_attempts <= 1 && c.qa_attempts <= 1 &&
                c.recoveries == 0 && c.revisions == 0 && c.qa_fails == 0 && c.merge_conflicts == 0 &&
                !v.blocked && v.stale_reports == 0 && c.retries == 0 && c.qa_tries == 0 && v.observed_review_returns == 0 && v.observed_qa_returns == 0);
        json!({
            "issue_id": c.id, "labels": c.labels, "level": c.level, "status": c.status,
            "attempts": c.work_attempts, "reviews": c.review_attempts, "qa_attempts": c.qa_attempts,
            "revisions": c.revisions, "qa_fails": c.qa_fails, "recoveries": c.recoveries,
            "observed_hooks": m.as_ref().and_then(|v| v.observed_hooks.as_ref()),
            "stale_reports": m.as_ref().map(|v| v.stale_reports),
            "qa_retries": c.qa_tries, "worker_retries": c.retries,
            "conflicts": c.merge_conflicts, "first_pass": first, "stage_ms": times,
            "execution_ms": total(&["worker","review","qa"]),
            "queue_ms": total(&["worker_queue","review_queue","qa_queue"]),
            "review_rejections": c.rejections.iter().filter(|r| r.source == "review").count(),
            "qa_rejections": c.rejections.iter().filter(|r| r.source == "qa").count(),
            "owner_returns": c.notes.iter().filter(|n| n.starts_with(OWNER_RETURN)).count(),
            "usage": m.as_ref().map_or(Value::Null, |v| usage(v, crate::domains::usage::sessions::kept)),
            "confirmed_defects": "unavailable", "model_calls": "unavailable",
            "input_tokens": "unavailable", "output_tokens": "unavailable", "provider_cost": "unavailable",
            "inner_command_exit": "unsupported_by_pty"
        })
    }).collect()
}

#[test]
fn timing_survives_restart_and_stops_at_done() {
    let mut c: Card =
        serde_json::from_value(json!({"id":"X","title":"test","status":"qa"})).unwrap();
    observe(&mut c, 100);
    c.tester = "session".into();
    observe(&mut c, 120);
    c = serde_json::from_value(serde_json::to_value(c).unwrap()).unwrap();
    observe(&mut c, 140);
    c.status = "selesai".into();
    observe(&mut c, 160);
    let p = Pipeline {
        cards: vec![c],
        ..Default::default()
    };
    let row = &summary(&p, 500)[0];
    assert_eq!(row["queue_ms"], 20);
    assert_eq!(row["execution_ms"], 40);
    assert!(row["first_pass"].is_null());
}

#[test]
fn a_card_counts_every_session_that_worked_on_it() {
    let mut c = Card { status: "dikerjakan".into(), session: "w1".into(), ..Default::default() };
    observe(&mut c, 1);
    c.session = "w2".into();
    observe(&mut c, 2);
    (c.status, c.reviewer) = ("review".into(), "r1".into());
    observe(&mut c, 3);
    let m = c.diagnostics.unwrap();
    let kept = |id: &str| (id != "w2").then(|| Used { calls: 2, input: 10, output: 5, cost: (id == "r1").then_some(0.5), ..Default::default() });
    let u = usage(&m, kept);
    assert_eq!((&u["calls"], &u["input"], &u["cost"], &u["sessions"], &u["unread"]), (&json!(4), &json!(20), &json!(0.5), &json!(3), &json!(1)));
    assert_eq!(u["roles"], json!({ "worker": 15, "review": 15 }));
    assert!(usage(&m, |_| None).is_null());
}

#[test]
fn a_session_shared_by_two_cards_is_counted_once() {
    let used = |n: u64| Used { calls: n, input: n * 10, ..Default::default() };
    let mut cards = [Card::default(), Card::default()];
    for c in &mut cards {
        (c.status, c.session) = ("dikerjakan".into(), "w".into());
        observe(c, 1);
    }
    let [one, two] = &mut cards;
    left(one, "w", &used(3));
    joined(two, "w", &used(3));
    let calls = |c: &Card| usage(c.diagnostics.as_ref().unwrap(), |_| Some(used(8)))["calls"].as_u64();
    assert_eq!((calls(one), calls(two)), (Some(3), Some(5)));
}

#[test]
fn owner_returns_are_counted() {
    let mut p = Pipeline::default();
    p.cards.push(Card { notes: vec![format!("{OWNER_RETURN}warna"), "selesai: warna".into(), format!("{OWNER_RETURN}teks")], ..Default::default() });
    assert_eq!(summary(&p, 0)[0]["owner_returns"], 2);
}

#[test]
fn only_live_desktop_job_can_contradict_qa() {
    assert!(!contradicts_pass(None));
    for job in ["failed", "running"] {
        assert!(contradicts_pass(Some(&json!({"job":job}))));
    }
    assert!(!contradicts_pass(Some(&json!({"job":"opened"}))));
}

#[test]
#[ignore = "local measurement, run with --ignored --nocapture"]
fn diagnostics_overhead() {
    let mut p = Pipeline::default();
    for id in 0..100 {
        p.cards.push(Card {
            id: id.to_string(),
            status: "dikerjakan".into(),
            session: format!("s{id}"),
            ..Default::default()
        });
    }
    let encoded = |p: &Pipeline| {
        let start = std::time::Instant::now();
        let mut sizes = 0;
        for _ in 0..20 {
            sizes += serde_json::to_vec_pretty(p).unwrap().len();
        }
        eprintln!(
            "100 cards pretty JSON bytes={} mean_us={}",
            sizes / 20,
            start.elapsed().as_micros() / 20
        );
    };
    encoded(&p);
    for c in &mut p.cards {
        observe(c, 100);
    }
    let start = std::time::Instant::now();
    for t in 1..=1000 {
        for c in &mut p.cards {
            observe(c, 100 + t);
        }
    }
    eprintln!(
        "100 cards observe mean_ns={}",
        start.elapsed().as_nanos() / 1000
    );
    encoded(&p);
    let start = std::time::Instant::now();
    for _ in 0..20 {
        std::hint::black_box(summary(&p, 1200));
    }
    eprintln!(
        "100 cards summary mean_us={}",
        start.elapsed().as_micros() / 20
    );
}

#[test]
fn hook_deltas_survive_replay_review_and_replacement() {
    use sessions::ToolSample;
    let mut m = Metrics::default();
    assert!(m.observed_hooks.is_none());
    let first = ToolSample {
        generation: 1,
        events: 6,
        reads: 3,
        consecutive_same_file: 1,
    };
    m.sample("worker", first);
    m.sample("worker", first);
    m.sample(
        "review",
        ToolSample {
            generation: 2,
            events: 2,
            ..Default::default()
        },
    );
    let mut m: Metrics = serde_json::from_value(serde_json::to_value(m).unwrap()).unwrap();
    m.sample("worker", ToolSample { events: 8, ..first });
    m.sample(
        "worker",
        ToolSample {
            generation: 3,
            events: 1,
            ..Default::default()
        },
    );
    let totals = m.observed_hooks.unwrap();
    assert_eq!(
        (
            totals.pre_tool_events,
            totals.file_reads,
            totals.consecutive_same_file
        ),
        (11, 3, 1)
    );
    assert_eq!(m.tool_samples.len(), 2);
}
