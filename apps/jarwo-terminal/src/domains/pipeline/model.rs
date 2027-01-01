//! The pipeline's data, as pipeline.json keeps it: the three review gates,
//! the Kanban's cards, the orchestrator and the agents chosen for each job.

use super::*;

pub(super) const FILE: &str = "pipeline.json";
pub const STAGES: [&str; 3] = ["prd", "alur", "ui"];
pub(super) const VERDICTS: [&str; 3] = ["setuju", "revisi", "tolak"];
pub(super) const PRIORITIES: [&str; 4] = ["P0", "P1", "P2", "P3"];
pub(super) const CARD_STATUS: [&str; 6] = ["backlog", "dikerjakan", "review", "qa", "selesai", "terblokir"];
pub(super) const OWNER: &str = "pemilik";
pub(super) const MAX_CARDS: usize = 80;
/// The most sessions one queue may run at once (each queue: orchestration.rs).
pub(super) const MAX_PARALLEL: u32 = 8;
pub(super) const MAX_REVIEWERS: usize = 5;
pub(super) const KEEP_LOG: usize = 80;
pub(super) const TICK: Duration = Duration::from_secs(3);

fn is_zero(n: &u32) -> bool {
    *n == 0
}

#[derive(Serialize, Deserialize, Clone, Default, Debug)]
pub struct Vote {
    /// A session id, or "pemilik".
    pub reviewer: String,
    #[serde(default)]
    pub agent: String,
    pub verdict: String,
    #[serde(default)]
    pub notes: String,
    #[serde(default)]
    pub findings: Vec<String>,
    #[serde(default)]
    pub at: u64,
}

#[derive(Serialize, Deserialize, Clone, Default, Debug)]
pub struct Round {
    pub round: u32,
    pub mode: String,
    pub status: String,
    pub votes: Vec<Vote>,
    pub at: u64,
}

#[derive(Serialize, Deserialize, Clone, Default, Debug)]
pub struct Review {
    #[serde(default)]
    pub platform: String,
    #[serde(default)]
    pub revision_sent_to: String,
    #[serde(default)]
    pub revision_sent_at: u64,
    /// "manusia" or "ai".
    #[serde(default)]
    pub mode: String,
    /// The reviewer sessions of this round (mode ai).
    #[serde(default)]
    pub reviewers: Vec<String>,
    #[serde(default)]
    pub round: u32,
    #[serde(default)]
    pub votes: Vec<Vote>,
    /// belum · berjalan · disetujui · revisi · ditolak · seri · dilewati
    #[serde(default)]
    pub status: String,
    /// ui: the design's name on the canvas.
    #[serde(default)]
    pub target: String,
    #[serde(default)]
    pub history: Vec<Round>,
}

#[derive(Serialize, Deserialize, Clone, Default, Debug)]
pub struct Card {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(super) diagnostics: Option<super::diagnostics::Metrics>,
    pub id: String,
    pub title: String,
    #[serde(default)]
    pub body: String,
    #[serde(default)]
    pub criteria: Vec<String>,
    #[serde(default)]
    pub priority: String,
    #[serde(default)]
    pub deps: Vec<String>,
    #[serde(default)]
    pub labels: Vec<String>,
    #[serde(default)]
    pub estimate: String,
    /// The part of the product it changes: cards of one module are a package (package.rs).
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub module: String,
    /// kecil · sedang · besar, by the generator; small ones are merged (grouping.rs).
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub size: String,
    /// The owner's own choice of what it is worked with (grouping.rs).
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub group: String,
    /// The files it creates or changes, as the generator saw them ("src/pay/" for a folder).
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub files: Vec<String>,
    /// Needs a choice of the owner: worked alone, never in a package.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub decision: bool,
    /// Which time the owner asked for issues: later ones make packages of their own.
    #[serde(default, skip_serializing_if = "is_zero")]
    pub batch: u32,
    /// The check of all cards together, added by Jarwo when they are done.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub last_check: bool,
    /// backlog · dikerjakan · review · qa · selesai · terblokir
    #[serde(default)]
    pub status: String,
    /// The agent session working on it.
    #[serde(default)]
    pub session: String,
    #[serde(default)]
    pub notes: Vec<String>,
    /// The agent, model and effort of each session it had (cast.rs).
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub cast: Vec<super::cast::Cast>,
    /// Who did what and when, for the owner (steps.rs).
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub steps: Vec<super::steps::Step>,
    #[serde(default)]
    pub updated: u64,
    /// The AI reviewer session checking it (orchestration after_done "ai").
    #[serde(default)]
    pub reviewer: String,
    /// Times the AI reviewer sent it back.
    #[serde(default)]
    pub revisions: u32,
    /// The AI reviewer's last findings, and the commit the work was at then:
    /// a re-review checks only those, in the changes since.
    #[serde(default)]
    pub findings: String,
    #[serde(default)]
    pub reviewed: String,
    /// New sessions after it was blocked.
    #[serde(default)]
    pub retries: u32,
    /// Waits in Review for a free AI reviewer (the review queue was full).
    #[serde(default)]
    pub ai_waiting: bool,
    /// AI reviewers in a row that ended without a verdict on this work.
    #[serde(default)]
    pub review_tries: u32,
    /// The QA session testing it in a VM (status "qa"); empty while it waits in the QA queue.
    #[serde(default)]
    pub tester: String,
    /// The Docker VM of that QA run.
    #[serde(default)]
    pub vm: String,
    /// Times QA sent it back.
    #[serde(default)]
    pub qa_fails: u32,
    /// Lifetime recovery count across QA sessions and reassignments.
    #[serde(default)]
    pub qa_tries: u32,
    /// Persist across queue transitions, agent replacements and restarts.
    #[serde(default)]
    pub recoveries: u32,
    #[serde(default)]
    pub last_failure: String,
    /// Lookup key only. Never trust board JSON as a scanner verdict.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub security_revision: String,
    /// Transaction-local binding for an enforced automatic merge.
    #[serde(skip)]
    pub security_head: Option<String>,
    #[serde(default)]
    pub merge_conflicts: u32,
    /// The owner approved it; only a conflict with the dev branch is left (approval.rs).
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub approved: bool,
    /// The results of its worker, each a commit of its branch (versions.rs).
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub versions: Vec<Version>,
    /// The version the review chose, and why in a sentence or two.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub pick: Option<usize>,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub pick_why: String,
    /// The version its worker goes on from now.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub base: Option<usize>,
    /// The version that is in the dev branch.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub used: Option<usize>,
    /// Why its reviewers let a changed test or rule pass (test_edits.rs). Never a worker's words.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub reasons: Vec<String>,
    /// Its version was chosen without the owner; only a conflict with the dev branch is left.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub settled: bool,
    /// What its revisions asked for, after the generator wrote it (asks.rs).
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub asked: Vec<super::asks::Ask>,
    /// What is still open in the version that is used.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub left: Vec<Left>,
    /// Its best result is being merged instead of a stop: a second stop is one.
    #[serde(skip)]
    pub landing: bool,
    #[serde(default)]
    pub work_attempts: u32,
    #[serde(default)]
    pub review_attempts: u32,
    #[serde(default)]
    pub qa_attempts: u32,
    #[serde(default)]
    pub qa_revision: String,
    /// Git commit under AI review. Separate from the base of a re-review diff.
    #[serde(default)]
    pub review_revision: String,
    /// Content at verifier start, including local edits in a shared checkout.
    #[serde(default)]
    pub verification_tree: String,
    #[serde(default)]
    pub verification_context: String,
    /// Historical provenance only. Never consumed by verification or approvals.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub completion_evidence: Option<CompletionEvidence>,
    /// What the owner told agents to forget (Orkestrasi > Memori agen): note
    /// references (history.rs), or "*" for the whole card. The notes stay on
    /// the card for the owner; only agent retrieval skips them.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub forgotten: Vec<String>,
    /// Rejected proposals reference the original evidence in notes.
    #[serde(default)]
    pub rejections: Vec<Rejection>,
    /// The QA runs' recordings, relative to the workspace (.jarwo/qa/…).
    #[serde(default)]
    pub recordings: Vec<String>,
    /// What the agent that passed it (worker or AI reviewer) said QA needs:
    /// "vm", "tanpa_vm", or empty. Used when Jev is off or unsure.
    #[serde(default)]
    pub qa_hint: String,
    #[serde(default)]
    pub qa_why: String,
    /// The level of its model config (levels.rs): set when the issue was written or the card started.
    #[serde(default)]
    pub level: String,
    /// Why that level: Jev and how sure, a label, the fallback.
    #[serde(default)]
    pub level_why: String,
    /// The worktree Jarwo made for its branch (branches.rs); removed once it is done.
    #[serde(default)]
    pub folder: String,
    /// The cards done just before it in the same session, on this same branch
    /// (chain.rs): reviewed and merged with it, then emptied.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub chain: Vec<String>,
    /// The first card of the chain it was merged with: its work is on that branch.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub on_branch: String,
    /// The cards of its package tested in its QA run, done or sent back with it.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub qa_with: Vec<String>,
    /// Agents of its level whose session failed on it ("pi · deepseek/x"):
    /// the next worker is the level's next agent (levels.rs). Cleared once done.
    #[serde(default)]
    pub tried: Vec<String>,
    /// The same for the AI reviewers of the review it is in.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub review_tried: Vec<String>,
    /// Back in the backlog after every agent failed: not started again by
    /// the orchestrator before this time (ms).
    #[serde(default)]
    pub hold_until: u64,
}

/// One result of a card (versions.rs).
#[derive(Serialize, Deserialize, Clone, Default, Debug, PartialEq)]
#[serde(default)]
pub struct Version {
    pub commit: String,
    pub at: u64,
    /// Its worker's own line about it.
    pub text: String,
    /// Criteria met, when somebody counted, of how many.
    pub met: Option<u32>,
    pub of: u32,
    /// "passed" · "failed" · "" (nobody said)
    pub tests: String,
    /// The version it went on from.
    pub from: Option<usize>,
    pub open: Vec<String>,
    /// A reviewer looked at it.
    pub reviewed: bool,
}

/// Something still open on a done card.
#[derive(Serialize, Deserialize, Clone, Default, Debug, PartialEq)]
#[serde(default)]
pub struct Left {
    pub text: String,
    /// "" · task (made into one) · ok (accepted as it is)
    pub state: String,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct CompletionEvidence {
    pub qa: bool,
    pub note: usize,
    pub recorded_ms: u64,
    pub fingerprint: String,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct Rejection {
    pub tree: String,
    pub note: usize,
    pub source: String,
    #[serde(default)]
    pub resolved: bool,
}

#[derive(Serialize, Deserialize, Clone, Default, Debug)]
pub struct Orchestrator {
    #[serde(default)]
    pub running: bool,
    /// The owner stopped it: a worker that ends is not replaced until they start it again.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub paused: bool,
    /// "Hentikan semua": nothing starts, the AI reviews and QA that wait included.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub halted: bool,
    /// The agent profile each card's session runs (claude, codex, …).
    #[serde(default)]
    pub agent: String,
    #[serde(default)]
    pub parallel: u32,
    #[serde(default)]
    pub log: Vec<String>,
    /// The same with date and values, for the phone (log.rs).
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub events: Vec<super::log::Event>,
    /// What stands still now, and why (stuck.rs).
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub stuck: Vec<super::stuck::Stuck>,
    /// When an agent worked on some card: from, to (0: still), the last two days.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub worked: Vec<(u64, u64)>,
    /// The change under way was asked for on the phone.
    #[serde(skip)]
    pub by_phone: bool,
    /// Cards blocked in a row since the last one finished.
    #[serde(default)]
    pub blocked_run: u32,
    /// Why the QA queue waits (Docker not running, the image being built); empty when it runs.
    #[serde(default)]
    pub qa_wait: String,
    /// Why new cards wait for an agent's quota; empty when they start.
    #[serde(default)]
    pub quota_wait: String,
}

#[derive(Serialize, Deserialize, Clone, Default, Debug)]
#[serde(default)]
pub struct AgentSettings {
    pub reviewers: HashMap<String, Vec<String>>,
    pub generator: String,
    pub worker: String,
    pub parallel: u32,
}

#[derive(Serialize, Deserialize, Clone, Default, Debug)]
pub struct Pipeline {
    pub name: String,
    /// Goes up by one with every save: a phone that read an older one is
    /// told to reload before a decision that depends on what it saw.
    #[serde(default = "first_revision")]
    pub revision: u64,
    #[serde(default)]
    pub prd: Review,
    #[serde(default)]
    pub alur: Review,
    #[serde(default)]
    pub ui: Review,
    /// The session asked to write the issues.
    #[serde(default)]
    pub issue_session: String,
    #[serde(default)]
    pub issue_started_at: u64,
    /// The owner asked for more issues ("Ada bug atau mau fitur?"): the
    /// generator adds to the cards already there (issues.rs).
    #[serde(default)]
    pub issue_asked: bool,
    /// The generator divides the issues of the plan again: its answer replaces them (grouping.rs).
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub issue_again: bool,
    /// The batch of issues the owner may still look at before it starts (grouping.rs).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub plan: Option<u32>,
    /// A blueprint for a project that already exists (spec.json decides):
    /// PROJECT.md stands for the PRD, flow and design are optional stages.
    #[serde(default)]
    pub existing: bool,
    #[serde(default)]
    pub cards: Vec<Card>,
    #[serde(default)]
    pub orch: Orchestrator,
    #[serde(default)]
    pub settings: AgentSettings,
}

impl Pipeline {
    pub(super) fn review(&self, stage: &str) -> Result<&Review, String> {
        match stage {
            "prd" => Ok(&self.prd),
            "alur" => Ok(&self.alur),
            "ui" => Ok(&self.ui),
            _ => Err(format!("tahap tidak dikenal: {stage} (prd, alur, ui)")),
        }
    }

    pub(super) fn review_mut(&mut self, stage: &str) -> Result<&mut Review, String> {
        match stage {
            "prd" => Ok(&mut self.prd),
            "alur" => Ok(&mut self.alur),
            "ui" => Ok(&mut self.ui),
            _ => Err(format!("tahap tidak dikenal: {stage} (prd, alur, ui)")),
        }
    }

    pub(super) fn log(&mut self, line: impl Into<String>) {
        let at = chrono_like(crate::helpers::time::now_ms());
        self.orch.log.push(format!("{at} {}", line.into()));
        let over = self.orch.log.len().saturating_sub(KEEP_LOG);
        self.orch.log.drain(..over);
    }
}

/// The blueprint's own documents a worker or a reviewer reads, in `dir`:
/// PROJECT.md for a project that already exists (with USER_FLOW.md when its
/// flow stage runs), else the PRD, the flows and the decisions.
pub(super) fn references(p: &Pipeline, dir: &str) -> String {
    match (p.existing, p.alur.status == "dilewati") {
        (true, true) => format!("{dir}/PROJECT.md"),
        (true, false) => format!("{dir}/PROJECT.md, {dir}/USER_FLOW.md"),
        _ => format!("{dir}/PRD.md, {dir}/USER_FLOW.md, {dir}/DECISIONS.md"),
    }
}

/// The document that stands for the PRD.
pub(super) fn brief_doc(p: &Pipeline) -> &'static str {
    if p.existing { "PROJECT.md" } else { "PRD.md" }
}

pub(super) fn first_revision() -> u64 {
    1
}

/// "14:05:09" in local-ish time for the log (UTC offset not needed: it is
/// only to order lines the owner reads in the same sitting).
pub(super) fn chrono_like(ms: u64) -> String {
    let s = ms / 1000;
    format!("{:02}:{:02}:{:02}", (s / 3600) % 24, (s / 60) % 60, s % 60)
}
