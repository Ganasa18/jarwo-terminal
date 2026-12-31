//! Task decomposition: an agent turns the approved material into issues
//! (`issue_tulis`); their dependencies are checked before they become cards.

use super::*;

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
        p.issue_started_at = crate::helpers::time::now_ms();
        // Remembered: with no executor chosen, the generator's agent runs the cards (agent_for).
        p.settings.generator = agent.to_string();
        Ok(p.clone())
    })?;
    let prompt = generator_prompt(root, &p, &session);
    if let Err(error) = launch::start(Start {
        agent: agent.into(), cwd: root.display().to_string(), title: Some(format!("Issue Generator · {name}")),
        cols: 120, rows: 32, resume: None, prompt: Some(prompt), chain: Vec::new(), id: Some(session.clone()),
    }) {
        edit(root, name, |p| { if p.issue_session == session { p.issue_session.clear(); } Ok(()) })?;
        return Err(error);
    }
    open(root, name)
}

/// What the generator of a blueprint's first issues is asked.
pub(super) fn generator_prompt(root: &Path, p: &Pipeline, session: &str) -> String {
    let dir = format!("docs/spec/{}", spec::slug(&p.name));
    let ui = if p.ui.status == "dilewati" { String::new() } else { format!(", desain \"{}\" di kanvas (kanvas_baca)", design_name(p)) };
    let diagrams = if flow_diagrams(root, &p.name).is_empty() { String::new() } else { ", diagram \"spec …\" di .jarwo/diagrams/ (versi alur yang berlaku)".to_string() };
    let prompt = if ui_language::agent_language().english() {
        let ui = if p.ui.status == "dilewati" { String::new() } else { format!(", and the canvas design \"{}\" (kanvas_baca)", design_name(p)) };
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
    let prompt = prompt + &package::split_rule(orchestration(root).package_max, ui_language::agent_language().english());
    // Contracts and decisions of the product's other repos, when it is in one.
    prompt + &crate::domains::knowledge::prompt_rule(root, crate::domains::knowledge::Role::Plan, "", ui_language::agent_language().english())
}

pub(super) fn issue_running(p: &Pipeline) -> bool {
    (p.cards.is_empty() || p.issue_asked) && !p.issue_session.is_empty() && sessions::get(&p.issue_session)
        .map_or_else(|| crate::helpers::time::now_ms().saturating_sub(p.issue_started_at) < 15_000, |s| s.alive)
}

pub(super) fn submit_issues(root: &Path, name: &str, session: &str, list: &[Value]) -> Result<String, String> {
    let mut cards = parse_issues(list)?;
    let count = cards.len();
    // Cards that will run on a model config get their level now (Jev, in a few requests);
    // one Jev did not answer for is graded when it starts.
    let s = orchestration(root);
    // Reject stale/duplicate generator deliveries before any paid model classification.
    // Check again in edit since another delivery may have won while Jev ran.
    let snapshot = load(root, name)?;
    if session.is_empty() || snapshot.issue_session != session { return Err("Sesi ini bukan Issue Generator aktif.".into()); }
    if !snapshot.cards.is_empty() && !snapshot.issue_asked { return Err("Issue sudah tercatat di Kanban.".into()); }
    package::check_split(&cards, session)?;
    let again = snapshot.issue_again;
    let graded = levels::assign(&s, &snapshot, &mut cards, false, levels::ask_jev);
    let first = edit(root, name, |p| {
        gate(root, p, "issues")?;
        if p.issue_session != session { return Err("Sesi ini bukan Issue Generator aktif.".into()); }
        // Asked to divide the work again (grouping.rs): this takes the place of the plan.
        if p.issue_again {
            let old: Vec<String> = grouping::plan(p).iter().map(|c| c.id.clone()).collect();
            if old.is_empty() {
                (p.issue_asked, p.issue_again) = (false, false);
                return Ok(Vec::new());
            }
            p.cards.retain(|c| !old.contains(&c.id));
        }
        let batch = if p.cards.is_empty() {
            p.cards = cards;
            0
        } else {
            // Asked for more ("Ada bug atau mau fitur?", requests.rs): added after the cards there.
            if !p.issue_asked { return Err("Issue sudah tercatat di Kanban.".into()); }
            if p.cards.len() + count > MAX_CARDS { return Err(format!("Maksimal {MAX_CARDS} tugas per blueprint.")); }
            let mut all = p.cards.clone();
            let batch = p.cards.iter().map(|c| c.batch).max().unwrap_or(0) + 1;
            all.extend(renumber(&p.cards, cards).into_iter().map(|c| Card { batch, ..c }));
            check_deps(&all)?;
            p.cards = all;
            batch
        };
        p.plan = Some(batch);
        (p.issue_asked, p.issue_again) = (false, false);
        p.event("", "issues", &[&count.to_string()], format!("{count} issue ditulis oleh sesi {session}"));
        if graded > 0 {
            p.event("", "levels", &[&graded.to_string()], format!("{graded} issue diberi level model"));
        }
        Ok(ready(&p.cards))
    })?;
    if again && first.is_empty() {
        return Ok("Tidak dicatat: sebagian issue lama sudah mulai dikerjakan, jadi pembagian lama tetap dipakai. Berhenti di sini.".into());
    }
    // Semi-automatic and dark factory: the orchestrator starts by itself.
    let started = s.auto_start && s.mode != "manual" && orchestrate(root, name, true, "", 0).is_ok();
    if started {
        return Ok(format!("{count} issue masuk Kanban. Orchestrator mulai sendiri dari: {}. Berhenti di sini.", first.join(", ")));
    }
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

pub(super) fn strings(v: &Value) -> Vec<String> {
    match v {
        Value::Array(a) => a.iter().filter_map(|x| x.as_str()).map(|s| s.trim().to_string()).filter(|s| !s.is_empty()).collect(),
        Value::String(s) => s.split(',').map(|x| x.trim().to_string()).filter(|x| !x.is_empty()).collect(),
        _ => Vec::new(),
    }
}

pub(super) fn parse_issues(list: &[Value]) -> Result<Vec<Card>, String> {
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
            module: v["modul"].as_str().unwrap_or_default().split_whitespace().collect::<Vec<_>>().join(" ").chars().take(40).collect(),
            files: strings(&v["berkas"]).into_iter().take(40).collect(),
            size: v["ukuran"].as_str().map(|s| s.trim().to_lowercase()).filter(|s| grouping::SIZES.contains(&s.as_str())).unwrap_or_default(),
            decision: v["keputusan"].as_bool().unwrap_or_default(),
            status: "backlog".into(),
            session: String::new(),
            notes: Vec::new(),
            updated: crate::helpers::time::now_ms(),
            ..Default::default()
        });
    }
    check_deps(&cards)?;
    Ok(cards)
}

/// The dependencies of `card` that are not done yet.
pub fn waiting_on(p: &Pipeline, card: &Card) -> Vec<String> {
    // What it carries on from is on its own branch already (chain.rs).
    card.deps.iter().filter(|dep| !card.chain.contains(dep) && !p.cards.iter().any(|c| &c.id == *dep && c.status == "selesai")).cloned().collect()
}

/// Cards waiting in progress (moved there before their dependencies were
/// done, or with no session free) that can start now, in start order.
pub fn waiting_ready(p: &Pipeline) -> Vec<String> {
    let mut out: Vec<(usize, usize, String)> = p.cards.iter().enumerate()
        .filter(|(_, c)| c.status == "dikerjakan" && c.session.is_empty() && waiting_on(p, c).is_empty())
        .map(|(i, c)| (PRIORITIES.iter().position(|x| *x == c.priority).unwrap_or(2), i, c.id.clone()))
        .collect();
    out.sort();
    out.into_iter().map(|(_, _, id)| id).collect()
}

/// Follow prerequisites of manually queued cards, including indirect ones.
pub(super) fn prerequisite(p: &Pipeline, id: &str) -> bool {
    let mut seen = HashSet::new();
    let mut deps: Vec<_> = p.cards.iter().filter(|c| c.status == "dikerjakan" && c.session.is_empty())
        .flat_map(|c| &c.deps).collect();
    while let Some(dep) = deps.pop() {
        if dep == id { return true; }
        if seen.insert(dep) {
            if let Some(c) = p.cards.iter().find(|c| c.id == *dep && c.status != "selesai") {
                deps.extend(&c.deps);
            }
        }
    }
    false
}

/// Cards whose dependencies are all done, in the order they should start:
/// priority, then the order the generator gave (foundations first). A card
/// every agent failed on waits out its hold first.
pub fn ready(cards: &[Card]) -> Vec<String> {
    let now = crate::helpers::time::now_ms();
    let done: HashSet<&str> = cards.iter().filter(|c| c.status == "selesai").map(|c| c.id.as_str()).collect();
    let mut out: Vec<(usize, usize, &str)> = cards
        .iter()
        .enumerate()
        .filter(|(_, c)| c.status == "backlog" && c.hold_until <= now && c.deps.iter().all(|d| done.contains(d.as_str()) || c.chain.contains(d)))
        .map(|(i, c)| (PRIORITIES.iter().position(|p| *p == c.priority).unwrap_or(2), i, c.id.as_str()))
        .collect();
    out.sort();
    out.into_iter().map(|(_, _, id)| id.to_string()).collect()
}
