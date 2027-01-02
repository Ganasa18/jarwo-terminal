//! What a worker and a reviewer are told: the text of their task, and the
//! task file in the folder they work in that carries it.

use super::*;

/// Where the worker works and what it checks first (orchestration: branch, tests).
pub(super) fn work_rules(root: &Path, here: &Path, s: &Orchestration, p: &Pipeline, c: &Card, english: bool) -> String {
    let mut out = String::new();
    if branches::active(root, s) {
        out += &branches::work_rule(root, s, p, c, english);
        out += &chain::work_rule(c, english);
        if !c.decision && !c.last_check {
            out += if english { " If the answer to your report gives you a next issue, go on with it in this session." } else { " Bila balasan laporanmu memberi issue berikutnya, lanjutkan issue itu di sesi ini." };
        }
    } else if s.branch_per_issue {
        out += &if english { format!(" Work on git branch issue/{} (create it from the current branch if it does not exist); do not commit to any other branch.", c.id) } else { format!(" Kerjakan di branch git issue/{} (buat dari branch saat ini bila belum ada); jangan commit ke branch lain.", c.id) };
    }
    if s.tests_required {
        out += package::test_rule(p, s, c, test_gate::on(root), english);
    }
    out += package::decision_rule(s, c, english);
    out += &versions::work_rule(s, english);
    out += &(test_gate::rule(root, package::in_package(p, s, &c.id), english) + convergence::stay(english));
    out += if english {
        " On a block, prefix the cause REQUIREMENT (ask one question), ENVIRONMENT, TRANSIENT or IMPLEMENTATION | failure | different fix | recheck. Do not weaken tests, delegate or repeat a failed approach. Leave docs/spec and the CI files as they are, unless the issue asks for it: this work is judged by them."
    } else {
        " Bila terblokir, awali sebab dengan REQUIREMENT (satu pertanyaan), ENVIRONMENT, TRANSIENT atau IMPLEMENTATION | kegagalan | perbaikan berbeda | uji ulang. Jangan lemahkan tes, delegasikan atau ulangi cara yang gagal. Biarkan docs/spec dan file CI apa adanya, kecuali issue ini memintanya: pekerjaan ini dinilai dengannya."
    };
    out += &crate::domains::knowledge::prompt_rule(here, crate::domains::knowledge::Role::Work, &c.id, english);
    out + &qa_rule(s, english)
}

/// Asks the agent that passes a card whether it still needs a QA VM (qa_flow.rs judges with it).
pub(super) fn qa_rule(s: &Orchestration, english: bool) -> String {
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
        let extra = if extra.is_empty() { String::new() } else { format!(" {extra}") } + approval::rule(c, true);
        return format!(
            "Work on issue {} from the Kanban board for blueprint \"{}\" (Jarwo Terminal). First call kanban_lapor (blueprint \"{}\", kode \"{}\", worker \"{worker}\", status dikerjakan). Include the same worker in each report. Title: {}. Description: {}. Acceptance criteria: {}. Completed dependencies: {}. Read {refs}. Use kanban_baca for other issues.{ui}{}{extra} Work only on this issue, follow the existing code patterns. Finish with kanban_lapor status selesai and a short English summary, or status terblokir with the reason in English.",
            c.id, p.name, p.name, c.id, c.title, c.body, c.wanted().join("; "), c.deps.join(", "), work_rules(root, here, &s, p, c, true)
        );
    }
    let crit = if c.wanted().is_empty() { String::new() } else { format!(" Kriteria penerimaan: {}.", c.wanted().join("; ")) };
    let deps = if c.deps.is_empty() { String::new() } else { format!(" Sudah selesai sebelumnya: {}.", c.deps.join(", ")) };
    let ui = if p.ui.status == "disetujui" { format!(" Untuk UI pakai desain \"{}\" di kanvas (kanvas_baca, kanvas_ekspor format react atau html).", design_name(p)) } else { String::new() };
    let extra = if extra.is_empty() { String::new() } else { format!(" {extra}") } + approval::rule(c, false);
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
    let english = ui_language::agent_language().english();
    let tests = test_gate::proof(root, p, &s, c, english);
    let more = chain::review_rule(p, c, english) + &test_edits::review_rule(&test_edits::of(root, &s, p, c), versions::alone(&s), english);
    let secure = security_review::review_rule(&security_review::files(root, &s, p, c), again, english);
    let choose = versions::review_rule(p, c, english);
    if ui_language::agent_language().english() {
        // A re-review checks the last findings in what changed since, not the whole issue again.
        let check = if again {
            let since = if c.reviewed.is_empty() { String::new() } else { format!(" (git diff {}..HEAD)", c.reviewed) };
            format!(" This is a re-review. The last review sent it back with these findings:\n{}\nCheck only that each of them is fixed, in the changes since that review{since}, and run only the tests for the code that changed. Send it back (revisi) only for a finding that is not fixed, an acceptance criterion that fails, or a failing test; anything new and minor goes in catatan with status selesai.", c.findings.trim())
        } else {
            format!(" Read {}/{} for context, check the change against every criterion.{tests}", dir, brief_doc(p))
        };
        let branch = if worktree {
            format!(" This folder is the git worktree of branch {issue}; compare it with {dev}, the branch it came from (git diff {dev}...{issue}). Do not switch branches or create another worktree.")
        } else if s.branch_per_issue {
            format!(" The work is on git branch issue/{}; compare it with the branch it came from.", c.id)
        } else {
            String::new()
        };
        return format!(
            "Review issue {} from the Kanban board for blueprint \"{}\" (Jarwo Terminal) before it counts as done. Title: {}. Acceptance criteria: {}.{more}{branch}{check} Do not change the code. Report with kanban_lapor (blueprint \"{}\", kode \"{}\", worker \"{reviewer}\"): status selesai when every criterion holds and the tests pass, or status revisi with each finding on its own line in catatan.{}",
            c.id, p.name, c.title, c.wanted().join("; "), p.name, c.id, secure + &choose + &qa_rule(&s, true) + &crate::domains::knowledge::prompt_rule(here, crate::domains::knowledge::Role::Review, &c.id, true)
        );
    }
    let check = if again {
        let since = if c.reviewed.is_empty() { String::new() } else { format!(" (git diff {}..HEAD)", c.reviewed) };
        format!(" Ini review ulang. Review sebelumnya mengembalikannya dengan temuan berikut:\n{}\nPeriksa hanya apakah tiap temuan itu sudah diperbaiki, pada perubahan sejak review itu{since}, dan jalankan hanya tes untuk kode yang berubah. Kembalikan (revisi) hanya bila ada temuan yang belum diperbaiki, kriteria penerimaan yang gagal, atau tes yang gagal; hal baru yang kecil tulis di catatan dengan status selesai.", c.findings.trim())
    } else {
        format!(" Baca {}/{} bila perlu, periksa perubahan terhadap setiap kriteria.{tests}", dir, brief_doc(p))
    };
    let branch = if worktree {
        format!(" Folder ini adalah git worktree branch {issue}; bandingkan dengan {dev}, branch asalnya (git diff {dev}...{issue}). Jangan pindah branch atau membuat worktree lain.")
    } else if s.branch_per_issue {
        format!(" Pekerjaannya ada di branch git issue/{}; bandingkan dengan branch asalnya.", c.id)
    } else {
        String::new()
    };
    format!(
        "Review issue {} dari Kanban blueprint \"{}\" (Jarwo Terminal) sebelum dianggap selesai. Judul: {}. Kriteria penerimaan: {}.{more}{branch}{check} Jangan mengubah kode. Laporkan dengan alat jarwo-terminal kanban_lapor (blueprint \"{}\", kode \"{}\", worker \"{reviewer}\"): status selesai bila semua kriteria terpenuhi dan tes lulus, atau status revisi dengan tiap temuan satu baris di catatan.{}",
        c.id, p.name, c.title, c.wanted().join("; "), p.name, c.id, secure + &choose + &qa_rule(&s, false) + &crate::domains::knowledge::prompt_rule(here, crate::domains::knowledge::Role::Review, &c.id, false)
    )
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

/// The first message: read the task file (plain words and a relative path, safe on any command line).
pub(super) fn task_prompt(file: &str) -> String {
    say(
        format!("Kerjakan tugas di {file} - baca file itu dulu, isinya perintah lengkap dari Jarwo Terminal."),
        format!("Do the task in {file} - read that file first, it holds the full instructions from Jarwo Terminal."),
    )
}
