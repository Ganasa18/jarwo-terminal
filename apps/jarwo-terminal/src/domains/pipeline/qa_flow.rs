//! QA after review. A card that passes review (the owner's approval, the AI
//! reviewer's, or a worker's report when no review is asked) goes to the QA
//! queue when it changed what people see in the app, else straight to done.
//! Each queued card gets a Docker VM of its own (domains/qa) and a tester
//! session with the computer tools (qa_layar, qa_aksi), up to the QA queue's
//! limit; the tester reports with kanban_lapor and the run's recording is kept.
//!
//! The queues (workers, AI reviewers, testers) each have their own limit, and
//! every queue together stays under the workspace's `max_sessions`.

use super::*;
use crate::domains::{jev, qa};
use serde_json::Map;

/// A card with this label is always tested; with `NO_QA_LABEL`, never.
pub const QA_LABEL: &str = "perlu-qa";
pub const NO_QA_LABEL: &str = "tanpa-qa";

/// Files that show in the app: pages, components, styles, the API they call.
/// Docs and tests do not.
pub fn shows_in_app(path: &str) -> bool {
    const EXT: [&str; 13] = ["tsx", "jsx", "vue", "svelte", "astro", "html", "css", "scss", "sass", "less", "dart", "erb", "hbs"];
    const DIRS: [&str; 13] = ["pages", "components", "app", "views", "screens", "routes", "api", "handlers", "controllers", "public", "static", "templates", "layouts"];
    const NOT: [&str; 7] = ["test", "tests", "__tests__", "e2e", "docs", ".github", ".jarwo"];
    let p = path.trim().replace('\\', "/").to_lowercase();
    let mut parts: Vec<&str> = p.split('/').filter(|s| !s.is_empty()).collect();
    let Some(name) = parts.pop() else { return false };
    if name.ends_with(".md") || name.contains(".test.") || name.contains(".spec.") || parts.iter().any(|d| NOT.contains(d)) {
        return false;
    }
    EXT.iter().any(|e| name.ends_with(&format!(".{e}"))) || parts.iter().any(|d| DIRS.contains(d))
}

/// What settles QA without asking anyone: QA off, the labels, the route, or
/// changed files none of which show in the app. `None`: it has to be judged.
pub(super) fn rule(q: &Qa, labels: &[String], files: Option<&[String]>) -> Option<(bool, &'static str)> {
    let has = |l: &str| labels.iter().any(|x| x.trim().eq_ignore_ascii_case(l));
    if !q.enabled {
        return Some((false, ""));
    }
    if has(NO_QA_LABEL) {
        return Some((false, "label tanpa-qa."));
    }
    if has(QA_LABEL) {
        return Some((true, "label perlu-qa."));
    }
    if q.route == "all" {
        return Some((true, "Orkestrasi › QA menguji semua kartu."));
    }
    match files {
        Some(f) if !f.iter().any(|p| shows_in_app(p)) => Some((false, "tidak ada file yang tampil di app yang berubah.")),
        _ => None,
    }
}

/// Jev's answer counts from this confidence; below it the agent's word decides.
const JEV_SURE: f64 = 0.7;

/// What the agent that passed the card said ("vm", "tanpa_vm"), as a decision.
pub(super) fn agent_call(c: &Card) -> Option<(bool, String)> {
    let why = c.qa_why.trim();
    let because = |fallback: &str| if why.is_empty() { fallback.to_string() } else { why.to_string() };
    match c.qa_hint.as_str() {
        "vm" => Some((true, format!("menurut agen: {}", because("perlu dicoba di VM.")))),
        "tanpa_vm" => Some((false, format!("menurut agen: {}", because("tesnya sudah mencakup perubahan ini.")))),
        _ => None,
    }
}

/// A card the rules leave open: Jev when its key is set and it is sure enough,
/// else the agent that passed the card (an LLM), else tested to be safe.
fn judge(c: &Card, files: Option<&[String]>) -> (bool, String) {
    let mut choices = Map::new();
    choices.insert("vm".into(), json!("An agent still has to try it by hand on the running app (web or desktop): new or changed screens, forms, navigation or interactions that no test in the report covers."));
    choices.insert("tanpa_vm".into(), json!("No VM needed: the report's unit or browser tests already cover the acceptance criteria, or the change is config, content, types, build tooling, styles checked by tests, or docs."));
    let report = c.notes.iter().rev().find(|n| !n.starts_with("Pemilik ") && !n.starts_with("Dijalankan ") && !n.starts_with("QA") && !n.starts_with("Safe Anything ")).map(String::as_str).unwrap_or("-");
    let files = files.map(|f| f.iter().take(40).cloned().collect::<Vec<_>>().join(", ")).unwrap_or_else(|| "unknown (shared branch)".into());
    let context = format!(
        "Card {}: {}\nDescription: {}\nAcceptance criteria: {}\nLabels: {}\nChanged files: {files}\nWorker/reviewer report: {report}",
        c.id, c.title, c.body.chars().take(1200).collect::<String>(), c.criteria.join("; "), c.labels.join(", ")
    );
    let jev = jev::decide("This card passed review. Does it still need an agent to test it on screen inside a QA VM before it counts as done?", &choices, &context);
    let unsure = match jev.as_ref().map(|v| (v["choice"].as_str().unwrap_or_default().to_string(), v["confidence"].as_f64().unwrap_or(0.0))) {
        Some((choice, sure)) if sure >= JEV_SURE => {
            let what = if choice == "vm" { "perlu dicoba di VM" } else { "tes yang ada sudah cukup" };
            return (choice == "vm", format!("Jev ({:.0}% yakin): {what}.", sure * 100.0));
        }
        Some((_, sure)) => format!(" Jev ragu ({:.0}%).", sure * 100.0),
        None => String::new(),
    };
    match agent_call(c) {
        Some((vm, why)) => (vm, format!("{why}{unsure}")),
        None => (true, format!("belum ada yang memutuskan; dites agar aman.{unsure}")),
    }
}

/// Where a card that passed review goes ("qa" or "selesai"), and the note
/// that says why, for the card's activity (empty when QA is off). Asked
/// before its branch is merged: the files come from its branch (branches.rs).
pub(super) fn passed(root: &Path, s: &Orchestration, p: &Pipeline, card: &Card) -> (&'static str, String, &'static str) {
    if !s.qa.enabled {
        return ("selesai", String::new(), "skipped");
    }
    if card.last_check {
        return ("qa", "QA di VM: pemeriksaan akhir atas semua kartu.".into(), "queued");
    }
    let files = branches::changed_files(root, s, p, card);
    let policy = rule(&s.qa, &card.labels, files.as_deref());
    let (vm, why) = match policy {
        Some((vm, why)) => (vm, why.to_string()),
        None => judge(card, files.as_deref()),
    };
    if vm { return ("qa", format!("QA di VM: {why}"), "queued"); }
    let excluded = card.labels.iter().any(|l| l.trim().eq_ignore_ascii_case(NO_QA_LABEL));
    let disposition = if policy.is_some() && !excluded { "not_applicable" } else { "skipped" };
    ("selesai", format!("Tanpa VM QA: {why}"), disposition)
}

/// Sessions the pipeline runs now: workers, AI reviewers, testers.
pub(super) fn busy(p: &Pipeline) -> u32 {
    p.cards.iter().filter(|c| {
        (c.status == "dikerjakan" && !c.session.is_empty()) || (c.status == "review" && !c.reviewer.is_empty()) || (c.status == "qa" && !c.tester.is_empty())
    }).count() as u32
}

/// A free AI reviewer: under the review queue's limit and the workspace's.
pub(super) fn review_slot(p: &Pipeline, s: &Orchestration) -> bool {
    let reviewing = p.cards.iter().filter(|c| c.status == "review" && !c.reviewer.is_empty()).count() as u32;
    reviewing < s.review_parallel.max(1) && busy(p) < s.max_sessions.max(1)
}

/// Something still waits in a queue the ticker serves even when the
/// orchestrator was stopped (QA, AI reviews waiting).
pub fn qa_active(p: &Pipeline) -> bool {
    p.cards.iter().any(|c| c.status == "qa" || (c.status == "review" && c.ai_waiting))
}

/// Stops a card's VM and keeps its recording beside the workspace.
pub(super) fn end_run(root: &Path, p: &mut Pipeline, id: &str) {
    let Some(c) = p.cards.iter_mut().find(|c| c.id == id) else { return };
    diagnostics::capture_build(c);
    c.tester.clear();
    if c.vm.is_empty() {
        return;
    }
    let to = qa::recording_path(root, &c.id);
    if qa::stop(&c.vm, Some(&to)) {
        c.recordings.push(to.strip_prefix(root).map(|r| r.to_string_lossy().replace('\\', "/")).unwrap_or_default());
    }
    c.vm.clear();
}

/// Where the app comes from when it is not running: the dev branch's folder
/// the session works in (every merged card together), else the workspace.
fn app_source(root: &Path, p: &Pipeline, s: &Orchestration, english: bool) -> String {
    let dev = branches::dev_branch(p);
    match (branches::active(root, s), english) {
        (true, true) => format!("start it from this folder (git branch {dev}, which holds this issue merged with the others done so far); do not switch branches or create a git worktree"),
        (true, false) => format!("jalankan dari folder ini (branch git {dev}, berisi issue ini yang sudah digabung dengan issue lain yang selesai); jangan pindah branch atau membuat git worktree"),
        (false, true) => "start it from this folder; do not create a git worktree or copy the repo".into(),
        (false, false) => "jalankan dari folder ini; jangan membuat git worktree atau menyalin repo".into(),
    }
}

fn qa_prompt(root: &Path, here: &Path, p: &Pipeline, c: &Card, s: &Orchestration, tester: &str, vm: &str) -> String {
    let dir = spec_dir(root, here, p);
    let q = &s.qa;
    if ui_language::agent_language().english() {
        return format!(
            "Test issue {} from the Kanban board for blueprint \"{}\" (Jarwo Terminal) in QA VM {vm}: a Docker container apart from the owner's PC, with a browser on a {} screen. First decide from the issue and the code what has to be tried. A web page: open the app at {} (the PC as the VM sees it); if it is not running, {}, listening on 0.0.0.0 at that port. A desktop app: call qa_app with the command that builds it for Linux, and it opens on the VM's screen. No screen (a CLI, a library): run the project's tests and commands for the criteria instead. Do not change the code. See the screen with qa_layar and drive it with qa_aksi (click, type, key, scroll, open a URL): one step, then look again. Title: {}. Acceptance criteria: {}. Also follow the related flows in {dir}/USER_FLOW.md. Report with kanban_lapor (blueprint \"{}\", kode \"{}\", worker \"{tester}\"): status selesai when every criterion holds on screen, or status revisi with each finding on its own line (step, expected, what happened). When the app cannot be built, started or opened in the VM for a reason outside this issue, report terblokir with that reason, not revisi. The screen is recorded.",
            c.id, p.name, q.screen, q.app_url, app_source(root, p, s, true), c.title, c.wanted().join("; "), p.name, c.id
        );
    }
    let crit = if c.wanted().is_empty() { "-".to_string() } else { c.wanted().join("; ") };
    format!(
        "Uji issue {} dari Kanban blueprint \"{}\" (Jarwo Terminal) di VM QA {vm}: container Docker terpisah dari PC pemilik, dengan browser di layar {}. Tentukan dulu dari issue dan kodenya apa yang harus dicoba. Halaman web: buka app di {} (PC dilihat dari VM); bila belum jalan, {}, dengarkan di 0.0.0.0 pada port itu. App desktop: panggil qa_app dengan perintah yang membangunnya untuk Linux, lalu app terbuka di layar VM. Tanpa layar (CLI, library): jalankan tes dan perintah proyek untuk kriterianya. Jangan ubah kode. \
Lihat layar dengan qa_layar dan kendalikan dengan qa_aksi (klik, ketik, tombol, gulir, buka URL): satu langkah, lalu lihat lagi. Judul: {}. Kriteria penerimaan: {crit}. Ikuti juga alur terkait di {dir}/USER_FLOW.md. \
Lapor dengan alat jarwo-terminal kanban_lapor (blueprint \"{}\", kode \"{}\", worker \"{tester}\"): status selesai bila semua kriteria terpenuhi di layar, atau status revisi dengan tiap temuan satu baris (langkah, yang diharapkan, yang terjadi). Bila app tidak bisa dibangun, dijalankan atau dibuka di VM karena sebab di luar issue ini, lapor terblokir dengan sebabnya, bukan revisi. Layar direkam.",
        c.id, p.name, q.screen, q.app_url, app_source(root, p, s, false), c.title, p.name, c.id
    )
}

/// Cards in the QA queue, in the order they start: priority, then the board's order.
fn queued(p: &Pipeline) -> Vec<String> {
    let mut out: Vec<(usize, usize, String)> = p.cards.iter().enumerate()
        .filter(|(_, c)| c.status == "qa" && c.tester.is_empty() && !qa_held(c) && package::tested_with(p, c).is_none())
        .map(|(i, c)| (PRIORITIES.iter().position(|x| *x == c.priority).unwrap_or(2), i, c.id.clone()))
        .collect();
    out.sort();
    out.into_iter().map(|(_, _, id)| id).collect()
}

/// One step of the queues after review: testers that ended without a
/// report, AI reviews that waited, then a VM and a tester for each queued
/// card while there is room. Returns whether anything changed.
pub(super) fn qa_tick(root: &Path, p: &mut Pipeline, s: &Orchestration, tell: &mut Vec<String>) -> bool {
    // Testers that ended or went quiet without a verdict: tested again later (waits.rs).
    let mut dirty = recover_testers(root, p, s, tell);
    let waiting: Vec<String> = p.cards.iter().filter(|c| c.status == "review" && c.ai_waiting && c.reviewer.is_empty() && !qa_held(c) && chain::waits_with(p, c).is_none()).map(|c| c.id.clone()).collect();
    for id in waiting {
        if !review_slot(p, s) {
            break;
        }
        if p.cards.iter().find(|c| c.id == id).is_some_and(|c| reviewer_out(s, c)) {
            continue;
        }
        tell.extend(advance(root, p, s, &id, Next::AiReview, ""));
        dirty = true;
    }
    let testing = p.cards.iter().filter(|c| c.status == "qa" && !c.tester.is_empty()).count() as u32;
    let mut free = s.qa.parallel.max(1).saturating_sub(testing);
    for id in queued(p) {
        if free == 0 || busy(p) >= s.max_sessions.max(1) {
            break;
        }
        let card = p.cards.iter().find(|c| c.id == id).cloned().unwrap();
        let agent = tester_for(s, p, &card);
        if agent.is_empty() {
            tell.extend(advance(root, p, s, &id, Next::Status("terblokir"), "Pilih agen penguji QA di Orkestrasi."));
            dirty = true;
            continue;
        }
        if let Err(why) = qa::ready() {
            let now = crate::helpers::time::now_ms();
            if p.orch.qa_wait.is_empty() {
                p.cards.iter_mut().find(|c| c.id == id).unwrap().updated = now;
            } else if now.saturating_sub(card.updated.max(card.hold_until)) >= HOLD_MS {
                tell.extend(advance(root, p, s, &id, Next::Status("terblokir"), &format!("Infrastruktur QA belum siap: {why}")));
                p.orch.qa_wait.clear();
                return true;
            }
            if p.orch.qa_wait != why {
                p.event(&id, "qa_waits", &[&why], format!("QA menunggu: {why}"));
                tell.push(format!("QA menunggu: {why}"));
                p.orch.qa_wait = why;
                dirty = true;
            }
            break;
        }
        // Started below, so the change is saved with it.
        p.orch.qa_wait.clear();
        let vm = qa::name_for(root, &p.name, &id);
        if let Some(c) = p.cards.iter_mut().find(|c| c.id == id) {
            c.qa_attempts = c.qa_attempts.saturating_add(1);
        }
        if let Err(e) = qa::start(&vm, &qa::VmSpec { ram_gb: s.qa.ram_gb, cpus: s.qa.cpus, disk_gb: s.qa.disk_gb, screen: s.qa.screen.clone(), url: s.qa.app_url.clone() }) {
            let line = format!("VM QA untuk {id} tidak bisa dijalankan: {e}");
            qa_again(root, p, s, &id, &line, false, false);
            tell.push(line);
            p.orch.qa_wait = e;
            return true;
        }
        // The tester runs the app from the dev branch, every merged card together (branches.rs).
        let here = match branches::qa_dir(root, s, p) {
            Ok(here) => here,
            Err(e) => {
                qa::stop(&vm, None);
                let line = format!("{id}: folder integrasi QA tidak tersedia: {e}");
                qa_again(root, p, s, &id, &line, false, false);
                tell.push(line);
                return true;
            }
        };
        let (head, tree, context) = match branches::snapshot(&here).and_then(|(head, tree)| {
            Ok((head, tree, convergence::context(root, p, &card)?))
        }) {
            Ok(pair) => pair,
            Err(e) => {
                qa::stop(&vm, None);
                tell.extend(advance(root, p, s, &id, Next::Status("terblokir"), &format!("Revisi QA tidak tersedia: {e}")));
                return true;
            }
        };
        match start(root, &here, &agent, &card, "QA ", |tester| {
            qa_prompt(root, &here, p, &card, s, tester, &vm) + &package::qa_rule_for(p, &card, ui_language::agent_language().english()) + &convergence::instructions(ui_language::agent_language().english())
            + &security::objective(root, &card, &here, true)
        }) {
            Ok(info) => {
                qa::bind(&info.id, &vm);
                let c = p.cards.iter_mut().find(|c| c.id == id).unwrap();
                c.tester = info.id.clone();
                c.qa_revision = head;
                c.verification_tree = tree;
                c.verification_context = context;
                c.vm = vm;
                c.updated = crate::helpers::time::now_ms();
                c.notes.push(format!("QA di VM, sesi {}.", info.id));
                p.ran(&id, "qa_run", &info, &format!("{} CPU, {} GB", s.qa.cpus, s.qa.ram_gb), format!("{id} dites ({agent}, VM {}·{} GB)", s.qa.cpus, s.qa.ram_gb));
                free -= 1;
            }
            Err(e) => {
                qa::stop(&vm, None);
                let line = format!("{id}: penguji QA tidak bisa dijalankan: {e}");
                qa_again(root, p, s, &id, &line, false, false);
                tell.push(line);
                return true;
            }
        }
        dirty = true;
    }
    dirty
}
