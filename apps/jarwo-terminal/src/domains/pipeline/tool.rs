//! The agents' tools (`JarwoFlow` from jarwo-terminal-hook): reviews,
//! issues and Kanban reports.

use super::*;

pub async fn handle(payload: &Value) -> String {
    // The QA tester's computer tools (a screenshot comes back as a picture).
    if payload["tool"].as_str().is_some_and(|t| t.starts_with("qa_")) {
        // Off the async threads: qa_app waits on a build.
        let owned = payload.clone();
        return tokio::task::spawn_blocking(move || crate::domains::qa::tool_handle(&owned)).await.unwrap_or_else(|e| json!({ "ok": false, "error": e.to_string() }).to_string());
    }
    // A feature test on this PC, with its proof.
    if payload["tool"] == "uji_fitur" {
        let owned = payload.clone();
        return tokio::task::spawn_blocking(move || crate::domains::qa::feature::tool_handle(&owned)).await.unwrap_or_else(|e| json!({ "ok": false, "error": e.to_string() }).to_string());
    }
    // A video made on this PC.
    if payload["tool"] == "produksi_video" {
        let owned = payload.clone();
        return tokio::task::spawn_blocking(move || crate::domains::production::tool_handle(&owned)).await.unwrap_or_else(|e| json!({ "ok": false, "error": e.to_string() }).to_string());
    }
    // Pengetahuan produk: off the async threads (a search may refresh an index).
    if payload["tool"].as_str().is_some_and(|t| t.starts_with("pengetahuan_")) {
        let owned = payload.clone();
        return tokio::task::spawn_blocking(move || crate::domains::knowledge::tool_handle(&owned)).await.unwrap_or_else(|e| json!({ "ok": false, "error": e.to_string() }).to_string());
    }
    // Off the async threads: a passed card may ask Jev over blocking HTTP (qa_flow.rs).
    let owned = payload.clone();
    let done = tauri::async_runtime::spawn_blocking(move || run(&owned)).await.unwrap_or_else(|e| Err(e.to_string()));
    let reply = match done {
        Ok(text) => json!({ "ok": true, "text": text }),
        Err(error) => json!({ "ok": false, "error": error }),
    };
    reply.to_string()
}

pub(super) fn run(p: &Value) -> Result<String, String> {
    let (caller, root) = design_tool::session_root(p)?;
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
            let query = a.get("query");
            let note_ref = a.get("note_ref");
            if a.get("offset").is_some() && note_ref.is_none() {
                return Err("offset memerlukan note_ref".into());
            }
            let mut limits = None;
            if query.is_some() || note_ref.is_some() {
                let active = sessions::get(&caller).filter(|s| s.alive && !sessions::stopped_by_owner(&caller))
                    .ok_or("Pencarian perlu sesi aktif.")?;
                let cwd = p["cwd"].as_str().and_then(|path| Path::new(path).canonicalize().ok())
                    .ok_or("Folder pencarian tidak diketahui.")?;
                if Some(cwd) != Path::new(&active.cwd).canonicalize().ok() {
                    return Err("Folder sesi tidak cocok.".into());
                }
                history::check_scope(&root, &name)?;
                limits = crate::domains::agent::models::cached_limits(&active.agent, &active.model);
            }
            let pl = load(&root, &name)?;
            if (query.is_some() || note_ref.is_some()) && !orchestration(&root).memory {
                return Ok(json!({ "hits": [], "use": "History is turned off by the owner (Orkestrasi > Memori agen)." }).to_string());
            }
            if let Some(key) = note_ref {
                let id = a["kode"].as_str().ok_or("note_ref memerlukan kode")?;
                let card = pl.cards.iter().find(|c| c.id.eq_ignore_ascii_case(id.trim())).ok_or("kartu tidak ditemukan")?;
                let offset = match a.get("offset") {
                    Some(value) => value.as_u64().and_then(|n| usize::try_from(n).ok()).ok_or("offset tidak valid")?,
                    None => 0,
                };
                return history::note_page(card, &caller, key.as_str().ok_or("note_ref tidak valid")?, offset, limits);
            }
            if let Some(id) = a["kode"].as_str().filter(|s| !s.trim().is_empty()) {
                let c = pl.cards.iter().find(|c| c.id.eq_ignore_ascii_case(id.trim())).ok_or("kartu tidak ditemukan")?;
                // The steps are the owner's; the notes say the same to an agent.
                let c = Card { steps: Vec::new(), cast: Vec::new(), ..c.clone() };
                return Ok(serde_json::to_string_pretty(&c).unwrap_or_default());
            }
            if let Some(q) = query {
                let q = q.as_str().filter(|s| !s.trim().is_empty() && s.len() <= 512)
                    .ok_or("query wajib berupa teks 1–512 byte.")?;
                return Ok(history::search(&pl, q));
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
            if !["dikerjakan", "review", "selesai", "terblokir", "revisi"].contains(&status.as_str()) {
                return Err("status: dikerjakan, review, selesai, terblokir atau revisi".into());
            }
            let note = a["catatan"].as_str().unwrap_or_default().trim().to_string();
            let qa = a["qa"].as_str().unwrap_or_default().trim();
            if !qa.is_empty() && !["vm", "tanpa_vm"].contains(&qa) {
                return Err("qa: vm atau tanpa_vm".into());
            }
            let qa_why = a["qa_alasan"].as_str().unwrap_or_default().trim().chars().take(300).collect::<String>();
            report_as(&root, &name, session, &id, &status, &note, (qa, &qa_why), &versions::Told::read(a), false)
        }
        other => Err(format!("alat tidak dikenal: {other}")),
    }
}

/// A worker's or a card reviewer's report on a card, and what happens next
/// (orchestration: the owner's Review, an AI reviewer, a retry).
/// `qa`: what the reporting worker or AI reviewer says the card needs ("vm",
/// "tanpa_vm" or "") and why; it decides QA when Jev is off or unsure.
#[cfg(test)]
pub(super) fn report(root: &Path, name: &str, session: &str, id: &str, status: &str, note: &str, qa: (&str, &str)) -> Result<String, String> {
    report_as(root, name, session, id, status, note, qa, &versions::Told::default(), false)
}

/// The worker's report again, once Jarwo ran the tests for it (test_gate.rs).
pub(super) fn report_tested(root: &Path, name: &str, session: &str, id: &str, note: &str, qa: (&str, &str), told: &versions::Told) -> Result<String, String> {
    report_as(root, name, session, id, "selesai", note, qa, told, true)
}

/// `told`: what the report says about the version it is on (versions.rs).
#[allow(clippy::too_many_arguments)]
pub(super) fn report_as(root: &Path, name: &str, session: &str, id: &str, status: &str, note: &str, qa: (&str, &str), told: &versions::Told, tested: bool) -> Result<String, String> {
    let mut s = orchestration(root);
    // Jarwo's own run says more than the agent's line about its tests.
    s.tests_required &= !tested;
    let check = security::prepare(root, name, &s, id, status, Some(session));
    let settled = security_review::settle(note);
    let mut tell = None;
    let mut land = false;
    let reply = edit_if_changed(root, name, |pl| {
        if session.is_empty() || sessions::stopped_by_owner(session) {
            return Err("Sesi pelapor kosong atau dihentikan pemilik.".into());
        }
        let c = pl.cards.iter().find(|c| c.id == id).ok_or_else(|| format!("kartu {id} tidak ditemukan"))?;
        let tester = c.tester == session && c.status == "qa";
        let reviewer = c.reviewer == session && c.status == "review";
        // A security finding that does not hold a card is a note from here on.
        let note = if reviewer { settled.as_str() } else { note };
        if !tester && !reviewer {
            if c.session != session { return Err("Sesi ini tidak ditugaskan ke kartu tersebut.".into()); }
            if c.status == "review" && status == "selesai" {
                return Ok(("Sudah tercatat, menunggu review.".into(), false));
            }
            if c.status == status && matches!(status, "selesai" | "terblokir") {
                return Ok(("Sudah tercatat.".into(), false));
            }
            if c.status != "dikerjakan" { return Err("Tugas ini sudah tidak aktif.".into()); }
            if status == "revisi" { return Err("Status revisi hanya untuk reviewer atau QA.".into()); }
            if status == "dikerjakan" {
                if note.is_empty() || c.notes.last().is_some_and(|last| last == note) {
                    return Ok(("Tercatat dikerjakan.".into(), false));
                }
                let c = pl.cards.iter_mut().find(|c| c.id == id).unwrap();
                c.updated = crate::helpers::time::now_ms();
                c.notes.push(note.into());
                pl.event(id, "working", &[note], format!("{id} → dikerjakan"));
                return Ok(("Tercatat dikerjakan.".into(), true));
            }
            if status == "selesai" && !tested {
                if let Some((line, reply)) = test_edits::hold_worker(&test_edits::of(root, &s, pl, c), pl, c) {
                    let c = pl.cards.iter_mut().find(|c| c.id == id).unwrap();
                    c.updated = crate::helpers::time::now_ms();
                    c.notes.push(line);
                    return Ok((reply, true));
                }
            }
            if matches!(status, "terblokir" | "selesai") && !tested {
                let held = if status == "terblokir" { approval::hold_worker(root, &s, pl, c) } else { None };
                if let Some((line, reply)) = held.or_else(|| versions::hold_worker(root, &s, pl, c, status, note)) {
                    let c = pl.cards.iter_mut().find(|c| c.id == id).unwrap();
                    c.updated = crate::helpers::time::now_ms();
                    c.notes.push(line);
                    return Ok((reply, true));
                }
            }
            let approved = pl.cards.iter().any(|c| c.id == id && (c.approved || c.settled));
            // In a package with a card to go on with, the whole suite and the dev branch wait for its end.
            let on = sessions::get(session).filter(|w| w.alive && w.state != "ask");
            if status == "selesai" && !tested && (approved || !chain::goes_on(root, pl, &s, id, note, on.as_ref())) {
                let c = pl.cards.iter().find(|c| c.id == id).unwrap();
                // Told now, while the worker is here and knows its change: found after
                // the review, the same conflict costs a new session and a second review.
                if let Some((at, files)) = branches::conflicts(root, &s, pl, c) {
                    let line = format!("Bentrok dengan {} ({at}) di {}; digabung pekerja sebelum review.", branches::dev_branch(pl), files.join(", "));
                    // Said once for each state of the dev branch, so a report is never refused for good.
                    if !c.notes.contains(&line) {
                        let reply = branches::early_conflict(pl, c, &files);
                        let c = pl.cards.iter_mut().find(|c| c.id == id).unwrap();
                        c.updated = crate::helpers::time::now_ms();
                        c.notes.push(line);
                        let dev = branches::dev_branch(pl);
                        pl.event(id, "early_conflict", &[&dev, &files.join(", ")], format!("{id} bentrok dengan dev sebelum review → digabung pekerja"));
                        return Ok((reply, true));
                    }
                }
                if test_gate::busy(root, name, id) {
                    return Ok(("Jarwo masih menjalankan tes untuk laporan sebelumnya.".into(), false));
                }
                if let Some(reply) = test_gate::begin(root, pl, &s, id, session, note, qa, told)? {
                    pl.event(id, "tests_run", &[], format!("{id} dilaporkan selesai → tes dijalankan Jarwo"));
                    return Ok((reply, true));
                }
                if let Some((line, reply)) = package::ask_all_tests(pl, &s, c, note).filter(|_| !approved) {
                    pl.cards.iter_mut().find(|c| c.id == id).unwrap().notes.push(line);
                    pl.log(format!("{id}: akhir paket, pekerja menjalankan seluruh tes"));
                    return Ok((reply, true));
                }
            }
            if status == "selesai" && approval::merged(root, &s, pl, id, note) {
                land = true;
                return Ok(("Tercatat. Pemilik sudah menyetujui kartu ini; branch-nya digabung sekarang. Sesi ini boleh berhenti.".into(), true));
            }
        } else {
            if !matches!(status, "selesai" | "revisi" | "terblokir") || c.session == session {
                return Err("Reviewer dan QA harus independen. Lapor selesai, revisi atau terblokir.".into());
            }
            if status != "terblokir" {
                if let Some(why) = convergence::stale(root, pl, &s, c, tester) {
                    let card = pl.cards.iter_mut().find(|card| card.id == id).unwrap();
                    diagnostics::stale_report(card, session, status, note);
                    if tester { end_run(root, pl, id); }
                    // The verdict is about something else now: looked at again, without the owner.
                    tell = if versions::alone(&s) && tester { qa_again(root, pl, &s, id, why.trim_end_matches('.'), false, false) }
                        else if versions::alone(&s) { review_again(root, pl, &s, id, why.trim_end_matches('.'), false) }
                        else { advance(root, pl, &s, id, Next::Status("terblokir"), &format!("{why}\n{note}")) };
                    return Ok((format!("{why} Sesi ini boleh berhenti."), true));
                }
            }
            if reviewer { versions::refuse(c, status, told)?; }
            if let Some((line, reply)) = versions::hold_reviewer(&s, c, status, note).filter(|_| reviewer) {
                pl.cards.iter_mut().find(|c| c.id == id).unwrap().notes.push(line);
                return Ok((reply, true));
            }
            let secure = reviewer.then(|| security_review::hold_reviewer(&security_review::files(root, &s, pl, c), c, status, note)).flatten();
            if let Some((line, reply)) = secure {
                pl.cards.iter_mut().find(|c| c.id == id).unwrap().notes.push(line);
                return Ok((reply, true));
            }
            if let Some((why, line, reply)) = convergence::ask_complete(c, session, status, note) {
                pl.cards.iter_mut().find(|c| c.id == id).unwrap().notes.push(line);
                pl.stuck(id, stuck::INCOMPLETE, why, session, crate::helpers::time::now_ms());
                return Ok((reply, true));
            }
            if reviewer && status == "selesai" {
                if let Some((line, reply)) = test_edits::hold_reviewer(&test_edits::of(root, &s, pl, c), c, note, versions::alone(&s)) {
                    pl.cards.iter_mut().find(|c| c.id == id).unwrap().notes.push(line);
                    return Ok((reply, true));
                }
            }
        }
        // A package tested in one run: only the card with the problem goes back.
        let at = if tester && status == "revisi" { package::faulty(pl, id, note) } else { id.to_string() };
        let id = at.as_str();
        let c = pl.cards.iter().find(|c| c.id == id).unwrap();
        let build = tester.then(|| diagnostics::current_build(c)).flatten();
        let conflict = tester && status == "selesai" && diagnostics::contradicts_pass(build.as_ref());
        let c = pl.cards.iter_mut().find(|c| c.id == id).unwrap();
        diagnostics::report(c, session, status, note, build);
        steps::reported(c, if conflict { "terblokir" } else { status }, note);
        if reviewer && status != "terblokir" { versions::judged(pl, id, status, note, told); }
        let c = pl.cards.iter().find(|c| c.id == id).unwrap();
        if conflict {
            end_run(root, pl, id);
            tell = advance(root, pl, &s, id, Next::Halt, "QA: build desktop belum berhasil. Periksa hasil qa_app.");
        } else if tester && status == "terblokir" && !convergence::permanent(note) {
            tell = qa_again(root, pl, &s, id, &format!("Penguji QA terblokir: {note}"), false, false);
        } else if !tester && !reviewer && status == "terblokir" && convergence::transient(note)
            && after_worker(&s, c, status) == Next::Retry {
            tell = retry_later(root, pl, &s, id, note);
        } else if reviewer && status == "terblokir" && versions::alone(&s) && convergence::transient(note) {
            tell = review_again(root, pl, &s, id, note.lines().next().unwrap_or_default().trim_end_matches('.'), limit_hit(note));
        } else {
            let first_new = c.notes.len();
            let next = if tester { after_tester(&s, c, status) }
                else if reviewer { after_reviewer(c, status) }
                else { after_worker(&s, c, status) };
            let (next, evidence) = convergence::decide(root, pl, &s, id, next, status, note);
            let mut next = security::apply(root, pl, &s, id, check, next);
            // The final check found nothing to fix: no change, so nothing to review.
            if !tester && !reviewer && status == "selesai" && matches!(next, Next::AiReview | Next::Status("review")) && (tested || convergence::passed_check(note))
                && package::nothing_changed(root, &s, pl, pl.cards.iter().find(|c| c.id == id).unwrap()) {
                next = Next::Passed;
            }
            // Its version was chosen before the conflict: nothing is left to review.
            let settled = pl.cards.iter().any(|c| c.id == id && c.settled);
            if !tester && !reviewer && settled && next == Next::AiReview { next = Next::Passed; }
            if sessions::stopped_by_owner(session) { return Err("Sesi dihentikan pemilik.".into()); }
            if tester { end_run(root, pl, id); }
            if !tester && status == "selesai" && !matches!(next, Next::Status("terblokir")) {
                let c = pl.cards.iter_mut().find(|c| c.id == id).unwrap();
                if !reviewer || !qa.0.is_empty() {
                    c.qa_hint = qa.0.into();
                    c.qa_why = qa.1.into();
                }
                c.last_failure.clear();
            }
            let plain = !tester && !reviewer && status == "selesai" && after_worker(&s, pl.cards.iter().find(|c| c.id == id).unwrap(), status) == next;
            if plain {
                // The next card of its package, or the one that waited for it: the same worker goes on (chain.rs).
                // Its turn is over once Jarwo ran the tests, so then the task is typed in.
                let typed: chain::Deliver = |id, task| launch::send_prompt(id, task, "orchestration");
                let worker = sessions::get(session).filter(|w| w.alive && w.state != "ask");
                if let Some(reply) = chain::carry_on(root, pl, &s, id, &evidence, worker, tested.then_some(typed)) {
                    return Ok((reply, true));
                }
            }
            if !tester && !reviewer && status == "selesai" && !matches!(next, Next::Status("terblokir") | Next::Retry) {
                versions::keep(root, pl, &s, id, &evidence, tested, told);
            }
            if reviewer && next == Next::Passed {
                // An older version is used when the reviewer named one.
                let other = told.version.filter(|i| pl.cards.iter().any(|c| c.id == id && c.versions.get(*i).is_some_and(|v| v.commit != c.review_revision)));
                if let Some(Err(e)) = other.map(|i| versions::choose(root, pl, &s, id, i)) {
                    return Err(format!("Versi itu tidak bisa dipakai: {e}"));
                }
            }
            let independent = (tester || reviewer) && status == "selesai" && matches!(next, Next::Passed | Next::Status("selesai"));
            tell = advance(root, pl, &s, id, next, &evidence);
            if (tester || reviewer) && status == "revisi" { asks::returned(pl, id, if tester { "qa" } else { "reviewer" }, note); }
            if independent {
                let c = pl.cards.iter_mut().find(|c| c.id == id).unwrap();
                history::record(c, tester, &evidence, first_new);
                if tester { package::settle_qa(pl, id, Some(&evidence)); }
            }
        }
        let now = pl.cards.iter().find(|c| c.id == id).unwrap();
        let message = match now.status.as_str() {
            "selesai" => "Tercatat selesai. Sesi ini boleh berhenti.",
            "qa" if tester => "Tercatat. QA dicoba lagi nanti di sesi baru. Sesi ini boleh berhenti.",
            "qa" => "Tercatat. Kartu masuk antrean QA. Sesi ini boleh berhenti.",
            "review" if now.ai_waiting => "Tercatat. Menunggu AI reviewer yang kosong. Sesi ini boleh berhenti.",
            "review" if !now.reviewer.is_empty() => "Tercatat. AI reviewer memeriksanya. Sesi ini boleh berhenti.",
            "review" => "Tercatat. Menunggu review pemilik. Sesi ini boleh berhenti.",
            "dikerjakan" if now.settled => "Tercatat. Versi itu digabung dulu dengan pekerjaan lain. Sesi ini boleh berhenti.",
            "dikerjakan" if tester || reviewer => "Temuan dikirim ke pekerja. Sesi ini boleh berhenti.",
            "dikerjakan" | "backlog" => "Tercatat terblokir. Dicoba lagi di sesi baru. Sesi ini boleh berhenti.",
            _ => "Tercatat terblokir. Pemilik yang memutuskan. Sesi ini boleh berhenti.",
        };
        Ok((message.to_string(), true))
    })?;
    if let Some(text) = tell {
        attention(root, name, &text);
    }
    if land {
        approval::land(root, name, id);
    }
    Ok(reply)
}

pub(super) fn assigned_session<'a>(payload: &'a Value, args: &'a Value, role: &str) -> Result<&'a str, String> {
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

pub(super) fn vote(root: &Path, name: &str, session: &str, a: &Value) -> Result<String, String> {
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
            at: crate::helpers::time::now_ms(),
        });
        r.status = tally(&r.mode, r.reviewers.len(), &r.votes).into();
        Ok((r.status.clone(), last_votes(&r.votes).len(), r.reviewers.len()))
    })?;
    Ok(match status.as_str() {
        "berjalan" => format!("Suara tercatat ({got}/{of}). Selesai: jangan menunggu reviewer lain."),
        s => format!("Suara tercatat. Hasil voting: {s}. Selesai."),
    })
}
