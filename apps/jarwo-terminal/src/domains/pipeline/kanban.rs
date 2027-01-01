//! The Kanban's cards: moved by the owner, added, cleared.

use super::*;

/// The owner moves a card (drag on the board, or the card's menu).
/// `agent`: the one the owner picked when none is set (empty: the workspace's).
pub fn card_move(root: &Path, name: &str, id: &str, status: &str, agent: &str) -> Result<Value, String> {
    if !CARD_STATUS.contains(&status) {
        return Err(format!("status kartu: {}", CARD_STATUS.join(", ")));
    }
    let s = orchestration(root);
    let check = security::prepare(root, name, &s, id, status, None);
    let mut approval = None;
    let mut to_qa = false;
    let mut watch_after = false;
    let mut unblocked = false;
    let moved = edit_if_changed(root, name, |p| {
        let card = p.cards.iter().find(|c| c.id == id).ok_or("kartu tidak ditemukan")?;
        if card.status == status { return Ok((false, false)); }
        chain::refuse(p, card)?;
        let (scan_note, pinned, revision) = if matches!(status, "qa" | "selesai") {
            security::owner(root, p, &s, card, check)?
        } else { Default::default() };
        // The owner approves Review: tested first when it needs QA (qa_flow.rs).
        let (status, why_qa, route) = if card.status == "review" && status == "selesai" {
            passed(root, &s, p, card)
        } else { (status, String::new(), "") };
        if card.status == status { return Ok((false, false)); }
        if card.status == "dikerjakan" && !card.session.is_empty() {
            return Err("Tugas dikunci selama dikerjakan agen. Tunggu laporan agen atau pemulihan sesi menjadi terblokir.".into());
        }
        let open_deps = waiting_on(p, card);
        if matches!(status, "selesai" | "qa") && !open_deps.is_empty() {
            return Err(format!("Tunggu {} selesai dulu.", open_deps.join(", ")));
        }
        // In progress holds as many cards as the Dikerjakan queue runs at once, waiting ones too.
        let in_progress = p.cards.iter().filter(|c| c.status == "dikerjakan" && c.id != id).count() as u32;
        if status == "dikerjakan" && in_progress >= s.parallel.max(1) {
            return Err(format!("In progress penuh ({in_progress}/{}). Naikkan Paralel maks di Orkestrasi, atau tunggu satu selesai.", s.parallel.max(1)));
        }
        if card.status == "selesai" && p.cards.iter().any(|c| c.deps.iter().any(|dep| dep == id) && c.status != "backlog") {
            return Err("Tugas lain sudah memakai hasil tugas ini.".into());
        }
        // Approved or done by hand: its branch goes into the blueprint's dev branch (branches.rs).
        let mut merged = String::new();
        let mut folder = String::new();
        let mut along = Vec::new();
        if matches!(status, "qa" | "selesai") && !matches!(card.status.as_str(), "qa" | "selesai") {
            let card = Card { approved: true, ..card.clone() };
            let dev = branches::dev_branch(p);
            let routes = chain::routes(root, &s, p, &card);
            match branches::merge(root, &s, p, &card, pinned.as_deref()) {
                Ok(line) => {
                    along = routes;
                    if !line.is_empty() {
                        folder = branches::folder(root, &card);
                    }
                    merged = line;
                }
                Err(branches::Unmerged::Conflict(files)) => {
                    let worker = agent_for(&s, p, &card, agent);
                    if worker.is_empty() {
                        return Err(NO_AGENT.into());
                    }
                    let info = start_card(root, p, &card, &worker, &branches::conflict_note(p, &card, &files))
                        .map_err(|e| format!("{id} bentrok dengan {dev} di {}; pekerja tidak bisa dijalankan: {e}", files.join(", ")))?;
                    let c = p.cards.iter_mut().find(|c| c.id == id).unwrap();
                    c.status = "dikerjakan".into();
                    c.approved = true;
                    c.pick = c.pick.or(c.versions.len().checked_sub(1));
                    c.work_attempts = c.work_attempts.saturating_add(1);
                    c.merge_conflicts = c.merge_conflicts.saturating_add(1);
                    c.session = info.id.clone();
                    c.reviewer.clear();
                    c.ai_waiting = false;
                    c.updated = crate::helpers::time::now_ms();
                    c.notes.push(format!("Bentrok dengan {dev} di {}; dikembalikan ke pekerja (sesi {}).", files.join(", "), info.id));
                    steps::add(c, "owner", "approved", "");
                    steps::add(c, "jarwo", "conflict", "");
                    p.event(id, "conflict", &[&dev, &files.join(", ")], format!("{id} bentrok dengan {dev} → dikembalikan ke pekerja"));
                    watch_after = true;
                    return Ok((true, true));
                }
                Err(branches::Unmerged::Failed(e)) => return Err(format!("{id} tidak bisa digabung ke {dev}: {e}")),
            }
        }
        let untested = matches!(status, "qa" | "selesai") && card.status != "qa" && test_gate::holds(root, p, &s, card).is_err();
        // Unblocked into Review in dark factory: an AI reviewer checks it, as after
        // a worker's report. With its rework used up the owner decides.
        let ai_review = status == "review" && card.status == "terblokir" && card.work_attempts > 0
            && ai_reviews(&s) && !convergence::rework_spent(card, &s);
        // Moved into progress: an agent starts on it right away, as the orchestrator would;
        // while its dependencies are open or no session is free it waits there and starts by itself.
        let waits = status == "dikerjakan" && (!open_deps.is_empty() || busy(p) >= s.max_sessions.max(1)
            || (card.status != "qa" && card.reviewer.is_empty() && branches::shared_busy(root, &s, p)));
        let session = if status == "dikerjakan" {
            let card = p.cards.iter().find(|c| c.id == id).cloned().unwrap();
            let agent = agent_for(&s, p, &card, agent);
            if agent.is_empty() {
                return Err(NO_AGENT.into());
            }
            if waits && agent_for(&s, p, &card, "").is_empty() {
                return Err("Pilih agen eksekutor di halaman Orkestrasi agen dulu: tugas yang menunggu dijalankan sendiri nanti.".into());
            }
            if waits { None } else { Some(start_card(root, p, &card, &agent, "").map_err(|e| format!("Agen tidak bisa dijalankan: {e}"))?.id) }
        } else {
            None
        };
        // Taken out of QA: its VM stops (a tester still running finds it gone).
        if p.cards.iter().any(|c| c.id == id && c.status == "qa") {
            end_run(root, p, id);
        }
        let card = p.cards.iter_mut().find(|c| c.id == id).unwrap();
        let approved = card.status == "review" && matches!(status, "qa" | "selesai");
        if !scan_note.is_empty() {
            card.security_revision = revision;
            card.notes.push(scan_note);
        }
        card.completion_evidence = None;
        if !route.is_empty() {
            card.diagnostics.get_or_insert_with(Default::default).last_vm_route = Some(route.into());
        }
        unblocked = card.status == "terblokir" && matches!(status, "selesai" | "backlog");
        card.status = status.into();
        card.approved = false;
        card.updated = crate::helpers::time::now_ms();
        card.ai_waiting = ai_review;
        if ai_review {
            card.review_tries = 0;
            card.review_tried.clear();
            card.hold_until = 0;
            watch_after = true;
        }
        if status == "qa" {
            card.tester.clear();
            card.vm.clear();
            if approved && !card.security_revision.is_empty() {
                approval = Some(security::approval(root, name, card));
            }
            to_qa = true;
        }
        card.settled = false;
        // Done and begun again: what is merged is where it starts.
        if status == "backlog" && card.used.is_some() { versions::forget(card); }
        if status == "backlog" {
            card.session.clear();
            card.reviewer.clear();
            // Reassignment changes the owner, not the card's recovery budget.
            card.tried.clear();
            card.last_failure.clear();
            card.hold_until = 0;
        }
        card.reviewer.clear();
        if approved { steps::add(card, "owner", "approved", "") } else { steps::add(card, "owner", "moved", status) }
        card.notes.push(if approved { format!("Pemilik menyetujui review → {status}.") } else { format!("Pemilik memindahkan ke {status}.") });
        if untested {
            card.notes.push("Disetujui pemilik tanpa tes Jarwo yang lulus.".into());
        }
        if !why_qa.is_empty() {
            card.notes.push(why_qa);
        }
        if let Some(session) = &session {
            card.session = session.clone();
            card.work_attempts = card.work_attempts.saturating_add(1);
            card.notes.push(format!("Dijalankan di sesi {session}."));
        }
        let wait_for = if open_deps.is_empty() { "sesi kosong".to_string() } else { open_deps.join(", ") };
        if waits {
            card.session.clear();
            card.notes.push(format!("Menunggu {wait_for}; dijalankan sendiri setelah itu."));
        }
        let line = match &session {
            None if waits => format!("{id} dipindahkan pemilik ke {status}, menunggu {wait_for}"),
            Some(s) => format!("{id} dipindahkan pemilik ke {status} dan dijalankan ({s})"),
            None if approved && status == "qa" => format!("{id} lulus review pemilik → antrean QA"),
            None if ai_review => format!("{id} dipindahkan pemilik ke review → antre AI review"),
            None => format!("{id} dipindahkan pemilik ke {status}"),
        };
        if !folder.is_empty() {
            card.folder = folder;
            // Done: the ticker removes its folder once its sessions are gone.
            watch_after |= status == "selesai";
        }
        if status == "selesai" {
            p.orch.blocked_run = 0;
        }
        if approved { p.event(id, "approved", &[status], line) } else { p.event(id, "moved", &[status, if waits { &wait_for } else { "" }], line) }
        if !merged.is_empty() {
            p.merged(id, &merged);
            versions::landed(p.cards.iter_mut().find(|c| c.id == id).unwrap(), Vec::new());
        }
        if !along.is_empty() {
            to_qa |= along.iter().any(|r| r.1 == "qa");
            chain::land(p, id, along, None);
        }
        package::settle_qa(p, id, None);
        // The owner sets this card going again after "Hentikan semua".
        p.orch.halted &= !matches!(status, "dikerjakan" | "qa") && !ai_review;
        Ok((true, true))
    })?;
    if !moved { return open(root, name); }
    if status == "backlog" { test_gate::forgive(root, name, id); }
    if let Some(grant) = approval { security::approved(grant); }
    // A session started on the card (or QA waiting): noticed when it ends, orchestrator or not.
    if to_qa || watch_after || status == "dikerjakan" {
        watch(root, name);
    }
    // The owner keeps the board going while the orchestrator stopped (a safety
    // stop): with auto start on, it runs again and takes the backlog up to the limit.
    // So it does once a blocked card that held the others up is out of the way.
    if s.auto_start && s.mode != "manual" && (status == "dikerjakan" || unblocked)
        && load(root, name).is_ok_and(|p| !p.orch.running && (status == "dikerjakan" || !(p.orch.paused || p.orch.halted))) {
        let _ = orchestrate(root, name, true, "", 0);
    }
    open(root, name)
}

/// What `card_move` answers when no agent is known: the board asks the owner to pick one.
pub const NO_AGENT: &str = "Pilih agen eksekutor di halaman Orkestrasi agen dulu, lalu pindahkan lagi.";

/// The owner sends a card in Review (or blocked) back with what to change:
/// typed into its worker when that session still runs, else a new session.
pub fn card_revise(root: &Path, name: &str, id: &str, note: &str) -> Result<Value, String> {
    card_revise_from(root, name, id, note, None)
}

/// `from`: the version it goes on from, when that is not the last (versions.rs).
pub fn card_revise_from(root: &Path, name: &str, id: &str, note: &str, from: Option<usize>) -> Result<Value, String> {
    let note = note.trim();
    if note.is_empty() {
        return Err("Tulis apa yang perlu diubah.".into());
    }
    let s = orchestration(root);
    edit(root, name, |p| {
        let card = p.cards.iter().find(|c| c.id == id).cloned().ok_or("kartu tidak ditemukan")?;
        if !matches!(card.status.as_str(), "review" | "terblokir") {
            return Err("Hanya tugas di Review atau Terblokir yang bisa diminta revisi.".into());
        }
        chain::refuse(p, &card)?;
        let card = match from {
            Some(version) => {
                versions::start_from(root, p, &s, id, version)?;
                p.cards.iter().find(|c| c.id == id).cloned().unwrap()
            }
            None => card,
        };
        let ask = say(format!("Pemilik meminta revisi untuk {id}: {note}. Setelah selesai lapor lagi dengan kanban_lapor status selesai."), format!("The owner asks for changes to {id}: {note}. When done, report again with kanban_lapor status selesai."))
            + &versions::base_rule(&card, ui_language::agent_language().english());
        let alive = sessions::get(&card.session).is_some_and(|x| x.alive && x.state != "ask") && chain::with_card(root, &s, p, &card);
        let session = if alive && launch::send_prompt(&card.session, &ask, "orchestration").is_ok() {
            card.session.clone()
        } else {
            let agent = agent_for(&s, p, &card, "");
            if agent.is_empty() {
                return Err(NO_AGENT.into());
            }
            start_card(root, p, &card, &agent, &ask).map_err(|e| format!("Agen tidak bisa dijalankan: {e}"))?.id
        };
        let c = p.cards.iter_mut().find(|c| c.id == id).unwrap();
        c.status = "dikerjakan".into();
        (c.approved, c.settled) = (false, false);
        c.session = session;
        c.work_attempts = c.work_attempts.saturating_add(1);
        c.reviewer.clear();
        c.ai_waiting = false;
        c.updated = crate::helpers::time::now_ms();
        c.notes.push(format!("{}{note}", diagnostics::OWNER_RETURN));
        steps::add(c, "owner", "changes", note);
        asks::add(c, "owner", &[note.to_string()]);
        p.orch.halted = false;
        p.event(id, "owner_returned", &[note], format!("{id} dikembalikan pemilik: {}", sessions::short(note, 80)));
        Ok(())
    })?;
    test_gate::forgive(root, name, id);
    open(root, name)
}

/// The text in the agents' language (Settings → agent language).
pub(super) fn say(id: String, en: String) -> String {
    if ui_language::agent_language().english() { en } else { id }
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
        card.batch = p.cards.iter().map(|c| c.batch).max().unwrap_or(0);
        card.deps = dependencies;
        cards.push(card);
        check_deps(&cards)?;
        p.cards = cards;
        p.event(&id, "created", &[], format!("{id} dibuat oleh pemilik"));
        Ok(())
    })?;
    open(root, name)
}

pub fn cards_clear(root: &Path, name: &str) -> Result<Value, String> {
    edit(root, name, |p| {
        if p.orch.running || p.cards.iter().any(|c| c.status == "dikerjakan") {
            return Err("Hentikan orchestrator dan tunggu issue yang dikerjakan selesai dulu.".into());
        }
        let active: Vec<_> = p.cards.iter().filter(|c| c.status == "qa" || c.status == "review")
            .map(|c| (c.id.clone(), c.reviewer.clone(), c.tester.clone())).collect();
        for (id, reviewer, tester) in active {
            if !reviewer.is_empty() { sessions::stop(&reviewer); }
            if !tester.is_empty() { sessions::stop(&tester); }
            end_run(root, p, &id);
        }
        p.issue_session.clear();
        (p.issue_asked, p.issue_again, p.plan) = (false, false, None);
        p.cards.clear();
        p.event("", "cleared", &[], "Kanban dikosongkan pemilik");
        Ok(())
    })?;
    test_gate::forget(root, name);
    open(root, name)
}
