//! The orchestrator: an agent session per ready card, highest priority
//! first, up to `parallel` at a time, checked every tick. How it runs (who
//! works, what happens after a report, when it stops) is the workspace's
//! orchestration (orchestration.rs).

use super::*;

pub fn orchestrate(root: &Path, name: &str, run: bool, agent: &str, parallel: u32) -> Result<Value, String> {
    let s = orchestration(root);
    edit(root, name, |p| {
        if run {
            gate(root, p, "issues")?;
            if p.cards.is_empty() {
                return Err("Belum ada issue di Kanban.".into());
            }
            let agent = agent_for(&s, p, &Card::default(), agent);
            if agent.is_empty() {
                return Err("Pilih agen yang mengerjakan issue.".into());
            }
            p.orch.agent = agent;
            p.orch.parallel = if parallel == 0 { s.parallel } else { parallel }.clamp(1, MAX_PARALLEL);
            p.orch.running = true;
            p.orch.blocked_run = 0;
            let line = format!("Orchestrator mulai: {} paralel, agen {}", p.orch.parallel, p.orch.agent);
            p.log(line);
        } else {
            p.orch.running = false;
            p.log("Orchestrator dihentikan pemilik (sesi yang berjalan dibiarkan selesai)");
        }
        Ok(())
    })?;
    let key = (root.to_path_buf(), name.trim().to_string());
    RUNNING.lock().unwrap().retain(|k| k != &key);
    // Stopped, the QA queue and waiting AI reviews still go on.
    if run || load(root, name).is_ok_and(|p| watched(&p)) {
        watch(root, name);
    }
    if run {
        let _ = tick(root, name);
    }
    open(root, name)
}

/// The ticker serves this blueprint (its orchestrator runs, or a card waits in QA).
pub(super) fn watch(root: &Path, name: &str) {
    let key = (root.to_path_buf(), name.trim().to_string());
    {
        let mut running = RUNNING.lock().unwrap();
        if !running.contains(&key) {
            running.push(key);
        }
    }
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
}

/// Where the worker works and what it checks first (orchestration: branch, tests).
fn work_rules(root: &Path, here: &Path, s: &Orchestration, p: &Pipeline, c: &Card, english: bool) -> String {
    let mut out = String::new();
    if branches::active(root, s) {
        out += &branches::work_rule(root, s, p, c, english);
    } else if s.branch_per_issue {
        out += &if english { format!(" Work on git branch issue/{} (create it from the current branch if it does not exist); do not commit to any other branch.", c.id) } else { format!(" Kerjakan di branch git issue/{} (buat dari branch saat ini bila belum ada); jangan commit ke branch lain.", c.id) };
    }
    if s.tests_required {
        out += if english { " Run the project's tests. Report selesai only if they pass, with PASS | command | result in your note." } else { " Jalankan tes proyek. Lapor selesai hanya bila lulus dengan catatan PASS | perintah | hasil." };
    }
    out += &(test_gate::rule(root, english) + convergence::stay(english));
    out += if english {
        " On a block, prefix the cause REQUIREMENT (ask one question), ENVIRONMENT, TRANSIENT or IMPLEMENTATION | failure | different fix | recheck. Do not weaken tests, delegate or repeat a failed approach."
    } else {
        " Bila terblokir, awali sebab dengan REQUIREMENT (satu pertanyaan), ENVIRONMENT, TRANSIENT atau IMPLEMENTATION | kegagalan | perbaikan berbeda | uji ulang. Jangan lemahkan tes, delegasikan atau ulangi cara yang gagal."
    };
    out += &crate::domains::knowledge::prompt_rule(here, crate::domains::knowledge::Role::Work, &c.id, english);
    out + &qa_rule(s, english)
}

/// Asks the agent that passes a card whether it still needs a QA VM (qa_flow.rs judges with it).
fn qa_rule(s: &Orchestration, english: bool) -> String {
    if !s.qa.enabled || s.qa.route == "all" {
        return String::new();
    }
    if english {
        " When you report selesai, also set qa: vm if someone still has to try it by hand on the running app (web or desktop), or tanpa_vm if your tests already cover the criteria; one line why in qa_alasan.".into()
    } else {
        " Saat lapor selesai, isi juga qa: vm bila masih perlu dicoba manual pada app yang jalan (web atau desktop), atau tanpa_vm bila tes sudah mencakup kriterianya; satu kalimat alasannya di qa_alasan.".into()
    }
}

/// The blueprint's documents as seen from `here`, where a session works: the
/// workspace's own, or in a card's worktree the branch's copy, else one made
/// for it under `.jarwo/tasks/` (left out of git).
pub(super) fn spec_dir(root: &Path, here: &Path, p: &Pipeline) -> String {
    let rel = format!("docs/spec/{}", spec::slug(&p.name));
    if here == root || here.join(&rel).join(brief_doc(p)).is_file() {
        return rel;
    }
    let copy = format!("{TASKS}/spec/{}", spec::slug(&p.name));
    let to = here.join(&copy);
    if std::fs::create_dir_all(&to).is_err() || ignore_tasks(here).is_err() {
        return rel;
    }
    for entry in std::fs::read_dir(root.join(&rel)).into_iter().flatten().flatten() {
        let path = entry.path();
        if path.extension().is_some_and(|e| e == "md") {
            let _ = std::fs::copy(&path, to.join(entry.file_name()));
        }
    }
    copy
}

pub(super) fn card_prompt(root: &Path, here: &Path, p: &Pipeline, c: &Card, worker: &str, extra: &str) -> String {
    let s = orchestration(root);
    let dir = spec_dir(root, here, p);
    let refs = references(p, &dir);
    if ui_language::agent_language().english() {
        let ui = if p.ui.status == "disetujui" { format!(" Use canvas design \"{}\" for the UI (kanvas_baca, or kanvas_ekspor with format react or html).", design_name(p)) } else { String::new() };
        let extra = if extra.is_empty() { String::new() } else { format!(" {extra}") };
        return format!(
            "Work on issue {} from the Kanban board for blueprint \"{}\" (Jarwo Terminal). First call kanban_lapor (blueprint \"{}\", kode \"{}\", worker \"{worker}\", status dikerjakan). Include the same worker in each report. Title: {}. Description: {}. Acceptance criteria: {}. Completed dependencies: {}. Read {refs}. Use kanban_baca for other issues.{ui}{}{extra} Work only on this issue, follow the existing code patterns. Finish with kanban_lapor status selesai and a short English summary, or status terblokir with the reason in English.",
            c.id, p.name, p.name, c.id, c.title, c.body, c.criteria.join("; "), c.deps.join(", "), work_rules(root, here, &s, p, c, true)
        );
    }
    let crit = if c.criteria.is_empty() { String::new() } else { format!(" Kriteria penerimaan: {}.", c.criteria.join("; ")) };
    let deps = if c.deps.is_empty() { String::new() } else { format!(" Sudah selesai sebelumnya: {}.", c.deps.join(", ")) };
    let ui = if p.ui.status == "disetujui" { format!(" Untuk UI pakai desain \"{}\" di kanvas (kanvas_baca, kanvas_ekspor format react atau html).", design_name(p)) } else { String::new() };
    let extra = if extra.is_empty() { String::new() } else { format!(" {extra}") };
    format!(
        "Kerjakan issue {} dari Kanban blueprint \"{}\" (Jarwo Terminal). Pertama panggil alat jarwo-terminal kanban_lapor (blueprint \"{}\", kode \"{}\", worker \"{worker}\", status dikerjakan); sertakan worker yang sama pada setiap laporan. \
Judul: {}. Deskripsi: {}.{crit}{deps} Rujukan: {refs}; kanban_baca untuk issue lain.{ui}{}{extra} \
Kerjakan hanya issue ini, ikuti pola kode yang ada. Akhiri dengan kanban_lapor status selesai dan catatan singkat apa yang berubah, atau status terblokir dengan alasannya bila tidak bisa diselesaikan.",
        c.id, p.name, p.name, c.id, c.title, if c.body.is_empty() { "-" } else { c.body.as_str() }, work_rules(root, here, &s, p, c, false)
    )
}

pub(super) fn review_prompt(root: &Path, here: &Path, p: &Pipeline, c: &Card, reviewer: &str) -> String {
    let s = orchestration(root);
    let dir = spec_dir(root, here, p);
    // The optional history is budgeted after assembling all mandatory checks.
    let (issue, dev) = (branches::issue_branch(c), branches::dev_branch(p));
    let worktree = branches::active(root, &s);
    let again = !c.findings.trim().is_empty();
    if ui_language::agent_language().english() {
        // A re-review checks the last findings in what changed since, not the whole issue again.
        let check = if again {
            let since = if c.reviewed.is_empty() { String::new() } else { format!(" (git diff {}..HEAD)", c.reviewed) };
            format!(" This is a re-review. The last review sent it back with these findings:\n{}\nCheck only that each of them is fixed, in the changes since that review{since}, and run only the tests for the code that changed. Send it back (revisi) only for a finding that is not fixed, an acceptance criterion that fails, or a failing test; anything new and minor goes in catatan with status selesai.", c.findings.trim())
        } else {
            format!(" Read {}/{} for context, check the change against every criterion, and run the project's tests.", dir, brief_doc(p))
        };
        let branch = if worktree {
            format!(" This folder is the git worktree of branch {issue}; compare it with {dev}, the branch it came from (git diff {dev}...{issue}). Do not switch branches or create another worktree.")
        } else if s.branch_per_issue {
            format!(" The work is on git branch issue/{}; compare it with the branch it came from.", c.id)
        } else {
            String::new()
        };
        return format!(
            "Review issue {} from the Kanban board for blueprint \"{}\" (Jarwo Terminal) before it counts as done. Title: {}. Acceptance criteria: {}.{branch}{check} Do not change the code. Report with kanban_lapor (blueprint \"{}\", kode \"{}\", worker \"{reviewer}\"): status selesai when every criterion holds and the tests pass, or status revisi with each finding on its own line in catatan.{}",
            c.id, p.name, c.title, c.criteria.join("; "), p.name, c.id, qa_rule(&s, true) + &crate::domains::knowledge::prompt_rule(here, crate::domains::knowledge::Role::Review, &c.id, true)
        );
    }
    let check = if again {
        let since = if c.reviewed.is_empty() { String::new() } else { format!(" (git diff {}..HEAD)", c.reviewed) };
        format!(" Ini review ulang. Review sebelumnya mengembalikannya dengan temuan berikut:\n{}\nPeriksa hanya apakah tiap temuan itu sudah diperbaiki, pada perubahan sejak review itu{since}, dan jalankan hanya tes untuk kode yang berubah. Kembalikan (revisi) hanya bila ada temuan yang belum diperbaiki, kriteria penerimaan yang gagal, atau tes yang gagal; hal baru yang kecil tulis di catatan dengan status selesai.", c.findings.trim())
    } else {
        format!(" Baca {}/{} bila perlu, periksa perubahan terhadap setiap kriteria, dan jalankan tes proyek.", dir, brief_doc(p))
    };
    let branch = if worktree {
        format!(" Folder ini adalah git worktree branch {issue}; bandingkan dengan {dev}, branch asalnya (git diff {dev}...{issue}). Jangan pindah branch atau membuat worktree lain.")
    } else if s.branch_per_issue {
        format!(" Pekerjaannya ada di branch git issue/{}; bandingkan dengan branch asalnya.", c.id)
    } else {
        String::new()
    };
    format!(
        "Review issue {} dari Kanban blueprint \"{}\" (Jarwo Terminal) sebelum dianggap selesai. Judul: {}. Kriteria penerimaan: {}.{branch}{check} Jangan mengubah kode. Laporkan dengan alat jarwo-terminal kanban_lapor (blueprint \"{}\", kode \"{}\", worker \"{reviewer}\"): status selesai bila semua kriteria terpenuhi dan tes lulus, atau status revisi dengan tiap temuan satu baris di catatan.{}",
        c.id, p.name, c.title, c.criteria.join("; "), p.name, c.id, qa_rule(&s, false) + &crate::domains::knowledge::prompt_rule(here, crate::domains::knowledge::Role::Review, &c.id, false)
    )
}

/// A session on a card in `here` (the workspace, or the card's or the dev
/// branch's worktree: branches.rs), its prompt in a task file there.
pub(super) fn start(root: &Path, here: &Path, agent: &str, card: &Card, title: &str, prompt: impl FnOnce(&str) -> String) -> Result<sessions::SessionInfo, String> {
    // A model config: its level's agent, with the model and effort on the command line.
    let role = if title.trim().is_empty() { levels::Role::Work } else { levels::Role::Review };
    let run = levels::concrete(&orchestration(root), card, agent, role, quota_used)?;
    let id = launch::new_id();
    let mut instructions = prompt(&id);
    if title.trim() == "Review" && orchestration(root).memory {
        let limits = crate::domains::agent::models::cached_limits(&run.agent, &run.model);
        history::review_context(&mut instructions, card, limits, ui_language::agent_language().english());
    }
    let file = task_file(here, card, title, &id, &instructions)?;
    let info = launch::start_managed(Start {
        agent: run.agent.clone(),
        cwd: here.display().to_string(),
        title: Some(format!("{title}{} · {}", card.id, sessions::short(&card.title, 40))),
        cols: 120,
        rows: 32,
        resume: None,
        prompt: Some(task_prompt(&file)),
        chain: Vec::new(),
        id: Some(id),
    }, &run.args)?;
    // The card shows what works on it: the model, the agent and the level.
    if run.model.is_empty() && run.level.is_empty() {
        return Ok(info);
    }
    Ok(sessions::update(&info.id, |s| {
        s.model = run.model.clone();
        s.level = run.level.clone();
    })
    .unwrap_or(info))
}

/// A card about to start on a model config gets its level when it has none
/// (Jev, else the fallback), noted in the blueprint's log.
fn ensure_level(s: &Orchestration, p: &mut Pipeline, id: &str) {
    let Some(i) = p.cards.iter().position(|c| c.id == id) else { return };
    let mut one = [p.cards[i].clone()];
    if levels::assign(s, p, &mut one, true, levels::ask_jev) > 0 {
        let [card] = one;
        p.log(format!("{id}: level {} ({})", card.level, card.level_why));
        p.cards[i] = card;
    }
}

/// The model part of a start note: " · High → Claude Code · opus-5.5 (high)", or nothing.
fn run_line(s: &Orchestration, card: &Card, agent: &str) -> String {
    levels::concrete(s, card, agent, levels::Role::Work, quota_used).ok().filter(|r| !r.line.is_empty()).map(|r| format!(" · {}", r.line)).unwrap_or_default()
}

/// The card's whole prompt in the workspace: `.jarwo/tasks/ISS-002-kerja-<session>.md`.
/// A card's prompt is long and quotes the blueprint, so it could only be typed
/// into the CLI, and typed text is lost when the CLI first shows a dialog
/// (Codex asking to trust a new folder). The file goes on the command line instead.
pub(super) fn task_file(root: &Path, card: &Card, title: &str, session: &str, text: &str) -> Result<String, String> {
    let role = match title.trim() {
        "Review" => "review",
        "QA" => "qa",
        "Revisi" => "revisi",
        "Lanjut" => "lanjut",
        _ => "kerja",
    };
    let clean = |s: &str| s.chars().filter(|c| c.is_ascii_alphanumeric() || *c == '-').collect::<String>();
    let rel = format!("{TASKS}/{}-{role}-{}.md", clean(&card.id), clean(session));
    let path = root.join(&rel);
    std::fs::create_dir_all(path.parent().unwrap()).map_err(|e| format!("folder tugas: {e}"))?;
    ignore_tasks(root).map_err(|e| format!("folder tugas: {e}"))?;
    std::fs::write(&path, text).map_err(|e| format!("menulis tugas: {e}"))?;
    Ok(rel)
}

/// The task files' folder, inside the folder a session works in.
pub(super) const TASKS: &str = ".jarwo/tasks";

/// The task folder keeps itself out of git, so a worker's `git add -A` in a
/// card's worktree never commits its instructions.
pub(super) fn ignore_tasks(dir: &Path) -> std::io::Result<()> {
    let file = dir.join(TASKS).join(".gitignore");
    if file.is_file() {
        return Ok(());
    }
    std::fs::create_dir_all(dir.join(TASKS))?;
    std::fs::write(file, "*\n")
}

/// A send-back typed into the worker's own session: the findings in a task
/// file in its folder, and one line pointing to it.
fn tell_worker(p: &Pipeline, card: &Card, extra: &str) -> Result<(), String> {
    let here = sessions::get(&card.session).map(|x| PathBuf::from(x.cwd)).ok_or("Sesi pekerja itu sudah tidak ada.")?;
    let text = say(
        format!("{extra}\n\nSetelah diperbaiki, lapor lagi dengan alat jarwo-terminal kanban_lapor (blueprint \"{}\", kode \"{}\", worker \"{}\", status selesai).", p.name, card.id, card.session),
        format!("{extra}\n\nWhen it is fixed, report again with kanban_lapor (blueprint \"{}\", kode \"{}\", worker \"{}\", status selesai).", p.name, card.id, card.session),
    );
    let file = task_file(&here, card, "Revisi", &card.session, &text)?;
    launch::send_prompt(&card.session, &task_prompt(&file), "orchestration")
}

/// The first message: read the task file (plain words and a relative path, safe on any command line).
pub(super) fn task_prompt(file: &str) -> String {
    say(
        format!("Kerjakan tugas di {file} - baca file itu dulu, isinya perintah lengkap dari Jarwo Terminal."),
        format!("Do the task in {file} - read that file first, it holds the full instructions from Jarwo Terminal."),
    )
}

/// An agent session that works on one card, with the card's prompt (and, for
/// a revision or a retry, what to do differently).
/// It works in the card's own worktree when branches are on (branches.rs).
pub(super) fn start_card(root: &Path, p: &Pipeline, card: &Card, agent: &str, extra: &str) -> Result<sessions::SessionInfo, String> {
    let here = branches::card_dir(root, &orchestration(root), p, card)?;
    start(root, &here, agent, card, "", |worker| card_prompt(root, &here, p, card, worker, extra))
}

/// An AI reviewer session on a card its worker reported done, in the card's folder.
fn start_reviewer(root: &Path, p: &Pipeline, card: &mut Card, agent: &str) -> Result<sessions::SessionInfo, String> {
    let here = branches::card_dir(root, &orchestration(root), p, card)?;
    (card.review_revision, card.verification_tree) = branches::snapshot(&here)?;
    card.verification_context = convergence::context(root, p, card)?;
    start(root, &here, agent, card, "Review ", |reviewer| {
        review_prompt(root, &here, p, card, reviewer) + &convergence::instructions(ui_language::agent_language().english())
            + &security::objective(root, card, &here, false)
    })
}

/// Moves a card on after a report or a session that ended: its status, an AI
/// reviewer or a new worker started, blocks in a row counted. Returns what
/// the owner should hear, if anything.
pub(super) fn advance(root: &Path, p: &mut Pipeline, s: &Orchestration, id: &str, next: Next, note: &str) -> Option<String> {
    let mut card = p.cards.iter().find(|c| c.id == id)?.clone();
    let mut tell = None;
    let mut climbed = String::new();
    let mut waiting = false;
    let (mut qa_failed, mut tests_failed) = (false, false);
    let mut via_review = false;
    let mut why_qa = String::new();
    let mut route = None;
    let mut merged = String::new();
    let mut conflict = false;
    let mut kept = false;
    let dev = branches::dev_branch(p);
    // Do not let a scanner summary displace the worker's report for Review.
    if !note.is_empty() && next == Next::AiReview {
        card.notes.push(note.into());
    }
    let (status, session, reviewer, revised, retried) = match next {
        Next::Status(status) => (status, card.session.clone(), String::new(), false, false),
        // Passed: its branch goes into the blueprint's dev branch first (branches.rs).
        Next::Passed => {
            via_review = true;
            if let Err(why) = test_gate::holds(root, p, s, &card) {
                return advance(root, p, s, id, Next::Status("review"), &format!("{note}\n{why}"));
            }
            let approved = match branches::checked_change(root, s, p, &card) {
                Ok(commit) => commit,
                Err(why) => return advance(root, p, s, id, Next::Status("review"), &format!("{note}\n{why}")),
            };
            let (status, why, disposition) = passed(root, s, p, &card);
            match branches::merge(root, s, p, &card, approved.as_deref()) {
                Ok(line) => {
                    why_qa = why;
                    route = Some(disposition);
                    if !line.is_empty() {
                        card.folder = branches::folder(root, &card);
                    }
                    merged = line;
                    (status, card.session.clone(), String::new(), false, false)
                }
                Err(branches::Unmerged::Conflict(files)) => {
                    if card.merge_conflicts >= MAX_REVISIONS || convergence::rework_spent(&card, s) || !reserve_recovery(p, id) {
                        return advance(root, p, s, id, Next::Status("terblokir"), "Konflik integrasi berulang. Periksa cabang issue dan dev.");
                    }
                    conflict = true;
                    let agent = agent_for(s, p, &card, "");
                    match start_card(root, p, &card, &agent, &branches::conflict_note(p, &card, &files)) {
                        Ok(info) => ("dikerjakan", info.id, String::new(), false, false),
                        Err(e) => {
                            tell = Some(format!("{id} bentrok dengan {} dan tidak bisa dijalankan lagi: {e}", branches::dev_branch(p)));
                            ("terblokir", card.session.clone(), String::new(), false, false)
                        }
                    }
                }
                Err(branches::Unmerged::Failed(e)) => {
                    tell = Some(format!("{id} lolos review tapi tidak bisa digabung ke {}: {e}", branches::dev_branch(p)));
                    ("terblokir", card.session.clone(), String::new(), false, false)
                }
            }
        }
        // The review queue is full: the card waits in Review for a free reviewer.
        Next::AiReview if !review_slot(p, s) => {
            waiting = true;
            ("review", card.session.clone(), String::new(), false, false)
        }
        Next::AiReview => match start_reviewer(root, p, &mut card, &s.reviewer) {
            Ok(info) => ("review", card.session.clone(), info.id, false, false),
            Err(e) => {
                tell = Some(format!("AI reviewer tidak bisa dijalankan ({e}); {id} menunggu review kamu."));
                ("review", card.session.clone(), String::new(), false, false)
            }
        },
        Next::Revise | Next::Retry | Next::QaFail | Next::TestFail => {
            let revise = next == Next::Revise;
            qa_failed = next == Next::QaFail;
            tests_failed = next == Next::TestFail;
            let extra = if tests_failed {
                test_gate::feedback(root, &p.name, id)
            } else if qa_failed {
                let rec = card.recordings.last().map(|r| format!(" ({r})")).unwrap_or_default();
                say(format!("QA mencoba hasilnya di VM dan menemukan masalah{rec}. Perbaiki lalu lapor selesai lagi: {note}"), format!("QA tried the result in a VM and found problems{rec}. Fix them, then report selesai again: {note}"))
            } else if revise {
                say(format!("Reviewer mengembalikan pekerjaan ini. Perbaiki temuan berikut lalu lapor selesai lagi: {note}"), format!("The reviewer sent this work back. Fix these findings, then report selesai again: {note}"))
            } else {
                say(format!("Percobaan sebelumnya terblokir: {note}. Cari jalan lain; lapor terblokir lagi hanya bila memang tidak mungkin."), format!("The previous attempt was blocked: {note}. Find another way; report terblokir again only if it really cannot be done."))
            };
            if revise {
                // What the next review checks, and from which commit on.
                card.findings = note.to_string();
                card.reviewed = branches::head(root, s, &card);
            }
            let agent = agent_for(s, p, &card, "");
            let up = levels::higher(s, &card, &agent);
            // A first send-back goes to the worker that did the work while its
            // session runs: it has the context, nothing is read again. A new
            // session, one level higher on a model config, after that, after a
            // block, or once that session has ended.
            let first = card.revisions == 0 && card.qa_fails == 0;
            let alive = sessions::get(&card.session).is_some_and(|x| x.alive && x.state != "ask");
            kept = (revise || qa_failed || tests_failed) && (first || up.is_none()) && alive && tell_worker(p, &card, &extra).is_ok();
            if kept {
                ("dikerjakan", card.session.clone(), String::new(), revise, !revise && !tests_failed)
            } else {
                if let Some(up) = up {
                    climbed = format!("Naik level ke {up} setelah {}.", if tests_failed { "gagal tes" } else if qa_failed { "gagal QA" } else if revise { "dikembalikan reviewer" } else { "terblokir" });
                    card.level = up;
                    card.level_why = "naik level".into();
                }
                match start_card(root, p, &card, &agent, &extra) {
                    Ok(info) => ("dikerjakan", info.id, String::new(), revise, !revise && !tests_failed),
                    Err(e) => {
                        tell = Some(format!("{id} tidak bisa dijalankan lagi: {e}"));
                        ("terblokir", card.session.clone(), String::new(), false, false)
                    }
                }
            }
        }
    };
    let now = crate::helpers::time::now_ms();
    let c = p.cards.iter_mut().find(|c| c.id == id)?;
    c.completion_evidence = None;
    if let Some(value) = route {
        c.diagnostics.get_or_insert_with(Default::default).last_vm_route = Some(value.into());
    }
    c.status = status.into();
    c.session = session;
    c.reviewer = reviewer;
    if !c.reviewer.is_empty() {
        c.review_revision = card.review_revision;
        c.verification_tree = card.verification_tree;
        c.verification_context = card.verification_context;
    }
    if status == "dikerjakan" && !c.session.is_empty() {
        c.work_attempts = c.work_attempts.saturating_add(1);
    }
    if !c.reviewer.is_empty() {
        c.review_attempts = c.review_attempts.saturating_add(1);
    }
    if conflict { c.merge_conflicts += 1; }
    c.revisions += u32::from(revised);
    c.retries += u32::from(retried && !qa_failed);
    c.qa_fails += u32::from(qa_failed);
    c.ai_waiting = waiting;
    c.review_tries = if card.status == "review" { c.review_tries } else { 0 };
    c.level = card.level.clone();
    c.level_why = card.level_why.clone();
    c.findings = card.findings.clone();
    c.reviewed = card.reviewed.clone();
    if kept {
        c.notes.push(format!("Temuan dikirim ke sesi pekerja yang sama ({}).", c.session));
    }
    if !card.folder.is_empty() {
        c.folder = card.folder.clone();
    }
    if conflict {
        c.notes.push(format!("Bentrok dengan {dev} saat digabung; dikembalikan ke pekerja."));
    }
    if !climbed.is_empty() {
        c.notes.push(climbed);
    }
    if status == "qa" {
        c.tester.clear();
        c.vm.clear();
    }
    c.updated = now;
    if !note.is_empty() && !matches!(next, Next::Revise | Next::QaFail) {
        c.notes.push(note.to_string());
    }
    if !why_qa.is_empty() {
        c.notes.push(why_qa);
    }
    let mut line = match (status, revised, retried) {
        _ if tests_failed && status == "dikerjakan" => format!("{id} gagal tes Jarwo → dikembalikan ke pekerja"),
        _ if qa_failed => format!("{id} dikembalikan QA ({}/{})", c.qa_fails, s.qa.max_fails),
        _ if conflict && status == "dikerjakan" => format!("{id} bentrok dengan {dev} → dikembalikan ke pekerja"),
        _ if waiting => format!("{id} selesai dikerjakan → antre AI review"),
        ("qa", ..) => format!("{id} lulus review → antrean QA"),
        ("selesai", ..) if via_review && s.qa.enabled => format!("{id} lulus review → selesai tanpa QA"),
        (_, true, _) => format!("{id} dikembalikan reviewer (revisi {}/{MAX_REVISIONS})", c.revisions),
        (_, _, true) => format!("{id} terblokir, dicoba lagi di sesi baru"),
        ("review", ..) if !c.reviewer.is_empty() => format!("{id} selesai dikerjakan → AI review"),
        _ => format!("{id} → {status}"),
    };
    if kept {
        line.push_str(" · sesi pekerja yang sama");
    }
    match status {
        "review" if c.reviewer.is_empty() && !waiting => {
            c.notes.extend(tell.clone());
            tell.get_or_insert_with(|| format!("{id} masuk Review dan menunggu kamu."));
        }
        "selesai" => p.orch.blocked_run = 0,
        "terblokir" => {
            p.orch.blocked_run += 1;
            tell.get_or_insert_with(|| format!("{id} terblokir dan menunggu kamu."));
        }
        _ => {}
    }
    p.log(line);
    if !merged.is_empty() {
        p.log(format!("{id}: {merged}"));
    }
    // A done card's folder is removed by the ticker once its sessions are gone (branches.rs).
    if status == "qa" || waiting || (status == "selesai" && !card.folder.is_empty()) {
        watch(root, &p.name);
    }
    tell
}

/// A worker that shows no output this long is taken as hung: stopped, and its card goes on.
pub(super) const STALL_MS: u64 = 10 * 60 * 1000;
/// A card every agent of its level failed on waits this long in the backlog
/// before the orchestrator takes it again (it would fail the same way at once).
pub(super) const HOLD_MS: u64 = 15 * 60 * 1000;

/// A worker failed on a card (ended without a report, or hung): the level's
/// next agent takes it over in the same folder; with none left the card goes
/// back to the backlog, held for a while. What the owner should hear, if anything.
pub(super) fn worker_failed(root: &Path, p: &mut Pipeline, s: &Orchestration, id: &str, why: &str) -> Option<String> {
    if !reserve_recovery(p, id) {
        return advance(root, p, s, id, Next::Status("terblokir"), &format!("Batas pemulihan agen tercapai. {why}"));
    }
    let mut card = p.cards.iter().find(|c| c.id == id)?.clone();
    let failed = sessions::get(&card.session).map(|x| levels::key(&x.agent, &x.model)).unwrap_or_default();
    if !failed.is_empty() && !card.tried.contains(&failed) {
        card.tried.push(failed.clone());
    }
    let who = if failed.is_empty() { "Agen".to_string() } else { failed };
    let agent = agent_for(s, p, &card, "");
    if levels::untried(s, &card, &agent) {
        let line = run_line(s, &card, &agent);
        let extra = say(
            format!("Agen sebelumnya ({who}) gagal di issue ini: {why}. Lanjutkan dari kondisi folder ini; periksa git status dan git log dulu."),
            format!("The previous agent ({who}) failed on this issue: {why}. Carry on from the state of this folder; check git status and git log first."),
        );
        match start_card(root, p, &card, &agent, &extra) {
            Ok(info) => {
                let c = p.cards.iter_mut().find(|c| c.id == id)?;
                c.tried = card.tried;
                c.work_attempts = c.work_attempts.saturating_add(1);
                c.session = info.id.clone();
                c.updated = crate::helpers::time::now_ms();
                c.notes.push(format!("{who} gagal ({why}); diteruskan ke agen berikutnya di sesi {}{line}.", info.id));
                p.log(format!("{id}: {who} gagal ({why}) → agen berikutnya"));
                return None;
            }
            Err(e) => p.log(format!("{id}: agen berikutnya tidak bisa dijalankan: {e}")),
        }
    }
    if let Some(c) = p.cards.iter_mut().find(|c| c.id == id) {
        c.tried = card.tried;
    }
    if why != LIMIT_WHY && card.last_failure == why {
        return advance(root, p, s, id, Next::Status("terblokir"), &format!("Tidak ada agen lain setelah kegagalan berulang: {why}"));
    }
    p.cards.iter_mut().find(|c| c.id == id)?.last_failure = why.into();
    // A usage limit passes by itself, later than a plain failure would be worth trying again.
    let hold = if why == LIMIT_WHY { limit_hold(&card.session) } else { HOLD_MS };
    to_backlog(p, id, hold, &format!("{who} gagal ({why}) dan tidak ada agen lain di level ini"));
    Some(format!("{id} kembali ke Backlog: {who} gagal ({why}). Dicoba lagi otomatis dalam {} menit.", hold.div_ceil(60_000)))
}

/// A worker cut off when Jarwo closed: the same agent carries on in a new session.
pub(super) fn worker_resumed(root: &Path, p: &mut Pipeline, s: &Orchestration, id: &str) -> Option<String> {
    if !reserve_recovery(p, id) {
        return advance(root, p, s, id, Next::Status("terblokir"), "Batas pemulihan setelah mulai ulang tercapai.");
    }
    let card = p.cards.iter().find(|c| c.id == id)?.clone();
    let agent = agent_for(s, p, &card, "");
    let mut same = false;
    let mut restart = || -> Result<sessions::SessionInfo, String> {
        let prior = sessions::get(&card.session).ok_or("Sesi sebelumnya hilang")?;
        let here = recovery::directory(root, s, &card, Path::new(&prior.cwd), &prior.branch)?;
        recovery::checkpoint(root, p, id)?;
        let extra = recovery::brief(&card, ui_language::agent_language().english());
        // Its own conversation still knows the code and what was tried; a new one reads all of it again.
        if recovery::untouched(&prior, STARTED.get().copied()) {
            match recovery::same_conversation(root, &here, s, p, &card, &agent, &prior, &extra) {
                Ok(info) => {
                    same = true;
                    return Ok(info);
                }
                Err(e) => p.log(format!("{id}: percakapan lama tidak bisa dilanjutkan ({e}); sesi baru")),
            }
        }
        start(root, &here, &agent, &card, "", |worker| card_prompt(root, &here, p, &card, worker, &extra))
    };
    match restart() {
        Ok(info) => {
            let line = run_line(s, &card, &agent);
            let c = p.cards.iter_mut().find(|c| c.id == id)?;
            c.session = info.id.clone();
            c.work_attempts = c.work_attempts.saturating_add(1);
            c.updated = crate::helpers::time::now_ms();
            c.notes.push(if same {
                format!("Jarwo ditutup saat dikerjakan; dilanjutkan di percakapan yang sama ({}).", info.id)
            } else {
                format!("Jarwo ditutup saat dikerjakan; dilanjutkan di sesi {}{line}.", info.id)
            });
            p.log(format!("{id} dilanjutkan setelah Jarwo dibuka lagi"));
            None
        }
        Err(e) => advance(root, p, s, id, Next::Status("terblokir"), &format!("Tidak bisa dilanjutkan setelah Jarwo dibuka lagi: {e}")),
    }
}

/// A backlog card waits out its hold: the orchestrator keeps going for it.
pub(super) fn held(p: &Pipeline) -> bool {
    let now = crate::helpers::time::now_ms();
    p.cards.iter().any(|c| c.status == "backlog" && c.hold_until > now)
}

/// A card back in the backlog, unlocked; `hold` ms before the orchestrator takes it again.
pub(super) fn to_backlog(p: &mut Pipeline, id: &str, hold: u64, why: &str) {
    let now = crate::helpers::time::now_ms();
    let Some(c) = p.cards.iter_mut().find(|c| c.id == id) else { return };
    c.status = "backlog".into();
    c.session.clear();
    c.reviewer.clear();
    c.ai_waiting = false;
    c.hold_until = if hold == 0 { 0 } else { now + hold };
    c.updated = now;
    c.notes.push(if hold == 0 { format!("{why} → kembali ke Backlog.") } else { format!("{why} → kembali ke Backlog, dicoba lagi setelah {} menit.", hold.div_ceil(60_000)) });
    p.log(format!("{id} → backlog ({why})"));
}

/// Cards the owner put in progress before they could start: an agent for each
/// one whose dependencies are now done, while a session is free. True when one started.
fn start_waiting(root: &Path, p: &mut Pipeline, s: &Orchestration, tell: &mut Vec<String>) -> bool {
    let mut started = false;
    for id in waiting_ready(p) {
        if busy(p) >= s.max_sessions.max(1) || branches::shared_busy(root, s, p) {
            break;
        }
        ensure_level(s, p, &id);
        let card = p.cards.iter().find(|c| c.id == id).cloned().unwrap();
        let agent = agent_for(s, p, &card, "");
        if agent.is_empty() {
            tell.extend(advance(root, p, s, &id, Next::Status("terblokir"), NO_AGENT));
            started = true;
            continue;
        }
        let line = run_line(s, &card, &agent);
        match start_card(root, p, &card, &agent, "") {
            Ok(info) => {
                let c = p.cards.iter_mut().find(|c| c.id == id).unwrap();
                c.session = info.id.clone();
                c.work_attempts = c.work_attempts.saturating_add(1);
                c.updated = crate::helpers::time::now_ms();
                c.notes.push(format!("Dependensi selesai; dijalankan di sesi {}{line}.", info.id));
                p.log(format!("{id} dijalankan setelah menunggu ({agent})"));
                started = true;
            }
            Err(e) => {
                let line = format!("{id} tidak bisa dijalankan: {e}");
                advance(root, p, s, &id, Next::Status("terblokir"), &line);
                tell.push(line);
                return true;
            }
        }
    }
    started
}

/// The ticker should serve this blueprint even with the orchestrator stopped:
/// a session works on a card (it may end without a report), a card waits
/// after review, or a session is done with its card and has to be closed.
pub fn watched(p: &Pipeline) -> bool {
    qa_active(p) || p.cards.iter().any(|c| !spent(c, sessions::get).is_empty()) || p.cards.iter().any(|c| c.status == "dikerjakan" || (c.status == "review" && !c.reviewer.is_empty()) || (c.status == "selesai" && !c.folder.is_empty()))
}

/// One step of a running orchestrator: notices sessions that ended without
/// reporting, then starts the next ready cards up to `parallel`.
pub(super) fn tick(root: &Path, name: &str) -> Result<(), String> {
    let s = orchestration(root);
    let _guard = LOCK.lock().unwrap();
    let mut p = load(root, name)?;
    close_spent(&p);
    let finish = |p: &mut Pipeline, tell: Vec<String>| -> Result<(), String> {
        save(root, p)?;
        changed(root, name, p.revision);
        for t in tell {
            attention(root, name, &t);
        }
        Ok(())
    };
    if !p.orch.running {
        // Stopped: sessions that ended are still noticed (a card moved by hand
        // stays locked until then), and the queues after review go on.
        let mut tell = Vec::new();
        let mut dirty = recover_ended(root, &mut p, &s, &mut tell);
        dirty |= start_waiting(root, &mut p, &s, &mut tell);
        dirty |= qa_tick(root, &mut p, &s, &mut tell);
        dirty |= branches::tidy(&mut p);
        if !watched(&p) {
            RUNNING.lock().unwrap().retain(|(r, n)| !(r == root && n == name.trim()));
        }
        return if dirty { finish(&mut p, tell) } else { Ok(()) };
    }
    if let Err(error) = gate(root, &p, "issues") {
        p.orch.running = false;
        p.log(format!("Orchestrator dijeda: {error}"));
        return finish(&mut p, Vec::new());
    }
    let mut tell = Vec::new();
    let mut dirty = recover_ended(root, &mut p, &s, &mut tell);
    if s.stop_after_blocked > 0 && p.orch.blocked_run >= s.stop_after_blocked {
        p.orch.running = false;
        let line = format!("Berhenti: {} kartu terblokir berturut-turut. Periksa blueprint atau repo, lalu mulai lagi.", p.orch.blocked_run);
        p.log(line.clone());
        tell.push(line);
        return finish(&mut p, tell);
    }
    dirty |= start_waiting(root, &mut p, &s, &mut tell);
    dirty |= qa_tick(root, &mut p, &s, &mut tell);
    dirty |= branches::tidy(&mut p);
    // Waiting cards hold their place, but when they occupy every slot with
    // unmet dependencies allow one ready prerequisite to break the deadlock.
    let active = p.cards.iter().filter(|c| c.status == "dikerjakan").count() as u32;
    // The Dikerjakan queue's limit (changed on the Orkestrasi page, it counts at once), under the workspace's sessions at once.
    let room = s.max_sessions.max(1).saturating_sub(busy(&p));
    let mut free = s.parallel.max(1).saturating_sub(active).min(room);
    let mut runnable = ready(&p.cards);
    if free == 0 && room > 0 && active > 0 && !runnable.is_empty()
        && !p.cards.iter().any(|c| c.status == "dikerjakan" && !c.session.is_empty()) {
        runnable.retain(|id| prerequisite(&p, id));
        free = 1;
    }
    for id in runnable {
        if free == 0 || branches::shared_busy(root, &s, &p) {
            break;
        }
        ensure_level(&s, &mut p, &id);
        let card = p.cards.iter().find(|c| c.id == id).cloned().unwrap();
        let agent = agent_for(&s, &p, &card, "");
        // On a model config, the agent its level would start (every one of them spent: the first).
        let real = levels::concrete(&s, &card, &agent, levels::Role::Work, quota_used).map(|r| r.agent).unwrap_or_else(|_| agent.clone());
        // Spent: the orchestrator keeps running and starts it once the quota is back (said once).
        if let Some(used) = quota_used(&real).filter(|u| s.quota_pause > 0 && *u >= f64::from(s.quota_pause)) {
            let line = quota_line(&real, used, s.quota_pause);
            if !p.orch.quota_wait.starts_with(&format!("Menunggu kuota {real} ")) {
                p.log(line.clone());
                tell.push(line.clone());
                dirty = true;
            }
            p.orch.quota_wait = line;
            break;
        }
        if !p.orch.quota_wait.is_empty() {
            p.orch.quota_wait.clear();
            p.log("Kuota pulih; orchestrator lanjut.");
        }
        let run = run_line(&s, &card, &agent);
        match start_card(root, &p, &card, &agent, "") {
            Ok(info) => {
                let c = p.cards.iter_mut().find(|c| c.id == id).unwrap();
                c.status = "dikerjakan".into();
                c.work_attempts = c.work_attempts.saturating_add(1);
                c.session = info.id.clone();
                c.updated = crate::helpers::time::now_ms();
                c.notes.push(format!("Dijalankan orchestrator di sesi {}{run}.", info.id));
                p.log(format!("{id} dijalankan ({}, {agent})", card.priority));
                free -= 1;
            }
            Err(e) => {
                p.orch.running = false;
                let line = format!("Berhenti: agen tidak bisa dijalankan — {e}");
                p.log(line.clone());
                tell.push(line);
                return finish(&mut p, tell);
            }
        }
        dirty = true;
    }
    let left = |s: &str| p.cards.iter().filter(|c| c.status == s).count();
    if p.cards.iter().all(|c| c.status == "selesai") {
        p.orch.running = false;
        p.log("Semua issue selesai. Orchestrator berhenti.");
        match branches::done_line(root, &s, &p) {
            Some(line) => {
                p.log(line.clone());
                tell.push(format!("Semua issue selesai. {line}"));
            }
            None => tell.push("Semua issue selesai.".into()),
        }
        dirty = true;
    } else if left("dikerjakan") == 0 && left("review") == 0 && left("qa") == 0 && ready(&p.cards).is_empty() && !held(&p) {
        p.orch.running = false;
        let stuck: Vec<String> = p.cards.iter().filter(|c| c.status == "terblokir").map(|c| c.id.clone()).collect();
        let line = format!("Berhenti: tidak ada issue yang bisa dijalankan (terblokir: {}). Pindahkan ke backlog untuk mencoba lagi.", if stuck.is_empty() { "-".into() } else { stuck.join(", ") });
        p.log(line.clone());
        tell.push(line);
        dirty = true;
    }
    if dirty {
        finish(&mut p, tell)?;
    }
    Ok(())
}
