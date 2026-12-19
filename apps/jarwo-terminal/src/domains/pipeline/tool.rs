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
            if !["dikerjakan", "review", "selesai", "terblokir", "revisi"].contains(&status.as_str()) {
                return Err("status: dikerjakan, review, selesai, terblokir atau revisi".into());
            }
            let note = a["catatan"].as_str().unwrap_or_default().trim().to_string();
            let qa = a["qa"].as_str().unwrap_or_default().trim();
            if !qa.is_empty() && !["vm", "tanpa_vm"].contains(&qa) {
                return Err("qa: vm atau tanpa_vm".into());
            }
            let qa_why = a["qa_alasan"].as_str().unwrap_or_default().trim().chars().take(300).collect::<String>();
            report(&root, &name, session, &id, &status, &note, (qa, &qa_why))
        }
        other => Err(format!("alat tidak dikenal: {other}")),
    }
}

/// A worker's or a card reviewer's report on a card, and what happens next
/// (orchestration: the owner's Review, an AI reviewer, a retry).
/// `qa`: what the reporting worker or AI reviewer says the card needs ("vm",
/// "tanpa_vm" or "") and why; it decides QA when Jev is off or unsure.
pub(super) fn report(root: &Path, name: &str, session: &str, id: &str, status: &str, note: &str, qa: (&str, &str)) -> Result<String, String> {
    let s = orchestration(root);
    let mut tell = None;
    let reply = edit(root, name, |pl| {
        if session.is_empty() {
            return Err("ID sesi pelapor kosong.".into());
        }
        // A delayed worker report must never replace a reviewer or modify QA hints.
        if pl.cards.iter().any(|c| c.id == id && c.status == "review" && c.session == session) {
            return if status == "selesai" { Ok("Sudah tercatat, menunggu review.".into()) }
                else { Err("Kartu sudah diserahkan untuk review.".into()) };
        }
        if !qa.0.is_empty() && status == "selesai" {
            if let Some(c) = pl.cards.iter_mut().find(|c| c.id == id && (c.session == session || c.reviewer == session)) {
                c.qa_hint = qa.0.to_string();
                c.qa_why = qa.1.to_string();
            }
        }
        let c = pl.cards.iter().find(|c| c.id == id).cloned().ok_or_else(|| format!("kartu {id} tidak ditemukan"))?;
        if !c.tester.is_empty() && c.tester == session {
            if c.status != "qa" {
                return Err("Kartu ini tidak sedang dites.".into());
            }
            if !matches!(status, "selesai" | "revisi" | "terblokir") {
                return Err("Sebagai penguji QA, lapor selesai (lolos) atau revisi (dengan temuan di catatan).".into());
            }
            // Could not run the app (not the issue's fault): tested again later, a few times (waits.rs).
            tell = if status == "terblokir" {
                qa_again(root, pl, &s, id, &format!("Penguji QA terblokir: {note}"), false, false)
            } else {
                end_run(root, pl, id);
                advance(root, pl, &s, id, after_tester(&s, &c, status), note)
            };
            let now = pl.cards.iter().find(|c| c.id == id).map(|c| c.status.clone()).unwrap_or_default();
            return Ok(match now.as_str() {
                "selesai" => "Tercatat lolos QA; kartu selesai dan rekamannya disimpan. Sesi ini boleh berhenti.",
                "dikerjakan" => "Temuan QA dikirim ke pekerja bersama rekamannya. Sesi ini boleh berhenti.",
                "qa" => "Tercatat; QA dicoba lagi otomatis nanti di sesi baru. Sesi ini boleh berhenti.",
                _ => "Tercatat; pemilik yang memutuskan. Sesi ini boleh berhenti.",
            }.to_string());
        }
        if !c.reviewer.is_empty() && c.reviewer == session {
            if c.status != "review" {
                return Err("Kartu ini tidak sedang direview.".into());
            }
            if !matches!(status, "selesai" | "revisi" | "terblokir") {
                return Err("Sebagai reviewer, lapor selesai (lolos) atau revisi (dengan temuan di catatan).".into());
            }
            tell = advance(root, pl, &s, id, after_reviewer(&c, status), note);
            let now = pl.cards.iter().find(|c| c.id == id).map(|c| c.status.clone()).unwrap_or_default();
            return Ok(match now.as_str() {
                "qa" => "Tercatat lolos review; kartu masuk antrean QA. Sesi ini boleh berhenti.",
                "selesai" => "Tercatat lolos review; kartu selesai. Sesi ini boleh berhenti.",
                "dikerjakan" => "Temuan dikirim ke pekerja. Sesi ini boleh berhenti.",
                _ => "Tercatat; pemilik yang memutuskan. Sesi ini boleh berhenti.",
            }.to_string());
        }
        if c.session != session {
            return Err("Sesi ini tidak ditugaskan ke kartu tersebut.".into());
        }
        if status == "revisi" {
            return Err("Status revisi hanya untuk AI reviewer kartu.".into());
        }
        if c.status == status && matches!(status, "selesai" | "terblokir") {
            return Ok("Sudah tercatat.".into());
        }
        if c.status != "dikerjakan" {
            return Err("Tugas ini sudah tidak aktif.".into());
        }
        if status == "dikerjakan" {
            let c = pl.cards.iter_mut().find(|c| c.id == id).unwrap();
            c.status = "dikerjakan".into();
            c.updated = crate::helpers::time::now_ms();
            if !note.is_empty() {
                c.notes.push(note.to_string());
            }
            pl.log(format!("{id} → dikerjakan"));
            return Ok("Tercatat dikerjakan.".into());
        }
        tell = advance(root, pl, &s, id, after_worker(&s, &c, status), note);
        let now = pl.cards.iter().find(|c| c.id == id).cloned().unwrap_or_default();
        Ok(match (now.status.as_str(), now.reviewer.is_empty()) {
            ("selesai", _) => "Tercatat selesai. Orchestrator menjalankan issue berikutnya; sesi ini boleh berhenti.",
            ("qa", _) => "Tercatat selesai; kartu masuk antrean QA. Sesi ini boleh berhenti.",
            ("review", true) if now.ai_waiting => "Tercatat selesai; menunggu AI reviewer yang kosong. Sesi ini boleh berhenti.",
            ("review", false) => "Tercatat selesai; AI reviewer memeriksanya. Sesi ini boleh berhenti.",
            ("review", true) => "Tercatat selesai; menunggu review pemilik. Sesi ini boleh berhenti.",
            ("dikerjakan", _) => "Tercatat terblokir; dicoba lagi di sesi baru. Sesi ini boleh berhenti.",
            _ => "Tercatat terblokir. Pemilik akan melihatnya di Kanban.",
        }.to_string())
    })?;
    if let Some(text) = tell {
        attention(root, name, &text);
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
