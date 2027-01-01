//! More work after a blueprint's issues, in plain words. The owner writes a
//! bug or a feature ("Ada bug atau mau fitur?") and an agent turns it into
//! issues added to the Kanban with issue_tulis (issues.rs), on any blueprint:
//! a new project that is done, or a project that already exists. For the
//! latter the owner also picks which stages run before the issues: the flow
//! (USER_FLOW.md and its review) and the design; the ones off are skipped.

use super::*;

/// The longest request the owner may write.
pub const MAX_REQUEST: usize = 4000;

/// The owner asks for more issues: an Issue Generator session reads the
/// request in a task file and adds its issues to the cards already there.
pub fn issues_request(root: &Path, name: &str, agent: &str, text: &str) -> Result<Value, String> {
    let text = text.trim();
    if agent.is_empty() {
        return Err("Pilih agen Issue Generator.".into());
    }
    if text.chars().count() < 8 {
        return Err("Ceritakan bug atau fiturnya dulu.".into());
    }
    if text.chars().count() > MAX_REQUEST {
        return Err(format!("Permintaan paling panjang {MAX_REQUEST} karakter."));
    }
    let session = launch::new_id();
    let p = edit(root, name, |p| {
        gate(root, p, "issues")?;
        if issue_running(p) {
            return Err("Issue Generator masih berjalan. Tunggu issue-nya masuk atau tutup sesinya.".into());
        }
        p.issue_session.clone_from(&session);
        p.issue_started_at = crate::helpers::time::now_ms();
        p.issue_asked = true;
        p.settings.generator = agent.to_string();
        p.event("", "issues_asked", &[], "Pemilik meminta issue baru");
        Ok(p.clone())
    })?;
    let dir = format!("docs/spec/{}", spec::slug(&p.name));
    // The request is the owner's own words: it goes in a file, never on the command line.
    let prompt = request_prompt(&p, &dir, text, &session) + &package::split_rule(orchestration(root).package_max, ui_language::agent_language().english()) + &crate::domains::knowledge::prompt_rule(root, crate::domains::knowledge::Role::Plan, "", ui_language::agent_language().english());
    let started = request_file(root, &session, &prompt).and_then(|file| {
        launch::start(Start {
            agent: agent.into(), cwd: root.display().to_string(), title: Some(format!("Issue Generator · {name}")),
            cols: 120, rows: 32, resume: None, prompt: Some(task_prompt(&file)), chain: Vec::new(), id: Some(session.clone()),
        })
    });
    if let Err(error) = started {
        edit(root, name, |p| {
            if p.issue_session == session {
                p.issue_session.clear();
                p.issue_asked = false;
            }
            Ok(())
        })?;
        return Err(error);
    }
    open(root, name)
}

/// `.jarwo/tasks/issues-<session>.md`, relative to the workspace.
pub(super) fn request_file(root: &Path, session: &str, text: &str) -> Result<String, String> {
    let clean: String = session.chars().filter(|c| c.is_ascii_alphanumeric() || *c == '-').collect();
    let rel = format!("{TASKS}/issues-{clean}.md");
    let path = root.join(&rel);
    std::fs::create_dir_all(path.parent().unwrap()).map_err(|e| format!("folder tugas: {e}"))?;
    ignore_tasks(root).map_err(|e| format!("folder tugas: {e}"))?;
    std::fs::write(&path, text).map_err(|e| format!("menulis tugas: {e}"))?;
    Ok(rel)
}

/// What the generator of `session` was asked, when it was in a file.
pub(super) fn asked(root: &Path, session: &str) -> Option<String> {
    let clean: String = session.chars().filter(|c| c.is_ascii_alphanumeric() || *c == '-').collect();
    std::fs::read_to_string(root.join(format!("{TASKS}/issues-{clean}.md"))).ok()
}

pub(super) fn request_prompt(p: &Pipeline, dir: &str, text: &str, session: &str) -> String {
    let refs = references(p, dir);
    let next = next_id(&p.cards);
    let english = ui_language::agent_language().english();
    let cards = if p.cards.is_empty() {
        (if english { "none yet" } else { "belum ada" }).to_string()
    } else {
        p.cards.iter().map(|c| format!("{} [{}] {}{}", c.id, c.status, c.title, if c.module.is_empty() { String::new() } else { format!(" ({})", c.module) })).collect::<Vec<_>>().join("; ")
    };
    let ui = if p.ui.status != "disetujui" { String::new() } else if english { format!(", the canvas design \"{}\" (kanvas_baca)", design_name(p)) } else { format!(", desain \"{}\" di kanvas (kanvas_baca)", design_name(p)) };
    if english {
        return format!(
            "The owner of blueprint \"{}\" asks for new work:\n\n{text}\n\nTurn this request into technical issues. Read {refs}{ui} and the code it touches. Issues already on the Kanban: {cards}. Do not repeat them; a new issue may depend on an old one. Each issue is one agent session of work, with an ID starting at {next}, title, technical description with files or modules, testable acceptance criteria, priority P0 through P3, prerequisite issue IDs without cycles, labels (such as bug, feature, backend, frontend, desktop) and an estimate. A small bug is one issue. Submit them all in one jarwo-terminal issue_tulis call (blueprint \"{}\", generator \"{session}\"), then stop. Do not start implementing the issues.",
            p.name, p.name
        );
    }
    format!(
        "Pemilik blueprint \"{}\" meminta pekerjaan baru:\n\n{text}\n\nUbah permintaan ini menjadi technical issues. Baca {refs}{ui} dan kode yang terkait. Issue yang sudah ada di Kanban: {cards}. Jangan ulangi issue yang sudah ada; issue baru boleh bergantung pada issue lama. Tiap issue satu unit kerja yang bisa diselesaikan satu agen dalam satu sesi, dengan kode mulai {next}, judul, deskripsi teknis (file/modul yang disentuh), kriteria penerimaan yang bisa diuji, prioritas P0 sampai P3, tergantung (kode issue yang harus selesai dulu; tanpa siklus), label (mis. bug, fitur, backend, frontend, desktop) dan perkiraan. Bug kecil cukup satu issue. Kirim semuanya sekaligus dengan alat jarwo-terminal issue_tulis (blueprint \"{}\", generator \"{session}\"), lalu berhenti. Jangan mulai mengerjakan issue.",
        p.name, p.name
    )
}

/// The code after the highest ISS-nnn already there.
pub(super) fn next_id(cards: &[Card]) -> String {
    format!("ISS-{:03}", last_number(cards) + 1)
}

fn last_number(cards: &[Card]) -> u32 {
    cards.iter().filter_map(|c| c.id.strip_prefix("ISS-")?.parse::<u32>().ok()).max().unwrap_or(0)
}

/// New issues after the ones already there: each gets the next free code,
/// their dependencies on each other follow; one on an old card stays.
pub(super) fn renumber(old: &[Card], new: Vec<Card>) -> Vec<Card> {
    let mut n = last_number(old);
    let map: HashMap<String, String> = new.iter().map(|c| {
        n += 1;
        (c.id.clone(), format!("ISS-{n:03}"))
    }).collect();
    new.into_iter().map(|mut c| {
        c.id = map[&c.id].clone();
        c.deps = c.deps.iter().map(|d| map.get(d).cloned().unwrap_or_else(|| d.clone())).collect();
        c
    }).collect()
}

/// A project that already exists: which stages run before the issues. The
/// PRD review never does (PROJECT.md stands for it); flow and design run when
/// on, else they count as skipped. A flow turned on with no USER_FLOW.md yet
/// gets an agent (`agent`) to write it from the code.
pub fn stages_set(root: &Path, name: &str, flows: bool, design: bool, agent: &str) -> Result<Value, String> {
    let p = edit(root, name, |p| {
        if !p.existing {
            return Err("Tahap hanya bisa diubah di blueprint proyek yang sudah ada.".into());
        }
        p.prd.status = "dilewati".into();
        for (stage, on) in [("alur", flows), ("ui", design)] {
            let r = p.review_mut(stage)?;
            if r.status == "berjalan" {
                return Err(format!("Review {} sedang berjalan.", label(stage)));
            }
            if !on {
                r.status = "dilewati".into();
            } else if r.status == "dilewati" {
                r.status.clear();
            }
        }
        p.event("", "stages", &[if flows { "on" } else { "off" }, if design { "on" } else { "off" }], format!("Tahap sebelum issue: alur {}, desain {}", if flows { "nyala" } else { "mati" }, if design { "nyala" } else { "mati" }));
        Ok(p.clone())
    })?;
    let dir = format!("docs/spec/{}", spec::slug(&p.name));
    if flows && !agent.is_empty() && !root.join(&dir).join("USER_FLOW.md").is_file() {
        let prompt = say(
            format!("Tulis {dir}/USER_FLOW.md untuk blueprint \"{}\" (proyek yang sudah ada) dari kode di repo ini dan {dir}/PROJECT.md: alur utama yang sudah ada, tiap alur di bawah judul \"## Alur n · Nama\" berisi tabel langkah dan satu blok mermaid flowchart TD. Jangan mengubah kode, lalu berhenti.", p.name),
            format!("Write {dir}/USER_FLOW.md for blueprint \"{}\" (a project that already exists) from the code in this repo and {dir}/PROJECT.md: its main existing flows, each under a heading \"## Alur n · Name\" with a table of steps and one mermaid flowchart TD block. Do not change the code, then stop.", p.name),
        );
        launch::start(Start {
            agent: agent.into(), cwd: root.display().to_string(), title: Some(format!("Alur · {name}")),
            cols: 120, rows: 32, resume: None, prompt: Some(prompt), chain: Vec::new(), id: None,
        })?;
    }
    open(root, name)
}
