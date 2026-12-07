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
pub const MAX_REVISIONS: u32 = 2;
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
    pub parallel: u32,
    /// A card with this label goes to this agent instead.
    pub labels: Vec<LabelRule>,
    /// The orchestrator starts by itself once the issues are written.
    pub auto_start: bool,
    pub after_done: String,
    pub on_blocked: String,
    /// Each card on its own git branch, issue/ISS-007.
    pub branch_per_issue: bool,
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
}

impl Default for Orchestration {
    fn default() -> Self {
        preset("semi", Orchestration {
            mode: String::new(), executor: String::new(), reviewer: String::new(), parallel: 2, labels: Vec::new(),
            auto_start: false, after_done: String::new(), on_blocked: String::new(), branch_per_issue: true, tests_required: true,
            quota_pause: 85, stop_after_blocked: 3, notify: true, reviewers: HashMap::new(), generator: String::new(),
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
    s.quota_pause = s.quota_pause.min(100);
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
    /// To this status, nothing started.
    Status(&'static str),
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
        "selesai" => match s.after_done.as_str() {
            "selesai" => Next::Status("selesai"),
            "ai" if !s.reviewer.trim().is_empty() => Next::AiReview,
            _ => Next::Status("review"),
        },
        "terblokir" if s.on_blocked == "retry" && card.retries < MAX_RETRIES => Next::Retry,
        "terblokir" => Next::Status("terblokir"),
        "review" => Next::Status("review"),
        _ => Next::Status("dikerjakan"),
    }
}

/// The AI reviewer reported `status` ("selesai" passes, "revisi" sends it back).
pub fn after_reviewer(card: &Card, status: &str) -> Next {
    match status {
        "selesai" => Next::Status("selesai"),
        "revisi" if card.revisions < MAX_REVISIONS => Next::Revise,
        // Sent back twice already, or the reviewer could not finish: the owner decides.
        _ => Next::Status("terblokir"),
    }
}

/// The agent's 5-hour usage in percent, when the status bar knows it.
pub fn quota_used(agent: &str) -> Option<f64> {
    let usage = crate::domains::usage::read(crate::helpers::time::now_ms());
    let provider = if agent.starts_with("claude") { usage.claude } else if agent.starts_with("codex") { usage.codex } else { None };
    provider?.session.map(|w| w.used_percent)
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
