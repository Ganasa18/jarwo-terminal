//! Pipeline: a blueprint (spec.rs) carried from its PRD to running code.
//!
//!   1. Planning & design — three review gates, in order:
//!        prd   PRD.md and the other blueprint documents
//!        alur  USER_FLOW.md and the diagrams the owner revised by hand
//!        ui    the blueprint's design on the canvas
//!      Each gate is reviewed by the owner (mode "manusia") or by at least
//!      two AI agents that vote (mode "ai"): each reviewer is a fresh agent
//!      session that reads the material and calls `review_kirim`. A majority
//!      decides; a tie goes to the owner, whose own decision always wins.
//!   2. Task decomposition — an agent turns the approved material into
//!      technical issues with `issue_tulis`; they become the Kanban's cards.
//!   3. Execution — the orchestrator starts an agent session per card whose
//!      dependencies are done, highest priority first, up to `parallel` at a
//!      time; each agent reports with `kanban_lapor`.
//!
//! The agent's tools arrive from jarwo-terminal-hook mcp-design as
//! `JarwoFlow`. Everything lives in the project, beside the blueprint:
//! `docs/spec/<blueprint>/pipeline.json`.

use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tauri::{AppHandle, Emitter};

use super::launch::{self, Start};
use super::{design_tool, project_docs, sessions, spec, ui_language};

const FILE: &str = "pipeline.json";
pub const STAGES: [&str; 3] = ["prd", "alur", "ui"];
const VERDICTS: [&str; 3] = ["setuju", "revisi", "tolak"];
const PRIORITIES: [&str; 4] = ["P0", "P1", "P2", "P3"];
const CARD_STATUS: [&str; 5] = ["backlog", "dikerjakan", "review", "selesai", "terblokir"];
const OWNER: &str = "pemilik";
const MAX_CARDS: usize = 80;
const MAX_PARALLEL: u32 = 4;
const MAX_REVIEWERS: usize = 5;
const KEEP_LOG: usize = 80;
const TICK: Duration = Duration::from_secs(3);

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
    /// backlog · dikerjakan · review · selesai · terblokir
    #[serde(default)]
    pub status: String,
    /// The agent session working on it.
    #[serde(default)]
    pub session: String,
    #[serde(default)]
    pub notes: Vec<String>,
    #[serde(default)]
    pub updated: u64,
}

#[derive(Serialize, Deserialize, Clone, Default, Debug)]
pub struct Orchestrator {
    #[serde(default)]
    pub running: bool,
    /// The agent profile each card's session runs (claude, codex, …).
    #[serde(default)]
    pub agent: String,
    #[serde(default)]
    pub parallel: u32,
    #[serde(default)]
    pub log: Vec<String>,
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
    #[serde(default)]
    pub cards: Vec<Card>,
    #[serde(default)]
    pub orch: Orchestrator,
    #[serde(default)]
    pub settings: AgentSettings,
}

impl Pipeline {
    fn review(&self, stage: &str) -> Result<&Review, String> {
        match stage {
            "prd" => Ok(&self.prd),
            "alur" => Ok(&self.alur),
            "ui" => Ok(&self.ui),
            _ => Err(format!("tahap tidak dikenal: {stage} (prd, alur, ui)")),
        }
    }

    fn review_mut(&mut self, stage: &str) -> Result<&mut Review, String> {
        match stage {
            "prd" => Ok(&mut self.prd),
            "alur" => Ok(&mut self.alur),
            "ui" => Ok(&mut self.ui),
            _ => Err(format!("tahap tidak dikenal: {stage} (prd, alur, ui)")),
        }
    }

    fn log(&mut self, line: impl Into<String>) {
        let at = chrono_like(sessions::now_ms());
        self.orch.log.push(format!("{at} {}", line.into()));
        let over = self.orch.log.len().saturating_sub(KEEP_LOG);
        self.orch.log.drain(..over);
    }
}

fn first_revision() -> u64 {
    1
}

/// "14:05:09" in local-ish time for the log (UTC offset not needed: it is
/// only to order lines the owner reads in the same sitting).
fn chrono_like(ms: u64) -> String {
    let s = ms / 1000;
    format!("{:02}:{:02}:{:02}", (s / 3600) % 24, (s / 60) % 60, s % 60)
}

/// load → change → save, one at a time (the window, the agents' tools and
/// the orchestrator all write the same file).
static LOCK: Mutex<()> = Mutex::new(());
static APP: Mutex<Option<AppHandle>> = Mutex::new(None);
/// Pipelines whose orchestrator runs: (workspace root, blueprint name).
static RUNNING: Mutex<Vec<(PathBuf, String)>> = Mutex::new(Vec::new());
static TICKER: std::sync::Once = std::sync::Once::new();

pub fn init(app: &AppHandle) {
    *APP.lock().unwrap() = Some(app.clone());
}

fn changed(root: &Path, name: &str, revision: u64) {
    let root = root.display().to_string();
    if let Some(app) = APP.lock().unwrap().as_ref() {
        let _ = app.emit_to(super::LABEL, "flow-changed", json!({ "root": root, "name": name }));
    }
    super::remote::pipeline_event(json!({ "type": "pipeline_changed", "root": root, "name": name.trim(), "revision": revision }));
}

/// The window, for work only it can do (drawing a design's screen).
pub(super) fn app() -> Option<AppHandle> {
    APP.lock().unwrap().clone()
}

pub const STALE: &str = "Data berubah di PC. Muat ulang lalu coba lagi.";

/// What a remote caller saw before asking for a change, and the line the
/// log keeps of it. Checked in the first `edit` of the call, under the same
/// lock as the change: two devices deciding at once cannot both pass.
#[derive(Default, Clone)]
pub struct Guard {
    /// The revision the caller had; older than the file's → STALE.
    pub revision: Option<u64>,
    /// (stage, round) the caller decided on; another round → STALE.
    pub round: Option<(String, u32)>,
    /// Logged with the change, e.g. "dari HP: setujui PRD".
    pub note: String,
}

thread_local! {
    static GUARD: std::cell::RefCell<Option<Guard>> = const { std::cell::RefCell::new(None) };
}

/// Runs `f` with `guard` applied to its first change.
pub fn guarded<T>(guard: Guard, f: impl FnOnce() -> T) -> T {
    struct Clear;
    impl Drop for Clear {
        fn drop(&mut self) {
            GUARD.with(|g| g.borrow_mut().take());
        }
    }
    GUARD.with(|g| *g.borrow_mut() = Some(guard));
    let _clear = Clear;
    f()
}

fn check_guard(p: &mut Pipeline, guard: &Guard) -> Result<(), String> {
    if guard.revision.is_some_and(|seen| seen < p.revision) {
        return Err(STALE.into());
    }
    if let Some((stage, round)) = &guard.round {
        if p.review(stage)?.round != *round {
            return Err(STALE.into());
        }
    }
    Ok(())
}

fn path(root: &Path, name: &str) -> Result<PathBuf, String> {
    Ok(spec::folder(root, name)?.join(FILE))
}

fn load(root: &Path, name: &str) -> Result<Pipeline, String> {
    // The blueprint must exist; its pipeline starts empty.
    let state = spec::load_state(root, name)?;
    let p = match std::fs::read_to_string(path(root, name)?) {
        Ok(text) => serde_json::from_str(&text).map_err(|e| format!("pipeline.json rusak: {e}"))?,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Pipeline { revision: first_revision(), ..Pipeline::default() },
        Err(e) => return Err(format!("pipeline.json tidak bisa dibaca: {e}")),
    };
    Ok(Pipeline { name: state.name, ..p })
}

fn save(root: &Path, p: &mut Pipeline) -> Result<(), String> {
    p.revision += 1;
    let text = serde_json::to_string_pretty(p).map_err(|e| e.to_string())?;
    crate::platform::atomic_write(&path(root, &p.name)?, text.as_bytes(), "pipeline")
}

/// One change under the lock, saved and announced.
fn edit<T>(root: &Path, name: &str, change: impl FnOnce(&mut Pipeline) -> Result<T, String>) -> Result<T, String> {
    let (out, revision) = {
        let _guard = LOCK.lock().unwrap();
        let mut p = load(root, name)?;
        let remote = GUARD.with(|g| g.borrow_mut().take());
        if let Some(guard) = &remote {
            check_guard(&mut p, guard)?;
        }
        let out = change(&mut p)?;
        if let Some(note) = remote.map(|g| g.note).filter(|n| !n.is_empty()) {
            p.log(note);
        }
        save(root, &mut p)?;
        (out, p.revision)
    };
    changed(root, name, revision);
    Ok(out)
}

// ── Review ────────────────────────────────────────────────────────────

/// Only each reviewer's last vote counts.
fn last_votes(votes: &[Vote]) -> Vec<&Vote> {
    let mut seen = HashSet::new();
    let mut out: Vec<&Vote> = votes.iter().rev().filter(|v| seen.insert(v.reviewer.as_str())).collect();
    out.reverse();
    out
}

/// The status a review's votes give. The owner's decision wins; otherwise
/// (mode ai) every reviewer must have voted, then a strict majority decides:
/// setuju → disetujui, tolak → ditolak, setuju short of half → revisi; an
/// even split is "seri" and waits for the owner.
pub fn tally(mode: &str, reviewers: usize, votes: &[Vote]) -> &'static str {
    let votes = last_votes(votes);
    if let Some(owner) = votes.iter().find(|v| v.reviewer == OWNER) {
        return match owner.verdict.as_str() {
            "setuju" => "disetujui",
            "tolak" => "ditolak",
            _ => "revisi",
        };
    }
    if mode != "ai" || votes.len() < reviewers.max(2) {
        return "berjalan";
    }
    let n = votes.len();
    let count = |v: &str| votes.iter().filter(|x| x.verdict == v).count();
    let (yes, no) = (count("setuju"), count("tolak"));
    if yes * 2 > n {
        "disetujui"
    } else if no * 2 > n {
        "ditolak"
    } else if (n - yes) * 2 > n {
        "revisi"
    } else {
        "seri"
    }
}

/// Whether a stage may be reviewed now (the one before it approved).
fn gate(root: &Path, p: &Pipeline, stage: &str) -> Result<(), String> {
    let passed = |r: &Review| r.status == "disetujui";
    match stage {
        "prd" => {
            if spec::folder(root, &p.name)?.join("PRD.md").is_file() { Ok(()) } else { Err("PRD.md belum ditulis: buka blueprint di Spec untuk menyiapkannya.".into()) }
        }
        "alur" => {
            gate(root, p, "prd")?;
            if !passed(&p.prd) { return Err("Review PRD belum disetujui.".into()); }
            if !spec::folder(root, &p.name)?.join("USER_FLOW.md").is_file() { return Err("USER_FLOW.md belum ditulis di blueprint.".into()); }
            Ok(())
        }
        "ui" => {
            gate(root, p, "alur")?;
            if !passed(&p.alur) { return Err("Review alur belum disetujui.".into()); }
            Ok(())
        }
        "issues" => {
            gate(root, p, "ui")?;
            if p.ui.status == "dilewati" { return Ok(()); }
            if !passed(&p.ui) { return Err("Review UI belum disetujui atau dilewati.".into()); }
            require_design(root, p, "ui")
        }
        other => Err(format!("tahap tidak dikenal: {other}")),
    }
}

/// The diagrams of this blueprint in the Diagram view (spec-flow.ts names
/// them "spec <blueprint> - <flow>"): the owner's hand-revised flows.
fn flow_diagrams(root: &Path, name: &str) -> Vec<String> {
    let prefix = format!("spec {} - ", name.trim()).to_lowercase();
    project_docs::list(root, &project_docs::DIAGRAM).into_iter().map(|e| e.name).filter(|n| n.to_lowercase().starts_with(&prefix)).collect()
}

fn design_name(p: &Pipeline) -> String {
    if p.ui.target.trim().is_empty() { p.name.clone() } else { p.ui.target.clone() }
}

fn require_design(root: &Path, p: &Pipeline, stage: &str) -> Result<(), String> {
    if stage != "ui" { return Ok(()); }
    let name = design_name(p);
    let has_screens = project_docs::load(root, &project_docs::DESIGN, &name).ok()
        .is_some_and(|doc| doc["screens"].as_array().is_some_and(|screens| !screens.is_empty()));
    if has_screens { Ok(()) } else { Err(format!("Desain {name} belum memiliki layar di Kanvas.")) }
}

pub fn link_design(root: &Path, name: &str, target: &str) -> Result<Value, String> {
    if !project_docs::valid_name(target) { return Err("Pilih nama desain yang sah.".into()); }
    edit(root, name, |p| {
        gate(root, p, "ui")?;
        if p.ui.status == "berjalan" { return Err("Selesaikan putaran voting sebelum mengganti desain.".into()); }
        if design_name(p) != target.trim() {
            if p.orch.running || p.cards.iter().any(|c| c.status != "backlog") { return Err("Eksekusi sudah dimulai. Selesaikan pekerjaan sebelum mengganti desain.".into()); }
            p.ui.target = target.trim().into();
            require_design(root, p, "ui")?;
            p.ui.status = "revisi".into();
        }
        require_design(root, p, "ui")
    })?;
    open(root, name)
}

/// The flows of USER_FLOW.md (`## Alur n · Nama` with a table of steps): what
/// Review UI lists as the screens a design needs.
fn user_flows(text: &str) -> Vec<Value> {
    let mut out: Vec<Value> = Vec::new();
    // Rows count for the flow above them, until another `## ` section starts.
    let mut counting = false;
    for line in text.lines() {
        let line = line.trim();
        if let Some(head) = line.strip_prefix("## ") {
            counting = false;
            let Some(rest) = head.trim().strip_prefix("Alur") else { continue };
            counting = true;
            let rest = rest.trim();
            let (code, title) = rest.split_once(['·', ':', '-', '.']).map_or(("", rest), |(a, b)| (a.trim(), b.trim()));
            let title = if title.is_empty() { rest } else { title };
            out.push(json!({ "code": format!("A{}", if code.is_empty() { (out.len() + 1).to_string() } else { code.to_string() }), "name": title, "steps": 0 }));
        } else if line.starts_with('#') {
            continue;
        } else if counting && line.starts_with('|') && !line.trim_matches(|c| matches!(c, '|' | '-' | ':' | ' ')).is_empty() {
            if let Some(last) = out.last_mut() {
                last["steps"] = json!(last["steps"].as_u64().unwrap_or(0) + 1);
            }
        }
    }
    // The first row of each table is its header.
    for f in &mut out {
        let steps = f["steps"].as_u64().unwrap_or(0);
        f["steps"] = json!(steps.saturating_sub(1));
    }
    out
}

/// The designs in the workspace, each with the blueprints whose Review UI uses it.
pub fn designs(root: &Path) -> Vec<Value> {
    let users: Vec<(String, String)> = spec::list(root)
        .iter()
        .filter_map(|b| b["name"].as_str())
        .filter_map(|name| load(root, name).ok())
        .map(|p| (design_name(&p), p.name))
        .collect();
    project_docs::list(root, &project_docs::DESIGN)
        .iter()
        .map(|entry| {
            let mut v = project_docs::design_summary(root, entry);
            v["used_by"] = json!(users.iter().filter(|(d, _)| d.trim().eq_ignore_ascii_case(entry.name.trim())).map(|(_, b)| b).collect::<Vec<_>>());
            v
        })
        .collect()
}

/// A design renamed: blueprints reviewing it follow the new name.
pub fn rename_design(root: &Path, from: &str, to: &str) -> Result<(), String> {
    project_docs::rename(root, &project_docs::DESIGN, from, to)?;
    for b in spec::list(root) {
        let Some(name) = b["name"].as_str() else { continue };
        let Ok(p) = load(root, name) else { continue };
        if design_name(&p).trim().eq_ignore_ascii_case(from.trim()) {
            edit(root, name, |p| {
                p.ui.target = to.trim().into();
                Ok(())
            })?;
        }
    }
    Ok(())
}

fn material(root: &Path, p: &Pipeline, stage: &str) -> String {
    let dir = format!("docs/spec/{}", spec::slug(&p.name));
    match stage {
        "prd" => format!("PRD.md dan dokumen lain di {dir}/ (termasuk DECISIONS.md)"),
        "alur" => {
            let diagrams = flow_diagrams(root, &p.name);
            let extra = if diagrams.is_empty() { String::new() } else { format!(" serta diagram yang direvisi pemilik di .jarwo/diagrams/ ({}; file .diag berisi JSON nodes dan edges — bila berbeda dengan USER_FLOW.md, diagram inilah yang berlaku)", diagrams.join(", ")) };
            format!("{dir}/USER_FLOW.md{extra}, dibandingkan dengan {dir}/PRD.md")
        }
        _ => format!("desain \"{}\" di kanvas jarwo-terminal (baca dengan kanvas_baca, lihat tiap layar dengan kanvas_lihat, ukur dengan kanvas_nilai), dibandingkan dengan {dir}/PRD.md dan {dir}/USER_FLOW.md", design_name(p)),
    }
}

const STAGE_LABEL: [(&str, &str); 3] = [("prd", "PRD"), ("alur", "alur sistem"), ("ui", "desain UI")];

fn label(stage: &str) -> &'static str {
    STAGE_LABEL.iter().find(|(k, _)| *k == stage).map(|(_, l)| *l).unwrap_or("tahap")
}

fn reviewer_prompt(root: &Path, p: &Pipeline, stage: &str, n: usize, of: usize, reviewer: &str) -> String {
    if ui_language::agent_language().english() {
        let dir = format!("docs/spec/{}", spec::slug(&p.name));
        let (subject, source, focus) = match stage {
            "prd" => (
                "PRD",
                format!("PRD.md and the other documents in {dir}/, including DECISIONS.md"),
                "clear goals and scope, testable acceptance criteria, complete roles and permissions, consistent business rules, risks, and open decisions",
            ),
            "alur" => (
                "system flows",
                format!("{dir}/USER_FLOW.md against {dir}/PRD.md. If the owner edited a diagram in .jarwo/diagrams/, its JSON nodes and edges take precedence over USER_FLOW.md"),
                "coverage of PRD features, both sides of each branch, failure and cancellation paths, consistent data states, and dead ends",
            ),
            _ => (
                "UI design",
                format!("the canvas design \"{}\" (kanvas_baca, kanvas_lihat, kanvas_nilai) against {dir}/PRD.md and {dir}/USER_FLOW.md", design_name(p)),
                "screen coverage for each flow step that needs UI, clear primary actions, empty/error/success states, consistency with the PRD, and usability",
            ),
        };
        return format!(
            "You are independent reviewer {n} of {of} for the {subject} of blueprint \"{}\" (Jarwo Terminal Pipeline). Read {source}. Check for {focus}. Do not change any files or designs or ask the owner questions. \
Call the jarwo-terminal tool review_kirim exactly once with blueprint \"{}\", tahap \"{stage}\", reviewer \"{reviewer}\", keputusan setuju (ready), revisi (needs changes), or tolak (wrong direction), catatan (1–3 sentences in English), and temuan (concrete fixes in English, empty for setuju).",
            p.name, p.name
        );
    }
    let focus = match stage {
        "prd" => "tujuan dan ruang lingkup jelas, setiap fitur punya kriteria penerimaan yang bisa diuji, peran dan izin lengkap, aturan bisnis tidak saling bertentangan, risiko dan hal yang belum diputuskan",
        "alur" => "setiap fitur PRD punya alur, tiap percabangan punya kedua jalannya, kasus gagal dan pembatalan ada, status data konsisten, tidak ada langkah buntu",
        _ => "setiap langkah alur yang butuh layar sudah punya layar, aksi utama jelas, keadaan kosong/error/sukses ada, konsisten dengan PRD, mudah dipakai",
    };
    format!(
        "Kamu reviewer independen {n} dari {of} untuk {} blueprint \"{}\" (Jarwo Terminal pipeline). Baca {}. Periksa: {focus}. Jangan mengubah file atau desain apa pun dan jangan bertanya ke pemilik. \
Setelah selesai panggil alat jarwo-terminal review_kirim dengan blueprint \"{}\", tahap \"{stage}\", reviewer \"{reviewer}\", keputusan setuju (siap lanjut), revisi (perlu perbaikan) atau tolak (salah arah), catatan 1-3 kalimat, dan temuan: daftar masalah konkret yang harus diperbaiki (kosong bila setuju). Panggil review_kirim tepat sekali.",
        label(stage), p.name, material(root, p, stage), p.name
    )
}

/// Starts a review round. Mode ai: one new agent session per reviewer.
pub fn review_start(root: &Path, name: &str, stage: &str, mode: &str, agents: &[String], target: &str) -> Result<Value, String> {
    if !STAGES.contains(&stage) {
        return Err(format!("tahap tidak dikenal: {stage}"));
    }
    if !["ai", "manusia"].contains(&mode) {
        return Err("Mode review harus manusia atau ai.".into());
    }
    let ai = mode == "ai";
    if ai && !(2..=MAX_REVIEWERS).contains(&agents.len()) {
        return Err(format!("Voting AI butuh 2–{MAX_REVIEWERS} reviewer."));
    }
    let reviewers = if ai { agents.iter().map(|_| launch::new_id()).collect::<Vec<_>>() } else { Vec::new() };
    let (round, prompts) = edit(root, name, |p| {
        gate(root, p, stage)?;
        if stage == "ui" && !target.trim().is_empty() {
            if !project_docs::valid_name(target) {
                return Err("nama desain hanya huruf, angka, spasi, - dan _".into());
            }
            p.ui.target = target.trim().to_string();
        }
        require_design(root, p, stage)?;
        let r = p.review_mut(stage)?;
        if r.status == "berjalan" {
            return Err("Review masih berjalan. Beri keputusan sebagai pemilik sebelum memulai putaran baru.".into());
        }
        if !r.votes.is_empty() {
            r.history.push(Round { round: r.round, mode: r.mode.clone(), status: r.status.clone(), votes: std::mem::take(&mut r.votes), at: sessions::now_ms() });
        }
        r.round += 1;
        r.mode = if ai { "ai" } else { "manusia" }.into();
        r.reviewers.clone_from(&reviewers);
        r.status = "berjalan".into();
        let round = r.round;
        let prompts = reviewers.iter().enumerate().map(|(i, id)| reviewer_prompt(root, p, stage, i + 1, reviewers.len(), id)).collect::<Vec<_>>();
        Ok((round, prompts))
    })?;
    if !ai {
        return open(root, name);
    }
    let mut started = Vec::new();
    for (i, ((agent, id), prompt)) in agents.iter().zip(reviewers).zip(prompts).enumerate() {
        let info = launch::start(Start {
            agent: agent.clone(),
            cwd: root.display().to_string(),
            title: Some(format!("Review {} #{} · {}", label(stage), i + 1, name.trim())),
            cols: 120,
            rows: 32,
            resume: None,
            prompt: Some(prompt),
            chain: Vec::new(),
            id: Some(id),
        });
        match info {
            Ok(info) => started.push(info.id),
            Err(e) => {
                // A round with fewer reviewers than asked would never tally right.
                for id in &started {
                    if let Some(live) = sessions::live(id) {
                        live.pty.kill();
                    }
                }
                edit(root, name, |p| {
                    let r = p.review_mut(stage)?;
                    if r.round == round && r.status == "berjalan" {
                        r.status = "belum".into();
                        r.reviewers.clear();
                    }
                    Ok(())
                })?;
                return Err(format!("Reviewer {} tidak bisa dijalankan: {e}", i + 1));
            }
        }
    }
    open(root, name)
}

/// The owner's decision on a stage (also the casting vote after a tie).
pub fn review_decide(root: &Path, name: &str, stage: &str, verdict: &str, notes: &str) -> Result<Value, String> {
    if !VERDICTS.contains(&verdict) {
        return Err("keputusan: setuju, revisi atau tolak".into());
    }
    edit(root, name, |p| {
        gate(root, p, stage)?;
        if verdict == "setuju" { require_design(root, p, stage)?; }
        let r = p.review_mut(stage)?;
        if r.mode.is_empty() {
            r.mode = "manusia".into();
            r.round = r.round.max(1);
        }
        r.revision_sent_to.clear();
        r.revision_sent_at = 0;
        r.votes.push(Vote { reviewer: OWNER.into(), agent: String::new(), verdict: verdict.into(), notes: notes.trim().into(), findings: Vec::new(), at: sessions::now_ms() });
        r.status = tally(&r.mode, r.reviewers.len(), &r.votes).into();
        Ok(())
    })?;
    open(root, name)
}

/// Review UI is not needed (a CLI, a backend): issues may be written.
pub fn review_skip(root: &Path, name: &str, stage: &str) -> Result<Value, String> {
    if stage != "ui" {
        return Err("Hanya review UI yang boleh dilewati.".into());
    }
    edit(root, name, |p| {
        gate(root, p, "ui")?;
        p.ui.status = "dilewati".into();
        Ok(())
    })?;
    open(root, name)
}

/// What the reviewers asked for, as one paragraph for the writer.
fn findings(r: &Review) -> String {
    let mut parts = Vec::new();
    for v in last_votes(&r.votes) {
        let who = if v.reviewer == OWNER { "Pemilik".to_string() } else { format!("Reviewer {}", if v.agent.is_empty() { "AI" } else { v.agent.as_str() }) };
        let mut text = format!("{who} ({}): {}", v.verdict, v.notes.trim());
        if !v.findings.is_empty() {
            text.push_str(&format!(" Temuan: {}.", v.findings.join("; ")));
        }
        parts.push(text);
    }
    parts.join(" | ")
}

fn revise_prompt(root: &Path, p: &Pipeline, stage: &str, extra: &str) -> String {
    let dir = format!("docs/spec/{}", spec::slug(&p.name));
    let r = p.review(stage).cloned().unwrap_or_default();
    if ui_language::agent_language().english() {
        let task = match stage {
            "prd" => format!("Revise blueprint \"{}\" in {dir}/, especially PRD.md. Apply only the requested changes, record new decisions in DECISIONS.md, then call rencana_spec with tahap selesai.", p.name),
            "alur" => format!("Revise {dir}/USER_FLOW.md for blueprint \"{}\". Keep each flow under \"## Alur n · Name\", with a step table and one Mermaid flowchart TD block. If the owner edited a spec diagram in .jarwo/diagrams/, follow that diagram.", p.name),
            _ => format!("Revise canvas design \"{}\" using kanvas_tulis. Apply only the requested changes, copy a screen when replacing its version, and run kanvas_nilai on each changed screen. If the notes mention generic design or ask for a skill, load an available design skill (for example, ui-craft or frontend-design) first and apply it on the canvas.", design_name(p)),
        };
        return format!(
            "{task} Keep existing documents in their original language. Report back in English. Review round {}. Reviewer notes: {}. Owner notes: {}",
            r.round, findings(&r), extra.trim()
        );
    }
    let mut notes = findings(&r);
    if !extra.trim().is_empty() {
        notes = format!("{notes} | Tambahan pemilik: {}", extra.trim());
    }
    let task = match stage {
        "prd" => format!("Revisi dokumen blueprint \"{}\" di {dir}/ (terutama PRD.md). Ubah hanya yang diminta, catat keputusan baru di DECISIONS.md, lalu panggil rencana_spec tahap selesai.", p.name),
        "alur" => format!("Revisi {dir}/USER_FLOW.md blueprint \"{}\": tiap alur tetap di bawah \"## Alur n · Nama\" dengan tabel langkah dan satu blok mermaid flowchart TD.{}", p.name, if flow_diagrams(root, &p.name).is_empty() { String::new() } else { " Diagram \"spec …\" di .jarwo/diagrams/ sudah direvisi pemilik dengan tangan: ikuti diagram itu.".to_string() }),
        _ => format!("Revisi desain \"{}\" di kanvas jarwo-terminal dengan kanvas_tulis: ubah hanya yang disebut, salin layar bila mengganti versi, akhiri tiap layar yang berubah dengan kanvas_nilai. Bila catatan menyebut desain generik atau meminta skill, muat skill desain yang kamu punya (mis. ui-craft, frontend-design) sebelum mengubah apa pun dan terapkan aturannya di kanvas.", design_name(p)),
    };
    format!("{task} Hasil review {} (putaran {}): {notes}", label(stage), r.round)
}

/// Who gets a prompt: a session already running in the workspace, or a new
/// session of an agent profile (the phone's "Sesi baru · Claude").
#[derive(Clone, Copy)]
pub enum Receiver<'a> {
    Session(&'a str),
    Agent(&'a str),
}

/// The prompt to the receiver; the session it went to.
fn deliver(root: &Path, to: Receiver, title: String, prompt: String) -> Result<String, String> {
    match to {
        Receiver::Session(id) => {
            type_into_in(root, id, &prompt)?;
            Ok(id.to_string())
        }
        Receiver::Agent(agent) => {
            if agent.trim().is_empty() {
                return Err("Pilih agen untuk sesi baru.".into());
            }
            let info = launch::start(Start {
                agent: agent.trim().into(), cwd: root.display().to_string(), title: Some(title),
                cols: 120, rows: 32, resume: None, prompt: Some(prompt), chain: Vec::new(), id: None,
            })?;
            Ok(info.id)
        }
    }
}

/// The review's findings typed into an agent session (the blueprint's writer by default).
pub fn revise(root: &Path, name: &str, stage: &str, session: &str, extra: &str) -> Result<Value, String> {
    revise_to(root, name, stage, Receiver::Session(session), extra)
}

pub fn revise_to(root: &Path, name: &str, stage: &str, to: Receiver, extra: &str) -> Result<Value, String> {
    let p = load(root, name)?;
    gate(root, &p, stage)?;
    let review = p.review(stage)?;
    if extra.trim().is_empty() && !last_votes(&review.votes).iter().any(|vote| matches!(vote.verdict.as_str(), "revisi" | "tolak") && (!vote.notes.trim().is_empty() || vote.findings.iter().any(|finding| !finding.trim().is_empty()))) {
        return Err("Tuliskan catatan revisi atau gunakan temuan reviewer sebelum mengirim ke agen.".into());
    }
    let prompt = revise_prompt(root, &p, stage, extra);
    let session = deliver(root, to, format!("Revisi {} · {}", label(stage), name.trim()), prompt)?;
    edit(root, name, |p| {
        let r = p.review_mut(stage)?;
        r.status = "revisi".into();
        r.revision_sent_to = session;
        r.revision_sent_at = sessions::now_ms();
        Ok(())
    })?;
    open(root, name)
}

/// Asks a session to design the blueprint's screens on the canvas.
pub fn design_ui(root: &Path, name: &str, session: &str, target: &str, platform: &str) -> Result<Value, String> {
    design_ui_to(root, name, Receiver::Session(session), target, platform)
}

pub fn design_ui_to(root: &Path, name: &str, to: Receiver, target: &str, platform: &str) -> Result<Value, String> {
    let platform = if platform.is_empty() { spec::load_state(root, name)?.platform } else { platform.to_string() };
    let platform_brief = spec::platform_brief(&platform)?;
    let target = if target.trim().is_empty() { name.trim().to_string() } else { target.trim().to_string() };
    if !project_docs::valid_name(&target) {
        return Err("nama desain hanya huruf, angka, spasi, - dan _".into());
    }
    let p = edit(root, name, |p| {
        gate(root, p, "ui")?;
        if p.ui.status == "berjalan" { return Err("Selesaikan voting UI sebelum meminta desain baru.".into()); }
        if design_name(p) != target {
            if p.orch.running || p.cards.iter().any(|c| c.status != "backlog") { return Err("Eksekusi sudah dimulai. Selesaikan pekerjaan sebelum mengganti desain.".into()); }
            p.ui.status = "revisi".into();
        }
        p.ui.target = target.clone();
          p.ui.platform = platform.clone();
        Ok(p.clone())
    })?;
    // Open a real, empty canvas before asking the agent, without replacing
    // an existing design. The screen gate remains closed while it is empty.
    if !project_docs::list(root, &project_docs::DESIGN).iter().any(|entry| entry.name == target) {
        project_docs::save(root, &project_docs::DESIGN, &target, &json!({"version":2,"screens":[],"components":[],"tokens":{},"numbers":{},"styles":{},"modes":[],"comments":[],"pages":["Page 1"],"sections":[]}))?;
    }
    let dir = format!("docs/spec/{}", spec::slug(&p.name));
    let prompt = if ui_language::agent_language().english() {
        let platform = match platform.as_str() {
            "web-responsive" => "responsive web for desktop (1440×900) and mobile (390×844), including responsive behavior",
            "web-desktop" => "desktop web (1440×900)",
            "desktop" => "desktop app (1440×900). Ask which operating system and framework to target",
            _ => "mobile app (390×844). Ask whether to target Android, iOS, or mobile web",
        };
        format!(
            "Design the UI for blueprint \"{}\" in the Jarwo Terminal canvas, design \"{target}\". Platform: {platform}. Use that platform for the brief, screen sizes, and components. Read {dir}/PRD.md, {dir}/USER_FLOW.md, and any matching spec diagrams in .jarwo/diagrams/. Load an available design skill first (such as ui-craft, frontend-design, or a design system skill) and apply its typography, color, and spacing guidance on the canvas. Start with kanvas_referensi, then op brief and op concept. Make one screen per flow step that needs UI, record op intent, cover empty/error/success states, and run kanvas_nilai on each screen. Finish by calling tampilkan_desain with jenis rancangan and stop for the owner's review. Report back in English.",
            p.name
        )
    } else {
        format!(
        "Rancang UI blueprint \"{}\" di kanvas jarwo-terminal, desain \"{target}\". Target platform: {platform_brief}. Ikuti target platform ini pada brief, ukuran layar dan komponen. Rujukan: {dir}/PRD.md, {dir}/USER_FLOW.md{}. Jika kamu punya skill desain (mis. ui-craft, frontend-design, design system), muat yang cocok lebih dulu dan ikuti aturannya untuk tipografi, warna, spasi dan hal yang dihindari; hasilnya tetap dibangun di kanvas, bukan HTML. Mulai dengan kanvas_referensi, op brief dan op concept, lalu satu layar per langkah alur yang butuh layar (dengan op intent dan keadaan kosong/error/sukses), cek tiap layar dengan kanvas_nilai. Selesai dengan tampilkan_desain jenis rancangan, lalu berhenti: pemilik mereview UI di Jarwo Terminal.",
        p.name,
        if flow_diagrams(root, &p.name).is_empty() { String::new() } else { " dan diagram \"spec …\" di .jarwo/diagrams/".to_string() },
        )
    };
    deliver(root, to, format!("Desain UI · {}", name.trim()), prompt)?;
    open(root, name)
}

/// Typed into the session's CLI, then Enter on its own (else it is a paste).
pub(super) fn type_into_in(root: &Path, session: &str, text: &str) -> Result<(), String> {
    let live = sessions::live(session).ok_or("Sesi agen itu tidak berjalan.")?;
    let info = sessions::get(session).ok_or("Sesi agen tidak ditemukan.")?;
    let path = std::fs::canonicalize(&info.cwd).map_err(|e| e.to_string())?;
    if !path.starts_with(std::fs::canonicalize(root).map_err(|e| e.to_string())?) {
        return Err("Sesi agen harus berada di workspace blueprint.".into());
    }
    if info.state == "ask" { return Err("Jawab pertanyaan di sesi agen terlebih dahulu.".into()); }
    live.pty.submit(text)
}

// ── Issues ────────────────────────────────────────────────────────────

pub fn issues_start(root: &Path, name: &str, agent: &str) -> Result<Value, String> {
    if agent.is_empty() { return Err("Pilih agen Issue Generator.".into()); }
    let session = launch::new_id();
    let p = edit(root, name, |p| {
        gate(root, p, "issues")?;
        if p.orch.running || !p.cards.is_empty() {
            return Err("Blueprint sudah memiliki tugas di Kanban.".into());
        }
        if issue_running(p) {
            return Err("Issue Generator masih berjalan. Tutup sesi generator untuk mencoba lagi.".into());
        }
        p.issue_session.clone_from(&session);
        p.issue_started_at = sessions::now_ms();
        Ok(p.clone())
    })?;
    let dir = format!("docs/spec/{}", spec::slug(&p.name));
    let ui = if p.ui.status == "dilewati" { String::new() } else { format!(", desain \"{}\" di kanvas (kanvas_baca)", design_name(&p)) };
    let diagrams = if flow_diagrams(root, &p.name).is_empty() { String::new() } else { ", diagram \"spec …\" di .jarwo/diagrams/ (versi alur yang berlaku)".to_string() };
    let prompt = if ui_language::agent_language().english() {
        let ui = if p.ui.status == "dilewati" { String::new() } else { format!(", and the canvas design \"{}\" (kanvas_baca)", design_name(&p)) };
        format!(
            "Break approved blueprint \"{}\" into technical issues. Read {dir}/PRD.md, {dir}/USER_FLOW.md, {dir}/DECISIONS.md, any matching flow diagrams in .jarwo/diagrams/, and the existing code{ui}. Each issue should be one agent session of work (half a day to a day). Include an ID starting with ISS-001, title, technical description with files or modules, testable acceptance criteria, priority P0 (blocking foundation) through P3, prerequisite issue IDs without cycles, labels (such as backend, frontend, db, infra, or test), and an estimate. Order issues from foundations to features. Submit all issues in English in one jarwo-terminal issue_tulis call (blueprint \"{}\", generator \"{session}\"), then stop. Do not start implementing the issues.",
            p.name, p.name
        )
    } else { format!(
        "Pecah blueprint \"{}\" yang sudah lolos review menjadi technical issues. Baca {dir}/PRD.md, {dir}/USER_FLOW.md, {dir}/DECISIONS.md{diagrams}{ui} dan kode yang sudah ada. \
Tiap issue satu unit kerja yang bisa diselesaikan satu agen dalam satu sesi (setengah sampai satu hari), dengan kode ISS-001 dst., judul, deskripsi teknis (file/modul yang disentuh), kriteria penerimaan yang bisa diuji, prioritas P0 (fondasi, memblokir yang lain) sampai P3, tergantung (kode issue yang harus selesai dulu; tanpa siklus), label (mis. backend, frontend, db, infra, test) dan perkiraan. \
Urutkan dari fondasi (skema data, setup proyek) ke fitur. Kirim semuanya sekaligus dengan alat jarwo-terminal issue_tulis (blueprint \"{}\", generator \"{session}\"), lalu berhenti. Jangan mulai mengerjakan issue.",
        p.name, p.name
    ) };
    if let Err(error) = launch::start(Start {
        agent: agent.into(), cwd: root.display().to_string(), title: Some(format!("Issue Generator · {name}")),
        cols: 120, rows: 32, resume: None, prompt: Some(prompt), chain: Vec::new(), id: Some(session.clone()),
    }) {
        edit(root, name, |p| { if p.issue_session == session { p.issue_session.clear(); } Ok(()) })?;
        return Err(error);
    }
    open(root, name)
}

fn issue_running(p: &Pipeline) -> bool {
    p.cards.is_empty() && !p.issue_session.is_empty() && sessions::get(&p.issue_session)
        .map_or_else(|| sessions::now_ms().saturating_sub(p.issue_started_at) < 15_000, |s| s.alive)
}

fn submit_issues(root: &Path, name: &str, session: &str, list: &[Value]) -> Result<String, String> {
    let cards = parse_issues(list)?;
    let count = cards.len();
    let first = ready(&cards);
    edit(root, name, |p| {
        gate(root, p, "issues")?;
        if p.issue_session != session { return Err("Sesi ini bukan Issue Generator aktif.".into()); }
        if !p.cards.is_empty() { return Err("Issue sudah tercatat di Kanban.".into()); }
        p.cards = cards;
        p.log(format!("{count} issue ditulis oleh sesi {session}"));
        Ok(())
    })?;
    Ok(format!("{count} issue masuk Kanban. Siap dijalankan lebih dulu: {}. Berhenti di sini: pemilik menjalankan orchestrator.", first.join(", ")))
}

pub fn settings_save(root: &Path, name: &str, mut settings: AgentSettings) -> Result<Value, String> {
    if settings.reviewers.keys().any(|key| !STAGES.contains(&key.as_str())) || settings.reviewers.values().any(|reviewers| !reviewers.is_empty() && !(2..=MAX_REVIEWERS).contains(&reviewers.len())) {
        return Err("Setiap voting memerlukan 2–5 reviewer.".into());
    }
    settings.parallel = settings.parallel.clamp(1, MAX_PARALLEL);
    edit(root, name, |p| { p.settings = settings; Ok(()) })?;
    open(root, name)
}

/// Issue codes, dependencies known and no cycle (Kahn's order), or what is wrong.
pub fn check_deps(cards: &[Card]) -> Result<(), String> {
    let ids: HashSet<&str> = cards.iter().map(|c| c.id.as_str()).collect();
    if ids.len() != cards.len() {
        return Err("kode issue ada yang sama".into());
    }
    for c in cards {
        if let Some(d) = c.deps.iter().find(|d| !ids.contains(d.as_str())) {
            return Err(format!("{} bergantung pada {d}, yang tidak ada", c.id));
        }
        if c.deps.contains(&c.id) {
            return Err(format!("{} bergantung pada dirinya sendiri", c.id));
        }
    }
    let mut indegree: HashMap<&str, usize> = cards.iter().map(|c| (c.id.as_str(), c.deps.len())).collect();
    let mut ready: Vec<&str> = indegree.iter().filter(|(_, n)| **n == 0).map(|(id, _)| *id).collect();
    let mut done = 0;
    while let Some(id) = ready.pop() {
        done += 1;
        for c in cards.iter().filter(|c| c.deps.iter().any(|d| d == id)) {
            let n = indegree.get_mut(c.id.as_str()).unwrap();
            *n -= 1;
            if *n == 0 {
                ready.push(c.id.as_str());
            }
        }
    }
    if done != cards.len() {
        let stuck: Vec<&str> = indegree.iter().filter(|(_, n)| **n > 0).map(|(id, _)| *id).collect();
        return Err(format!("ketergantungan melingkar di antara: {}", stuck.join(", ")));
    }
    Ok(())
}

fn strings(v: &Value) -> Vec<String> {
    match v {
        Value::Array(a) => a.iter().filter_map(|x| x.as_str()).map(|s| s.trim().to_string()).filter(|s| !s.is_empty()).collect(),
        Value::String(s) => s.split(',').map(|x| x.trim().to_string()).filter(|x| !x.is_empty()).collect(),
        _ => Vec::new(),
    }
}

fn parse_issues(list: &[Value]) -> Result<Vec<Card>, String> {
    if list.is_empty() || list.len() > MAX_CARDS {
        return Err(format!("issues harus berisi 1–{MAX_CARDS} issue"));
    }
    let mut cards = Vec::new();
    for (i, v) in list.iter().enumerate() {
        let title = v["judul"].as_str().unwrap_or_default().trim().to_string();
        if title.is_empty() {
            return Err(format!("issue ke-{} tanpa judul", i + 1));
        }
        let id = v["kode"].as_str().map(str::trim).filter(|s| !s.is_empty()).map(str::to_uppercase).unwrap_or_else(|| format!("ISS-{:03}", i + 1));
        if id.len() > 24 || !id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_') {
            return Err(format!("kode issue tidak sah: {id}"));
        }
        let priority = v["prioritas"].as_str().unwrap_or("P2").trim().to_uppercase();
        if !PRIORITIES.contains(&priority.as_str()) {
            return Err(format!("{id}: prioritas {priority} (P0–P3)"));
        }
        cards.push(Card {
            id,
            title,
            body: v["deskripsi"].as_str().unwrap_or_default().trim().into(),
            criteria: strings(&v["kriteria"]),
            priority,
            deps: strings(&v["tergantung"]).into_iter().map(|d| d.to_uppercase()).collect(),
            labels: strings(&v["label"]),
            estimate: v["perkiraan"].as_str().unwrap_or_default().trim().into(),
            status: "backlog".into(),
            session: String::new(),
            notes: Vec::new(),
            updated: sessions::now_ms(),
        });
    }
    check_deps(&cards)?;
    Ok(cards)
}

/// Cards whose dependencies are all done, in the order they should start:
/// priority, then the order the generator gave (foundations first).
pub fn ready(cards: &[Card]) -> Vec<String> {
    let done: HashSet<&str> = cards.iter().filter(|c| c.status == "selesai").map(|c| c.id.as_str()).collect();
    let mut out: Vec<(usize, usize, &str)> = cards
        .iter()
        .enumerate()
        .filter(|(_, c)| c.status == "backlog" && c.deps.iter().all(|d| done.contains(d.as_str())))
        .map(|(i, c)| (PRIORITIES.iter().position(|p| *p == c.priority).unwrap_or(2), i, c.id.as_str()))
        .collect();
    out.sort();
    out.into_iter().map(|(_, _, id)| id.to_string()).collect()
}

/// The owner moves a card (drag on the board, or the card's menu).
pub fn card_move(root: &Path, name: &str, id: &str, status: &str) -> Result<Value, String> {
    if !CARD_STATUS.contains(&status) {
        return Err(format!("status kartu: {}", CARD_STATUS.join(", ")));
    }
    edit(root, name, |p| {
        let card = p.cards.iter().find(|c| c.id == id).ok_or("kartu tidak ditemukan")?;
        if card.status == status { return Ok(()); }
        if card.status == "dikerjakan" && !card.session.is_empty() {
            return Err("Tugas dikunci selama dikerjakan agen. Tunggu laporan agen atau pemulihan sesi menjadi terblokir.".into());
        }
        if matches!(status, "dikerjakan" | "selesai") && !card.deps.iter().all(|dep| p.cards.iter().any(|c| &c.id == dep && c.status == "selesai")) {
            return Err("Selesaikan dependensi tugas ini terlebih dahulu.".into());
        }
        if card.status == "selesai" && p.cards.iter().any(|c| c.deps.iter().any(|dep| dep == id) && c.status != "backlog") {
            return Err("Tugas lain sudah memakai hasil tugas ini.".into());
        }
        let card = p.cards.iter_mut().find(|c| c.id == id).unwrap();
        card.status = status.into();
        card.updated = sessions::now_ms();
        if status == "backlog" {
            card.session.clear();
        }
        card.notes.push(format!("Pemilik memindahkan ke {status}."));
        let line = format!("{id} dipindahkan pemilik ke {status}");
        p.log(line);
        Ok(())
    })?;
    open(root, name)
}

pub fn card_add(root: &Path, name: &str, issue: &Value) -> Result<Value, String> {
    edit(root, name, |p| {
        gate(root, p, "issues")?;
        if p.cards.len() >= MAX_CARDS { return Err(format!("Maksimal {MAX_CARDS} tugas per blueprint.")); }
        if issue_running(p) {
            return Err("Tunggu Issue Generator selesai.".into());
        }
        let mut raw = issue.clone();
        let id = (1..=MAX_CARDS + 1).map(|i| format!("ISS-{i:03}")).find(|id| !p.cards.iter().any(|c| c.id == *id)).unwrap();
        if !raw.is_object() { return Err("Tugas harus berupa objek.".into()); }
        raw["kode"] = json!(id);
        let mut cards = p.cards.clone();
        // Parse with the declared dependencies available for validation.
        let dependencies = strings(&raw["tergantung"]);
        raw["tergantung"] = json!([]);
        let mut card = parse_issues(&[raw])?.remove(0);
        card.deps = dependencies;
        cards.push(card);
        check_deps(&cards)?;
        p.cards = cards;
        p.log(format!("{id} dibuat oleh pemilik"));
        Ok(())
    })?;
    open(root, name)
}

pub fn cards_clear(root: &Path, name: &str) -> Result<Value, String> {
    edit(root, name, |p| {
        if p.orch.running || p.cards.iter().any(|c| c.status == "dikerjakan") {
            return Err("Hentikan orchestrator dan tunggu issue yang dikerjakan selesai dulu.".into());
        }
        p.cards.clear();
        p.log("Kanban dikosongkan pemilik");
        Ok(())
    })?;
    open(root, name)
}

// ── Orchestrator ──────────────────────────────────────────────────────

pub fn orchestrate(root: &Path, name: &str, run: bool, agent: &str, parallel: u32) -> Result<Value, String> {
    edit(root, name, |p| {
        if run {
            gate(root, p, "issues")?;
            if p.cards.is_empty() {
                return Err("Belum ada issue di Kanban.".into());
            }
            if agent.trim().is_empty() {
                return Err("Pilih agen yang mengerjakan issue.".into());
            }
            p.orch.agent = agent.trim().into();
            p.orch.parallel = parallel.clamp(1, MAX_PARALLEL);
            p.orch.running = true;
            let line = format!("Orchestrator mulai: {} paralel, agen {}", p.orch.parallel, p.orch.agent);
            p.log(line);
        } else {
            p.orch.running = false;
            p.log("Orchestrator dihentikan pemilik (sesi yang berjalan dibiarkan selesai)");
        }
        Ok(())
    })?;
    let key = (root.to_path_buf(), name.trim().to_string());
    {
        let mut running = RUNNING.lock().unwrap();
        running.retain(|k| k != &key);
        if run {
            running.push(key);
        }
    }
    if run {
        TICKER.call_once(|| {
            let _ = std::thread::Builder::new().name("pipeline-orchestrator".into()).spawn(|| loop {
                std::thread::sleep(TICK);
                let all = RUNNING.lock().unwrap().clone();
                for (root, name) in all {
                    if let Err(e) = tick(&root, &name) {
                        tracing::warn!(%e, blueprint = %name, "pipeline orchestrator");
                    }
                }
            });
        });
        let _ = tick(root, name);
    }
    open(root, name)
}

fn card_prompt(p: &Pipeline, c: &Card, worker: &str) -> String {
    let dir = format!("docs/spec/{}", spec::slug(&p.name));
    if ui_language::agent_language().english() {
        let ui = if p.ui.status == "disetujui" { format!(" Use canvas design \"{}\" for the UI (kanvas_baca, or kanvas_ekspor with format react or html).", design_name(p)) } else { String::new() };
        return format!(
            "Work on issue {} from the Kanban board for blueprint \"{}\" (Jarwo Terminal). First call kanban_lapor (blueprint \"{}\", kode \"{}\", worker \"{worker}\", status dikerjakan). Include the same worker in each report. Title: {}. Description: {}. Acceptance criteria: {}. Completed dependencies: {}. Read {dir}/PRD.md, {dir}/USER_FLOW.md, and {dir}/DECISIONS.md. Use kanban_baca for other issues.{ui} Work only on this issue, follow the existing code patterns, and run relevant tests. Finish with kanban_lapor status selesai and a short English summary, or status terblokir with the reason in English.",
            c.id, p.name, p.name, c.id, c.title, c.body, c.criteria.join("; "), c.deps.join(", ")
        );
    }
    let crit = if c.criteria.is_empty() { String::new() } else { format!(" Kriteria penerimaan: {}.", c.criteria.join("; ")) };
    let deps = if c.deps.is_empty() { String::new() } else { format!(" Sudah selesai sebelumnya: {}.", c.deps.join(", ")) };
    let ui = if p.ui.status == "disetujui" { format!(" Untuk UI pakai desain \"{}\" di kanvas (kanvas_baca, kanvas_ekspor format react atau html).", design_name(p)) } else { String::new() };
    format!(
        "Kerjakan issue {} dari Kanban blueprint \"{}\" (Jarwo Terminal). Pertama panggil alat jarwo-terminal kanban_lapor (blueprint \"{}\", kode \"{}\", worker \"{worker}\", status dikerjakan); sertakan worker yang sama pada setiap laporan. \
Judul: {}. Deskripsi: {}.{crit}{deps} Rujukan: {dir}/PRD.md, {dir}/USER_FLOW.md, {dir}/DECISIONS.md; kanban_baca untuk issue lain.{ui} \
Kerjakan hanya issue ini, ikuti pola kode yang ada, jalankan tes yang relevan. Akhiri dengan kanban_lapor status selesai dan catatan singkat apa yang berubah, atau status terblokir dengan alasannya bila tidak bisa diselesaikan.",
        c.id, p.name, p.name, c.id, c.title, if c.body.is_empty() { "-" } else { c.body.as_str() }
    )
}

/// One step of a running orchestrator: notices sessions that ended without
/// reporting, then starts the next ready cards up to `parallel`.
fn tick(root: &Path, name: &str) -> Result<(), String> {
    let _guard = LOCK.lock().unwrap();
    let mut p = load(root, name)?;
    if !p.orch.running {
        RUNNING.lock().unwrap().retain(|(r, n)| !(r == root && n == name.trim()));
        return Ok(());
    }
    if let Err(error) = gate(root, &p, "issues") {
        p.orch.running = false;
        p.log(format!("Orchestrator dijeda: {error}"));
        save(root, &mut p)?;
        drop(_guard);
        changed(root, name, p.revision);
        return Ok(());
    }
    let mut dirty = false;
    let now = sessions::now_ms();
    let mut lines = Vec::new();
    for c in p.cards.iter_mut().filter(|c| c.status == "dikerjakan" && !c.session.is_empty()) {
        let alive = sessions::get(&c.session).is_some_and(|s| s.alive);
        if !alive {
            c.status = "terblokir".into();
            c.notes.push("Sesi agen berakhir sebelum melapor selesai.".into());
            c.updated = now;
            lines.push(format!("{} terblokir: sesi agen berakhir tanpa laporan", c.id));
            dirty = true;
        }
    }
    for l in lines {
        p.log(l);
    }
    let active = p.cards.iter().filter(|c| c.status == "dikerjakan").count() as u32;
    let mut free = p.orch.parallel.max(1).saturating_sub(active);
    for id in ready(&p.cards) {
        if free == 0 {
            break;
        }
        let card = p.cards.iter().find(|c| c.id == id).cloned().unwrap();
        let worker = launch::new_id();
        let started = launch::start(Start {
            agent: p.orch.agent.clone(),
            cwd: root.display().to_string(),
            title: Some(format!("{} · {}", card.id, sessions::short(&card.title, 40))),
            cols: 120,
            rows: 32,
            resume: None,
            prompt: Some(card_prompt(&p, &card, &worker)),
            chain: Vec::new(),
            id: Some(worker),
        });
        let c = p.cards.iter_mut().find(|c| c.id == id).unwrap();
        match started {
            Ok(info) => {
                c.status = "dikerjakan".into();
                c.session = info.id.clone();
                c.updated = now;
                c.notes.push(format!("Dijalankan orchestrator di sesi {}.", info.id));
                p.log(format!("{id} dijalankan ({})", card.priority));
                free -= 1;
            }
            Err(e) => {
                p.orch.running = false;
                p.log(format!("Berhenti: agen tidak bisa dijalankan — {e}"));
                save(root, &mut p)?;
                drop(_guard);
                changed(root, name, p.revision);
                return Ok(());
            }
        }
        dirty = true;
    }
    let left = |s: &str| p.cards.iter().filter(|c| c.status == s).count();
    if p.cards.iter().all(|c| c.status == "selesai") {
        p.orch.running = false;
        p.log("Semua issue selesai. Orchestrator berhenti.");
        dirty = true;
    } else if left("dikerjakan") == 0 && left("review") == 0 && ready(&p.cards).is_empty() {
        p.orch.running = false;
        let stuck: Vec<String> = p.cards.iter().filter(|c| c.status == "terblokir").map(|c| c.id.clone()).collect();
        p.log(format!("Berhenti: tidak ada issue yang bisa dijalankan (terblokir: {}). Pindahkan ke backlog untuk mencoba lagi.", if stuck.is_empty() { "-".into() } else { stuck.join(", ") }));
        dirty = true;
    }
    if dirty {
        save(root, &mut p)?;
        drop(_guard);
        changed(root, name, p.revision);
    }
    Ok(())
}

// ── The window ────────────────────────────────────────────────────────

/// The pipeline with what the window needs beside it.
pub fn open(root: &Path, name: &str) -> Result<Value, String> {
    let p = {
        let _guard = LOCK.lock().unwrap();
        load(root, name)?
    };
    let running = RUNNING.lock().unwrap().iter().any(|(r, n)| r == root && n == name.trim());
    let gates: Value = ["prd", "alur", "ui", "issues"].iter().map(|s| (s.to_string(), json!(gate(root, &p, s).err()))).collect::<serde_json::Map<_, _>>().into();
    let mut p = p;
    // A pipeline.json saying "running" from before a restart: nothing runs it.
    p.orch.running = p.orch.running && running;
    Ok(json!({
        "revision": p.revision,
        "pipeline": p,
        "gates": gates,
        "ready": ready(&p.cards),
        "diagrams": flow_diagrams(root, &p.name),
        "design": design_name(&p),
          "platform": if p.ui.platform.is_empty() { spec::load_state(root, name).map(|state| state.platform).unwrap_or_default() } else { p.ui.platform.clone() },
        "designs": project_docs::list(root, &project_docs::DESIGN).into_iter().map(|entry| entry.name).collect::<Vec<_>>(),
        "design_ready": require_design(root, &p, "ui").is_ok(),
        "flows": spec::folder(root, &p.name).ok().and_then(|dir| std::fs::read_to_string(dir.join("USER_FLOW.md")).ok()).map(|text| user_flows(&text)).unwrap_or_default(),
        "issue_running": issue_running(&p),
    }))
}

/// One row of the phone's blueprint list: the gates and the board, counted.
/// A blueprint without pipeline.json has empty statuses and no cards.
pub fn summary(root: &Path, name: &str) -> Value {
    let p = {
        let _guard = LOCK.lock().unwrap();
        load(root, name)
    };
    let Ok(p) = p else { return json!({}) };
    let running = p.orch.running && RUNNING.lock().unwrap().iter().any(|(r, n)| r == root && n == name.trim());
    let count = |status: &str| p.cards.iter().filter(|c| c.status == status).count();
    // The vote the owner waits on: a running AI round, else a tie.
    let voting = ["berjalan", "seri"].iter().find_map(|status| STAGES.iter().filter_map(|s| p.review(s).ok()).find(|r| r.mode == "ai" && r.status == *status));
    json!({
        "revision": p.revision,
        "prd": p.prd.status, "alur": p.alur.status, "ui": p.ui.status,
        "cards_total": p.cards.len(), "cards_done": count("selesai"), "cards_blocked": count("terblokir"), "cards_active": count("dikerjakan"),
        "votes_in": voting.map_or(0, |r| last_votes(&r.votes).iter().filter(|v| v.reviewer != OWNER).count()),
        "reviewers": voting.map_or(0, |r| r.reviewers.len()),
        "orchestrator_running": running,
        "issue_running": issue_running(&p),
    })
}

/// The design Review UI looks at: its name, a hash of its content (the
/// version a picture of it belongs to; not the file's time, which drawing a
/// screen touches) and its screens (name, size, the USER_FLOW
/// codes its name mentions). Screens the owner marked as references are not
/// part of the design.
pub fn ui_screens(root: &Path, name: &str) -> Result<(String, u64, Vec<Value>), String> {
    let p = {
        let _guard = LOCK.lock().unwrap();
        load(root, name)?
    };
    let design = design_name(&p);
    if !project_docs::list(root, &project_docs::DESIGN).iter().any(|e| e.name == design) {
        return Ok((design, 0, Vec::new()));
    }
    let doc = project_docs::load(root, &project_docs::DESIGN, &design)?;
    let version = {
        use std::hash::{Hash, Hasher};
        let mut h = std::collections::hash_map::DefaultHasher::new();
        doc.to_string().hash(&mut h);
        h.finish()
    };
    let codes: Vec<String> = spec::folder(root, &p.name).ok().and_then(|dir| std::fs::read_to_string(dir.join("USER_FLOW.md")).ok()).map(|text| user_flows(&text)).unwrap_or_default().iter().filter_map(|f| f["code"].as_str().map(str::to_string)).collect();
    let screens = doc["screens"].as_array().map(Vec::as_slice).unwrap_or_default().iter().filter(|s| s["ref"] != true).map(|s| {
        let title = s["name"].as_str().unwrap_or_default().to_string();
        let words: Vec<String> = title.split(|c: char| !c.is_alphanumeric()).map(str::to_uppercase).collect();
        let flows: Vec<&String> = codes.iter().filter(|c| words.iter().any(|w| w == *c)).collect();
        json!({ "id": s["id"], "name": title, "width": s["w"].as_f64().unwrap_or(390.0).round() as u64, "height": s["h"].as_f64().unwrap_or(844.0).round() as u64, "flows": flows })
    }).collect();
    Ok((design, version, screens))
}

// ── The agents' tools (JarwoFlow) ─────────────────────────────────────

pub async fn handle(payload: &Value) -> String {
    let reply = match run(payload) {
        Ok(text) => json!({ "ok": true, "text": text }),
        Err(error) => json!({ "ok": false, "error": error }),
    };
    reply.to_string()
}

fn run(p: &Value) -> Result<String, String> {
    let (_, root) = design_tool::session_root(p)?;
    let a = &p["arguments"];
    let name = a["blueprint"].as_str().unwrap_or_default().trim().to_string();
    if name.is_empty() {
        return Err("blueprint wajib diisi".into());
    }
    match p["tool"].as_str().unwrap_or_default() {
        "review_kirim" => vote(&root, &name, assigned_session(p, a, "reviewer")?, a),
        "issue_tulis" => {
            let session = assigned_session(p, a, "generator")?;
            let list = a["issues"].as_array().ok_or("issues harus berupa daftar.")?;
            submit_issues(&root, &name, session, list)
        }
        "kanban_baca" => {
            let pl = load(&root, &name)?;
            if let Some(id) = a["kode"].as_str().filter(|s| !s.trim().is_empty()) {
                let c = pl.cards.iter().find(|c| c.id.eq_ignore_ascii_case(id.trim())).ok_or("kartu tidak ditemukan")?;
                return Ok(serde_json::to_string_pretty(c).unwrap_or_default());
            }
            if pl.cards.is_empty() {
                return Ok("Kanban kosong.".into());
            }
            Ok(pl
                .cards
                .iter()
                .map(|c| format!("{} [{}] {} — {}{}", c.id, c.priority, c.status, c.title, if c.deps.is_empty() { String::new() } else { format!(" (tergantung: {})", c.deps.join(", ")) }))
                .collect::<Vec<_>>()
                .join("\n"))
        }
        "kanban_lapor" => {
            let session = assigned_session(p, a, "worker")?;
            let id = a["kode"].as_str().unwrap_or_default().trim().to_uppercase();
            let status = a["status"].as_str().unwrap_or_default().trim().to_string();
            if !["dikerjakan", "review", "selesai", "terblokir"].contains(&status.as_str()) {
                return Err("status: dikerjakan, review, selesai atau terblokir".into());
            }
            let note = a["catatan"].as_str().unwrap_or_default().trim().to_string();
            edit(&root, &name, |pl| {
                let c = pl.cards.iter_mut().find(|c| c.id == id).ok_or_else(|| format!("kartu {id} tidak ditemukan"))?;
                if c.session != session { return Err("Sesi ini tidak ditugaskan ke kartu tersebut.".into()); }
                if c.status == status && matches!(status.as_str(), "selesai" | "terblokir") { return Ok(()); }
                if !matches!(c.status.as_str(), "dikerjakan" | "review") { return Err("Tugas ini sudah tidak aktif.".into()); }
                c.status = status.clone();
                c.updated = sessions::now_ms();
                if !note.is_empty() {
                    c.notes.push(note.clone());
                }
                pl.log(format!("{id} → {status}{}", if note.is_empty() { String::new() } else { format!(": {}", sessions::short(&note, 80)) }));
                Ok(())
            })?;
            Ok(match status.as_str() {
                "selesai" => "Tercatat selesai. Orchestrator menjalankan issue berikutnya; sesi ini boleh berhenti.".into(),
                "terblokir" => "Tercatat terblokir. Pemilik akan melihatnya di Kanban.".into(),
                "review" => "Tercatat menunggu review pemilik.".into(),
                _ => "Tercatat dikerjakan.".into(),
            })
        }
        other => Err(format!("alat tidak dikenal: {other}")),
    }
}

fn assigned_session<'a>(payload: &'a Value, args: &'a Value, role: &str) -> Result<&'a str, String> {
    let session = payload["jarwo_terminal"].as_str().unwrap_or_default();
    let claimed = args[role].as_str().unwrap_or_default().trim();
    match (session, claimed) {
        ("", "") => Err(format!("Sertakan ID {role} dari tugas agen.")),
        ("", claimed) => Ok(claimed),
        (session, "") => Ok(session),
        (session, claimed) if session == claimed => Ok(session),
        _ => Err(format!("ID {role} berbeda dari sesi yang mengirim laporan.")),
    }
}

fn vote(root: &Path, name: &str, session: &str, a: &Value) -> Result<String, String> {
    let stage = a["tahap"].as_str().unwrap_or_default().trim().to_string();
    let verdict = a["keputusan"].as_str().unwrap_or_default().trim().to_lowercase();
    if !VERDICTS.contains(&verdict.as_str()) {
        return Err("keputusan: setuju, revisi atau tolak".into());
    }
    if session.is_empty() {
        return Err("Suara hanya diterima dari sesi reviewer di Jarwo Terminal.".into());
    }
    let agent = sessions::get(session).map(|s| s.agent).unwrap_or_default();
    let (status, got, of) = edit(root, name, |p| {
        let r = p.review_mut(&stage)?;
        if r.mode != "ai" || r.status != "berjalan" {
            return Err(format!("Review {} tidak sedang menunggu suara AI.", label(&stage)));
        }
        if !r.reviewers.iter().any(|x| x == session) {
            return Err("Sesi ini bukan reviewer putaran ini.".into());
        }
        r.votes.push(Vote {
            reviewer: session.into(),
            agent,
            verdict: verdict.clone(),
            notes: a["catatan"].as_str().unwrap_or_default().trim().into(),
            findings: strings(&a["temuan"]),
            at: sessions::now_ms(),
        });
        r.status = tally(&r.mode, r.reviewers.len(), &r.votes).into();
        Ok((r.status.clone(), last_votes(&r.votes).len(), r.reviewers.len()))
    })?;
    Ok(match status.as_str() {
        "berjalan" => format!("Suara tercatat ({got}/{of}). Selesai: jangan menunggu reviewer lain."),
        s => format!("Suara tercatat. Hasil voting: {s}. Selesai."),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn user_flows_give_each_flow_and_its_steps() {
        let text = "# Alur pengguna\n\n## Alur 1 · Tambah tugas\n\n| # | Langkah | Layar |\n|---|---|---|\n| 1 | Ketik judul | Daftar |\n| 2 | Simpan | Daftar |\n\n```mermaid\nflowchart TD\n  A -->|ya| B\n```\n\n## Alur 2: Hapus tugas\n| # | Langkah |\n| --- | --- |\n| 1 | Konfirmasi |\n\n## Catatan\nbukan alur\n| a | b |\n|---|---|\n| x | y |\n";
        let flows = user_flows(text);
        assert_eq!(flows.len(), 2);
        assert_eq!((flows[0]["code"].as_str(), flows[0]["name"].as_str(), flows[0]["steps"].as_u64()), (Some("A1"), Some("Tambah tugas"), Some(2)));
        assert_eq!((flows[1]["code"].as_str(), flows[1]["name"].as_str(), flows[1]["steps"].as_u64()), (Some("A2"), Some("Hapus tugas"), Some(1)));
    }

    fn v(who: &str, verdict: &str) -> Vote {
        Vote { reviewer: who.into(), verdict: verdict.into(), ..Default::default() }
    }

    fn card(id: &str, prio: &str, deps: &[&str], status: &str) -> Card {
        Card { id: id.into(), title: id.into(), priority: prio.into(), deps: deps.iter().map(|d| d.to_string()).collect(), status: status.into(), ..Default::default() }
    }

    #[test]
    fn ai_voting_waits_for_every_reviewer_then_takes_the_majority() {
        assert_eq!(tally("ai", 2, &[v("a", "setuju")]), "berjalan");
        assert_eq!(tally("ai", 2, &[v("a", "setuju"), v("b", "setuju")]), "disetujui");
        assert_eq!(tally("ai", 2, &[v("a", "setuju"), v("b", "revisi")]), "seri");
        assert_eq!(tally("ai", 3, &[v("a", "setuju"), v("b", "revisi"), v("c", "tolak")]), "revisi");
        assert_eq!(tally("ai", 3, &[v("a", "tolak"), v("b", "tolak"), v("c", "setuju")]), "ditolak");
        assert_eq!(tally("ai", 3, &[v("a", "setuju"), v("b", "setuju"), v("c", "tolak")]), "disetujui");
    }

    #[test]
    fn a_reviewer_who_votes_again_counts_once() {
        assert_eq!(tally("ai", 2, &[v("a", "revisi"), v("a", "setuju")]), "berjalan");
        assert_eq!(tally("ai", 2, &[v("a", "revisi"), v("a", "setuju"), v("b", "setuju")]), "disetujui");
    }

    #[test]
    fn the_owner_decides_and_breaks_ties() {
        assert_eq!(tally("manusia", 0, &[]), "berjalan");
        assert_eq!(tally("manusia", 0, &[v(OWNER, "setuju")]), "disetujui");
        assert_eq!(tally("ai", 2, &[v("a", "setuju"), v("b", "revisi"), v(OWNER, "revisi")]), "revisi");
        assert_eq!(tally("ai", 2, &[v("a", "tolak"), v("b", "tolak"), v(OWNER, "setuju")]), "disetujui");
    }

    #[test]
    fn prd_can_be_reviewed_manually_before_the_rest_of_the_blueprint_is_written() {
        let root = std::env::temp_dir().join(format!("jt-prd-{}-{}", std::process::id(), sessions::now_ms()));
        let name = "OfficeHub";
        spec::create(&root, name, "Internal office workspace", "").unwrap();
        assert!(review_decide(&root, name, "prd", "setuju", "").is_err());
        std::fs::write(spec::folder(&root, name).unwrap().join("PRD.md"), "# OfficeHub").unwrap();
        assert!(review_start(&root, name, "prd", "unknown", &[], "").is_err());
        let approval = review_decide(&root, name, "prd", "setuju", "Siap lanjut").unwrap();
        assert_eq!(approval["pipeline"]["prd"]["status"], "disetujui");
        assert!(approval["gates"]["alur"].as_str().unwrap().contains("USER_FLOW.md"));
        std::fs::write(spec::folder(&root, name).unwrap().join("USER_FLOW.md"), "# Alur OfficeHub").unwrap();
        assert!(open(&root, name).unwrap()["gates"]["alur"].is_null());
        assert_eq!(open(&root, name).unwrap()["pipeline"]["prd"]["votes"][0]["notes"], "Siap lanjut");
        assert!(open(&root, name).unwrap()["pipeline"]["prd"]["reviewers"].as_array().unwrap().is_empty());
        assert!(root.starts_with(std::env::temp_dir()));
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn assigned_reviewers_can_vote_without_session_environment_or_hooks() {
        let root = std::env::temp_dir().join(format!("jt-voting-{}-{}", std::process::id(), sessions::now_ms()));
        let name = "OfficeHub";
        spec::create(&root, name, "Internal office workspace", "").unwrap();
        edit(&root, name, |p| {
            p.prd = Review { mode: "ai".into(), status: "berjalan".into(), reviewers: vec!["first".into(), "second".into()], ..Default::default() };
            Ok(())
        }).unwrap();
        let first = json!({ "reviewer": "first", "tahap": "prd", "keputusan": "setuju" });
        let second = json!({ "reviewer": "second", "tahap": "prd", "keputusan": "setuju" });
        assert!(assigned_session(&json!({"jarwo_terminal": "first"}), &second, "reviewer").is_err());
        assert!(assigned_session(&Value::Null, &Value::Null, "reviewer").is_err());
        let request = Value::Null;
        vote(&root, name, assigned_session(&request, &first, "reviewer").unwrap(), &first).unwrap();
        assert_eq!(load(&root, name).unwrap().prd.status, "berjalan");
        vote(&root, name, assigned_session(&request, &second, "reviewer").unwrap(), &second).unwrap();
        assert_eq!(load(&root, name).unwrap().prd.status, "disetujui");
        assert!(root.starts_with(std::env::temp_dir()));
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn dependencies_must_exist_and_not_loop() {
        assert!(check_deps(&[card("A", "P0", &[], "backlog"), card("B", "P1", &["A"], "backlog")]).is_ok());
        assert!(check_deps(&[card("A", "P0", &["X"], "backlog")]).unwrap_err().contains("X"));
        assert!(check_deps(&[card("A", "P0", &["B"], "backlog"), card("B", "P0", &["A"], "backlog")]).unwrap_err().contains("melingkar"));
        assert!(check_deps(&[card("A", "P0", &["A"], "backlog")]).is_err());
        assert!(check_deps(&[card("A", "P0", &[], "backlog"), card("A", "P1", &[], "backlog")]).is_err());
    }

    #[test]
    fn empty_revision_is_rejected_before_trying_to_send_to_an_agent() {
        let root = std::env::temp_dir().join(format!("jt-empty-revision-{}-{}", std::process::id(), sessions::now_ms()));
        spec::create(&root, "Review", "Test", "author").unwrap();
        std::fs::write(spec::folder(&root, "Review").unwrap().join("PRD.md"), "# Review").unwrap();
        assert!(revise(&root, "Review", "prd", "missing-session", "").unwrap_err().contains("catatan revisi"));
        assert!(root.starts_with(std::env::temp_dir()));
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn ready_cards_follow_dependencies_then_priority_then_order() {
        let cards = vec![
            card("ISS-001", "P1", &[], "selesai"),
            card("ISS-002", "P2", &["ISS-001"], "backlog"),
            card("ISS-003", "P0", &["ISS-001"], "backlog"),
            card("ISS-004", "P0", &["ISS-005"], "backlog"),
            card("ISS-005", "P1", &[], "dikerjakan"),
            card("ISS-006", "P2", &[], "backlog"),
        ];
        assert_eq!(ready(&cards), vec!["ISS-003", "ISS-002", "ISS-006"]);
    }

    #[test]
    fn issues_from_the_generator() {
        let list = serde_json::json!([
            { "kode": "iss-001", "judul": "Skema database", "prioritas": "p0", "kriteria": ["migrasi jalan"], "label": "db, backend" },
            { "judul": "API cuti", "tergantung": ["ISS-001"] },
        ]);
        let cards = parse_issues(list.as_array().unwrap()).unwrap();
        assert_eq!(cards[0].id, "ISS-001");
        assert_eq!(cards[0].priority, "P0");
        assert_eq!(cards[0].labels, vec!["db", "backend"]);
        assert_eq!(cards[1].id, "ISS-002");
        assert_eq!(cards[1].priority, "P2");
        assert_eq!(cards[1].status, "backlog");
        assert!(parse_issues(serde_json::json!([{ "judul": "x", "prioritas": "P9" }]).as_array().unwrap()).is_err());
        assert!(parse_issues(serde_json::json!([{ "judul": "x", "tergantung": ["ISS-404"] }]).as_array().unwrap()).is_err());
    }

    #[test]
    fn assigned_work_stays_locked_until_the_worker_reports_even_without_live_session() {
        let root = std::env::temp_dir().join(format!("jt-locked-{}-{}", std::process::id(), sessions::now_ms()));
        let name = "Locked queue";
        spec::create(&root, name, "Queue locking", "").unwrap();
        edit(&root, name, |p| {
            let mut task = card("ISS-001", "P0", &[], "dikerjakan");
            task.session = "worker-awaiting-registration".into();
            p.cards = vec![task, card("ISS-002", "P1", &["ISS-001"], "backlog")];
            Ok(())
        }).unwrap();
        for status in ["backlog", "review", "selesai", "terblokir"] {
            assert!(card_move(&root, name, "ISS-001", status).is_err(), "assigned work moved to {status}");
        }
        assert_eq!(load(&root, name).unwrap().cards[0].status, "dikerjakan");
        assert!(ready(&load(&root, name).unwrap().cards).is_empty());
        assert!(root.starts_with(std::env::temp_dir()));
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn accepted_blueprint_issues_enter_kanban_in_dependency_order() {
        let base = std::env::temp_dir().canonicalize().unwrap();
        let root = base.join(format!("jt-full-flow-{}-{}", std::process::id(), sessions::now_ms()));
        let name = "OfficeHub";
        spec::create(&root, name, "Internal office workspace", "").unwrap();
        let docs = spec::folder(&root, name).unwrap();
        for file in ["PRD.md", "USER_FLOW.md"] { std::fs::write(docs.join(file), "# OfficeHub").unwrap(); }
        assert!(review_decide(&root, name, "alur", "setuju", "").is_err());
        review_decide(&root, name, "prd", "setuju", "").unwrap();
        review_decide(&root, name, "alur", "setuju", "").unwrap();
        assert!(review_decide(&root, name, "ui", "setuju", "").is_err());
        project_docs::save(&root, &project_docs::DESIGN, "Alternate UI", &json!({"screens": [{"name":"Dashboard"}]})).unwrap();
        link_design(&root, name, "Alternate UI").unwrap();
        review_decide(&root, name, "ui", "setuju", "").unwrap();
        edit(&root, name, |p| { p.issue_session = "generator".into(); Ok(()) }).unwrap();
        let list = json!([
            {"kode":"ISS-001","judul":"Fondasi","prioritas":"P2"},
            {"kode":"ISS-002","judul":"API","prioritas":"P0","tergantung":["ISS-001"]},
        ]);
        let list = list.as_array().unwrap();
        assert!(submit_issues(&root, name, "other", list).is_err());
        submit_issues(&root, name, "generator", list).unwrap();
        assert_eq!(open(&root, name).unwrap()["ready"], json!(["ISS-001"]));
        assert!(card_move(&root, name, "ISS-002", "selesai").is_err());
        assert_eq!(card_move(&root, name, "ISS-001", "selesai").unwrap()["ready"], json!(["ISS-002"]));
        assert!(submit_issues(&root, name, "generator", list).is_err());
        assert!(root.canonicalize().unwrap().starts_with(&base));
        std::fs::remove_dir_all(root).unwrap();
    }

    fn blueprint_with_prd(tag: &str) -> PathBuf {
        let root = std::env::temp_dir().join(format!("jt-{tag}-{}-{}", std::process::id(), sessions::now_ms()));
        spec::create(&root, "Rev", "Revision test", "").unwrap();
        std::fs::write(spec::folder(&root, "Rev").unwrap().join("PRD.md"), "# PRD").unwrap();
        root
    }

    #[test]
    fn every_change_raises_the_revision_and_stale_decisions_are_refused() {
        let root = blueprint_with_prd("revision");
        assert_eq!(open(&root, "Rev").unwrap()["revision"], 1, "a pipeline without a file starts at 1");
        assert_eq!(review_start(&root, "Rev", "prd", "manusia", &[], "").unwrap()["revision"], 2);
        // A phone that read revision 1 decides: refused, and nothing is written.
        let stale = guarded(Guard { revision: Some(1), ..Guard::default() }, || review_decide(&root, "Rev", "prd", "setuju", ""));
        assert_eq!(stale.unwrap_err(), STALE);
        // A decision on another round than the one running.
        let other_round = guarded(Guard { revision: Some(2), round: Some(("prd".into(), 0)), ..Guard::default() }, || review_decide(&root, "Rev", "prd", "setuju", ""));
        assert_eq!(other_round.unwrap_err(), STALE);
        assert_eq!(open(&root, "Rev").unwrap()["revision"], 2);
        let guard = Guard { revision: Some(2), round: Some(("prd".into(), 1)), note: "dari HP: setujui PRD".into() };
        let done = guarded(guard, || review_decide(&root, "Rev", "prd", "setuju", "")).unwrap();
        assert_eq!(done["revision"], 3);
        assert_eq!(done["pipeline"]["prd"]["status"], "disetujui");
        assert!(done["pipeline"]["orch"]["log"].as_array().unwrap().last().unwrap().as_str().unwrap().ends_with("dari HP: setujui PRD"));
        // The guard held for that call only.
        assert_eq!(review_decide(&root, "Rev", "prd", "setuju", "").unwrap()["revision"], 4);
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn two_devices_deciding_at_once_one_wins() {
        let root = blueprint_with_prd("race");
        let seen = review_start(&root, "Rev", "prd", "manusia", &[], "").unwrap()["revision"].as_u64().unwrap();
        let decide = |root: PathBuf| std::thread::spawn(move || guarded(Guard { revision: Some(seen), ..Guard::default() }, || review_decide(&root, "Rev", "prd", "setuju", "")));
        let results = [decide(root.clone()), decide(root.clone())].map(|t| t.join().unwrap());
        assert_eq!(results.iter().filter(|r| r.is_ok()).count(), 1);
        assert!(results.iter().any(|r| r.as_ref().err().map(String::as_str) == Some(STALE)));
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn a_blueprint_without_pipeline_has_an_empty_summary() {
        let root = blueprint_with_prd("summary");
        let s = summary(&root, "Rev");
        assert_eq!((s["prd"].as_str(), s["cards_total"].as_u64(), s["orchestrator_running"].as_bool()), (Some(""), Some(0), Some(false)));
        assert!(!spec::folder(&root, "Rev").unwrap().join(FILE).exists(), "reading writes nothing");
        assert!(ui_screens(&root, "Rev").unwrap().2.is_empty());
        std::fs::remove_dir_all(root).unwrap();
    }
}
