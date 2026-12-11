//! The review gates (prd, alur, ui): who reviews, the votes, the status
//! they give, and the prompts the reviewer agents get.

use super::*;

/// Only each reviewer's last vote counts.
pub(super) fn last_votes(votes: &[Vote]) -> Vec<&Vote> {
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
pub(super) fn gate(root: &Path, p: &Pipeline, stage: &str) -> Result<(), String> {
    // A stage turned off (a project that already exists: stages_set) counts as passed.
    let passed = |r: &Review| r.status == "disetujui" || r.status == "dilewati";
    match stage {
        "prd" => {
            let doc = brief_doc(p);
            if spec::folder(root, &p.name)?.join(doc).is_file() { return Ok(()); }
            Err(if p.existing { "PROJECT.md belum ditulis: agen masih membaca repo (lihat di Spec).".into() } else { format!("{doc} belum ditulis: buka blueprint di Spec untuk menyiapkannya.") })
        }
        "alur" => {
            gate(root, p, "prd")?;
            if !passed(&p.prd) { return Err("Review PRD belum disetujui.".into()); }
            if !spec::folder(root, &p.name)?.join("USER_FLOW.md").is_file() { return Err("USER_FLOW.md belum ditulis di blueprint.".into()); }
            Ok(())
        }
        "ui" => {
            if p.alur.status == "dilewati" {
                return gate(root, p, "prd");
            }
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

pub(super) fn material(root: &Path, p: &Pipeline, stage: &str) -> String {
    let dir = format!("docs/spec/{}", spec::slug(&p.name)); let brief = brief_doc(p);
    match stage {
        "prd" => format!("PRD.md dan dokumen lain di {dir}/ (termasuk DECISIONS.md)"),
        "alur" => {
            let diagrams = flow_diagrams(root, &p.name);
            let extra = if diagrams.is_empty() { String::new() } else { format!(" serta diagram yang direvisi pemilik di .jarwo/diagrams/ ({}; file .diag berisi JSON nodes dan edges — bila berbeda dengan USER_FLOW.md, diagram inilah yang berlaku)", diagrams.join(", ")) };
            format!("{dir}/USER_FLOW.md{extra}, dibandingkan dengan {dir}/{brief}")
        }
        _ => format!("desain \"{}\" di kanvas jarwo-terminal (baca dengan kanvas_baca, lihat tiap layar dengan kanvas_lihat, ukur dengan kanvas_nilai), dibandingkan dengan {dir}/{brief} dan {dir}/USER_FLOW.md", design_name(p)),
    }
}

pub(super) const STAGE_LABEL: [(&str, &str); 3] = [("prd", "PRD"), ("alur", "alur sistem"), ("ui", "desain UI")];

pub(super) fn label(stage: &str) -> &'static str {
    STAGE_LABEL.iter().find(|(k, _)| *k == stage).map(|(_, l)| *l).unwrap_or("tahap")
}

pub(super) fn reviewer_prompt(root: &Path, p: &Pipeline, stage: &str, n: usize, of: usize, reviewer: &str) -> String {
    if ui_language::agent_language().english() {
        let dir = format!("docs/spec/{}", spec::slug(&p.name)); let brief = brief_doc(p);
        let (subject, source, focus) = match stage {
            "prd" => (
                "PRD",
                format!("PRD.md and the other documents in {dir}/, including DECISIONS.md"),
                "clear goals and scope, testable acceptance criteria, complete roles and permissions, consistent business rules, risks, and open decisions",
            ),
            "alur" => (
                "system flows",
                format!("{dir}/USER_FLOW.md against {dir}/{brief}. If the owner edited a diagram in .jarwo/diagrams/, its JSON nodes and edges take precedence over USER_FLOW.md"),
                "coverage of PRD features, both sides of each branch, failure and cancellation paths, consistent data states, and dead ends",
            ),
            _ => (
                "UI design",
                format!("the canvas design \"{}\" (kanvas_baca, kanvas_lihat, kanvas_nilai) against {dir}/{brief} and {dir}/USER_FLOW.md", design_name(p)),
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
            r.history.push(Round { round: r.round, mode: r.mode.clone(), status: r.status.clone(), votes: std::mem::take(&mut r.votes), at: crate::helpers::time::now_ms() });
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
        r.votes.push(Vote { reviewer: OWNER.into(), agent: String::new(), verdict: verdict.into(), notes: notes.trim().into(), findings: Vec::new(), at: crate::helpers::time::now_ms() });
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
