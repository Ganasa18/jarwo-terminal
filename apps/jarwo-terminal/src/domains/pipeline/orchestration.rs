//! How agents run a workspace's issues (the Orkestrasi agen page): one set of
//! settings per workspace, `.jarwo/orchestration.json`, that every blueprint's
//! Kanban follows. A mode (manual, semi, dark) fills the rest; each part can be
//! changed after.
//!
//! The decisions here are plain functions (what happens to a card after a
//! report, which agent takes it), so they are tested without starting agents.

use super::*;

pub const MODES: [&str; 3] = ["manual", "semi", "dark"];
/// After the worker reports done: the owner reviews, an AI reviewer does, or done at once.
pub const AFTER_DONE: [&str; 3] = ["review", "ai", "selesai"];
/// When a card is blocked: stop and tell the owner, or try once more in a new session.
pub const ON_BLOCKED: [&str; 2] = ["stop", "retry"];
/// How many times the AI reviewer may send a card back before the owner decides.
pub const MAX_REVISIONS: u32 = 3;
/// How many new sessions a blocked card gets before the owner decides.
pub const MAX_RETRIES: u32 = 1;

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct LabelRule {
    pub label: String,
    pub agent: String,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(default)]
pub struct Orchestration {
    pub mode: String,
    /// The agent that works on cards; the generator, then a blueprint's own
    /// choice, when empty.
    pub executor: String,
    /// The AI reviewer of finished cards (after_done "ai").
    pub reviewer: String,
    /// Workers at once (the Dikerjakan queue).
    pub parallel: u32,
    /// AI reviewers at once (the review queue).
    pub review_parallel: u32,
    /// Agent sessions at once over every queue, so the PC stays light.
    pub max_sessions: u32,
    /// Testing in a Docker VM after review (the QA queue).
    pub qa: Qa,
    /// A card with this label goes to this agent instead.
    pub labels: Vec<LabelRule>,
    /// The orchestrator starts by itself once the issues are written.
    pub auto_start: bool,
    pub after_done: String,
    pub on_blocked: String,
    /// Each card on its own git branch, issue/ISS-007.
    pub branch_per_issue: bool,
    /// The most cards one agent does in a row as one package (package.rs).
    pub package_max: u32,
    /// Every card done: one more checks them together before the main branch.
    pub final_check: bool,
    /// The worker runs the tests before reporting done.
    pub tests_required: bool,
    /// Pause when the agent's 5-hour usage reaches this percent; 0 = never.
    pub quota_pause: u32,
    /// Stop after this many cards blocked in a row; 0 = never.
    pub stop_after_blocked: u32,
    /// Tell the phone when the owner is needed.
    pub notify: bool,
    /// The blueprint review gates' AI reviewers, per stage (prd, alur, ui).
    pub reviewers: HashMap<String, Vec<String>>,
    /// The issue generator.
    pub generator: String,
    /// Model per tugas: the configs that can be picked as "config:<name>" (levels.rs).
    pub models: levels::Models,
    /// Reviewers get a finished card's history and agents may search it
    /// (kanban_baca query). Off: agents see no history at all.
    pub memory: bool,
}

/// Each queue runs this many sessions at once until the owner raises it.
pub const QUEUE_DEFAULT: u32 = 3;
/// QA VMs at once: one, so the PC is not filled with VMs until the owner raises it.
pub const QA_VMS_DEFAULT: u32 = 1;
/// How a passed card is sent on: by the files it changed, or every card to QA.
pub const QA_ROUTES: [&str; 2] = ["auto", "all"];
pub const QA_SCREENS: [&str; 3] = ["1280x800", "1440x900", "390x844"];

/// QA: an agent with computer use tests a card that passed review in a
/// Docker VM of its own (domains/qa), apart from the owner's PC.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(default)]
pub struct Qa {
    /// Passed cards go through QA (by `route`); off, they are done at once.
    pub enabled: bool,
    /// The tester; the AI reviewer, then the executor, when empty.
    pub agent: String,
    pub route: String,
    /// VMs (and testers) at once.
    pub parallel: u32,
    pub ram_gb: u32,
    pub cpus: u32,
    pub disk_gb: u32,
    pub screen: String,
    /// Where the app is opened, as the VM sees the PC.
    pub app_url: String,
    /// QA sends a card back this many times, then the owner decides.
    pub max_fails: u32,
    /// Recordings are kept this many days.
    pub keep_days: u32,
}

impl Default for Qa {
    fn default() -> Self {
        Qa {
            enabled: false, agent: String::new(), route: "auto".into(), parallel: QA_VMS_DEFAULT, ram_gb: 4, cpus: 2, disk_gb: 10,
            screen: QA_SCREENS[0].into(), app_url: "http://host.docker.internal:3000".into(), max_fails: 2, keep_days: 14,
        }
    }
}

impl Default for Orchestration {
    fn default() -> Self {
        preset("semi", Orchestration {
            mode: String::new(), executor: String::new(), reviewer: String::new(), parallel: QUEUE_DEFAULT,
            review_parallel: QUEUE_DEFAULT, max_sessions: 8, qa: Qa::default(), labels: Vec::new(),
            auto_start: false, after_done: String::new(), on_blocked: String::new(), branch_per_issue: true, package_max: 4, final_check: true, tests_required: true,
            quota_pause: 85, stop_after_blocked: 3, notify: true, reviewers: HashMap::new(), generator: String::new(),
            models: levels::Models::default(), memory: true,
        })
    }
}

/// A mode's own choices over the rest of `s` (its agents stay).
pub fn preset(mode: &str, mut s: Orchestration) -> Orchestration {
    s.mode = mode.to_string();
    match mode {
        "manual" => {
            s.auto_start = false;
            s.after_done = "review".into();
            s.on_blocked = "stop".into();
        }
        "dark" => {
            s.auto_start = true;
            s.after_done = "ai".into();
            s.on_blocked = "retry".into();
        }
        _ => {
            s.mode = "semi".into();
            s.auto_start = true;
            s.after_done = "review".into();
            s.on_blocked = "stop".into();
        }
    }
    s
}

fn file(root: &Path) -> PathBuf {
    root.join(".jarwo").join("orchestration.json")
}

/// The workspace's settings; the defaults (semi-automatic) when none were saved.
pub fn orchestration(root: &Path) -> Orchestration {
    std::fs::read_to_string(file(root)).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default()
}

pub fn orchestration_save(root: &Path, mut s: Orchestration) -> Result<Value, String> {
    if !MODES.contains(&s.mode.as_str()) { return Err(format!("mode: {}", MODES.join(", "))); }
    if !AFTER_DONE.contains(&s.after_done.as_str()) { return Err(format!("setelah selesai: {}", AFTER_DONE.join(", "))); }
    if !ON_BLOCKED.contains(&s.on_blocked.as_str()) { return Err(format!("saat terblokir: {}", ON_BLOCKED.join(", "))); }
    if s.reviewers.keys().any(|key| !STAGES.contains(&key.as_str())) || s.reviewers.values().any(|r| !r.is_empty() && !(2..=MAX_REVIEWERS).contains(&r.len())) {
        return Err("Setiap voting memerlukan 2–5 reviewer.".into());
    }
    if s.after_done == "ai" && s.reviewer.trim().is_empty() {
        return Err("Pilih AI reviewer kartu untuk mode dark factory.".into());
    }
    s.parallel = s.parallel.clamp(1, MAX_PARALLEL);
    s.review_parallel = s.review_parallel.clamp(1, MAX_PARALLEL);
    s.max_sessions = s.max_sessions.clamp(1, 3 * MAX_PARALLEL);
    if !QA_ROUTES.contains(&s.qa.route.as_str()) { return Err(format!("QA: {}", QA_ROUTES.join(", "))); }
    if !QA_SCREENS.contains(&s.qa.screen.as_str()) { return Err(format!("layar VM: {}", QA_SCREENS.join(", "))); }
    s.qa.parallel = s.qa.parallel.clamp(1, MAX_PARALLEL);
    s.qa.ram_gb = s.qa.ram_gb.clamp(2, 32);
    s.qa.cpus = s.qa.cpus.clamp(1, 16);
    s.qa.disk_gb = s.qa.disk_gb.clamp(5, 100);
    s.qa.max_fails = s.qa.max_fails.min(5);
    s.qa.keep_days = s.qa.keep_days.clamp(1, 90);
    s.qa.app_url = s.qa.app_url.trim().to_string();
    if !(s.qa.app_url.starts_with("http://") || s.qa.app_url.starts_with("https://")) {
        return Err("Alamat app untuk QA harus diawali http:// atau https://".into());
    }
    s.quota_pause = s.quota_pause.min(100);
    if !package::PACKAGE_SIZES.contains(&s.package_max) { return Err("Kartu per paket: 2, 3, 4 atau 6.".into()); }
    levels::clean(&mut s.models)?;
    s.labels.retain(|r| !r.label.trim().is_empty() && !r.agent.trim().is_empty());
    for r in &mut s.labels {
        r.label = r.label.trim().to_lowercase();
    }
    let path = file(root);
    std::fs::create_dir_all(path.parent().unwrap()).map_err(|e| e.to_string())?;
    std::fs::write(&path, serde_json::to_string_pretty(&s).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
    crate::infra::events::emit(json!({ "type": "orchestration_changed", "root": root.display().to_string() }));
    Ok(serde_json::to_value(&s).unwrap_or_default())
}

/// The agent for a card: one asked for, a label's agent, the executor, what
/// this blueprint ran before, the generator. Empty when none is known.
pub fn agent_for(s: &Orchestration, p: &Pipeline, card: &Card, asked: &str) -> String {
    let by_label = s.labels.iter().find(|r| card.labels.iter().any(|l| l.eq_ignore_ascii_case(&r.label))).map(|r| r.agent.as_str());
    [Some(asked), by_label, Some(s.executor.as_str()), Some(p.orch.agent.as_str()), Some(p.settings.worker.as_str()), Some(s.generator.as_str()), Some(p.settings.generator.as_str())]
        .into_iter()
        .flatten()
        .map(str::trim)
        .find(|a| !a.is_empty())
        .unwrap_or_default()
        .to_string()
}

/// What happens to a card after a report.
#[derive(Debug, PartialEq)]
pub enum Next {
    /// To this status, nothing started. "terblokir" is a stop only when the
    /// card has no result to use instead (versions.rs).
    Status(&'static str),
    /// Terblokir, whatever results there are: the owner stopped it, or what
    /// happened cannot be told.
    Halt,
    /// Passed review: into the QA queue or done, by the QA route (qa_flow.rs).
    Passed,
    /// The project's tests failed when Jarwo ran them: back to the worker with the output.
    TestFail,
    /// QA found problems: back to the worker with them (count it as a QA fail).
    QaFail,
    /// Into Review, with an AI reviewer started on it.
    AiReview,
    /// Back to the worker with what to change (count it as a revision).
    Revise,
    /// A new worker session, the block noted (count it as a retry).
    Retry,
}

/// The worker reported `status` ("selesai" or "terblokir").
pub fn after_worker(s: &Orchestration, card: &Card, status: &str) -> Next {
    match status {
        // The owner's choice, unless no card waits for them: then the agent's, noted on the card.
        "selesai" if card.decision && !ai_reviews(s) => Next::Status("review"),
        "selesai" => match s.after_done.as_str() {
            "selesai" => Next::Passed,
            "ai" if !s.reviewer.trim().is_empty() => Next::AiReview,
            _ => Next::Status("review"),
        },
        "terblokir" if s.on_blocked == "retry" && card.retries < MAX_RETRIES => Next::Retry,
        "terblokir" => Next::Status("terblokir"),
        "review" => Next::Status("review"),
        _ => Next::Status("dikerjakan"),
    }
}

/// Finished cards go to an AI reviewer (dark factory with a reviewer chosen).
pub(super) fn ai_reviews(s: &Orchestration) -> bool {
    s.after_done == "ai" && !s.reviewer.trim().is_empty()
}

/// Revisions before the best version is used, or in Review with the owner before they decide.
pub(super) fn revisions_allowed(_card: &Card) -> u32 {
    MAX_REVISIONS
}

/// The AI reviewer reported `status` ("selesai" passes, "revisi" sends it back).
pub fn after_reviewer(card: &Card, status: &str) -> Next {
    match status {
        "selesai" => Next::Passed,
        "revisi" if card.revisions < revisions_allowed(card) => Next::Revise,
        // No revision left, or the reviewer could not finish: the best version so far, if any (versions.rs).
        _ => Next::Status("terblokir"),
    }
}

/// The QA tester reported `status` ("selesai" passes, "revisi" sends it back).
pub fn after_tester(s: &Orchestration, card: &Card, status: &str) -> Next {
    match status {
        "selesai" => Next::Status("selesai"),
        "revisi" if card.qa_fails < s.qa.max_fails => Next::QaFail,
        // Sent back as often as allowed, or the tester could not finish: the owner decides.
        _ => Next::Status("terblokir"),
    }
}

/// The QA tester: its own, the AI reviewer, the executor.
pub fn tester_for(s: &Orchestration, p: &Pipeline, card: &Card) -> String {
    [s.qa.agent.as_str(), s.reviewer.as_str()].into_iter().map(str::trim).find(|a| !a.is_empty()).map(String::from).unwrap_or_else(|| agent_for(s, p, card, ""))
}

/// The agent's 5-hour usage in percent, when the status bar knows it; a week
/// that is used up counts as well, and `OUT` when a session met the limit.
pub fn quota_used(agent: &str, model: &str) -> Option<f64> {
    if out_ms(agent, model).is_some() {
        return Some(OUT);
    }
    let p = provider(agent)?;
    if p.week.is_some_and(|w| w.used_percent >= 100.0) {
        return Some(100.0);
    }
    p.session.map(|w| w.used_percent)
}

/// The owner is needed (blocked, stopped, all done): the window shows it, a
/// connected phone is told when the workspace asks for it.
pub(super) fn attention(root: &Path, name: &str, text: &str) {
    let root_text = root.display().to_string();
    if let Some(app) = app() {
        let _ = app.emit_to(crate::infra::events::WINDOW, "flow-attention", json!({ "root": root_text, "name": name, "text": text }));
    }
    if orchestration(root).notify {
        crate::infra::events::emit(json!({ "type": "pipeline_attention", "root": root_text, "name": name.trim(), "text": text }));
    }
}
