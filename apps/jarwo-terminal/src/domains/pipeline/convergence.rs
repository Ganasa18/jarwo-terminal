//! Deterministic checks before report side effects. The original evidence stays
//! in Card.notes. A repeated finding is compared by location and evidence,
//! independent of wording in the recommendation or ordering of other findings.
use super::*;

/// A turn that ends while a command still runs in the background looks like a
/// hung session: it goes quiet, and is stopped before the result is in.
pub(super) fn stay(english: bool) -> &'static str {
    if english {
        " Run tests in the foreground. If a command has to run in the background, keep checking it until it ends. Do not end your turn before your final kanban_lapor: a session that goes quiet is stopped."
    } else {
        " Jalankan tes di foreground. Bila sebuah perintah harus di background, periksa terus sampai selesai. Jangan akhiri giliran sebelum kanban_lapor terakhir: sesi yang diam akan dihentikan."
    }
}

/// How a reviewer or a QA tester reports, after its task.
pub(super) fn instructions(english: bool) -> String {
    let report = if english {
        " Use revisi only for reproducible blockers, one per line: BLOCKING | location | defect | evidence | requirement | expected | recheck. Use NON_BLOCKING, SUGGESTION or INFORMATIONAL for other notes. Never reopen without new evidence. For selesai include PASS | check | observed result. For terblokir prefix REQUIREMENT, ENVIRONMENT or TRANSIENT and give the question or cause."
    } else {
        " Gunakan revisi hanya untuk hambatan yang terbukti, satu per baris: BLOCKING | lokasi | cacat | bukti | syarat | harapan | cara uji ulang. Gunakan NON_BLOCKING, SUGGESTION atau INFORMATIONAL untuk catatan lain. Jangan buka ulang tanpa bukti baru. Untuk selesai sertakan PASS | pemeriksaan | hasil pengamatan. Untuk terblokir awali REQUIREMENT, ENVIRONMENT atau TRANSIENT dan tulis pertanyaan atau sebab."
    };
    report.to_string() + stay(english)
}

fn normalized(s: &str) -> String {
    s.split_whitespace().collect::<Vec<_>>().join(" ").to_lowercase()
}

pub(super) fn blocking(line: &str) -> bool {
    line.trim_start_matches([' ', '\t', '-', '*', '[']).split(['|', ':', ' ', ']']).next().is_some_and(|s| s.eq_ignore_ascii_case("BLOCKING"))
}

/// The check results in a note, each from its PASS or FAIL on: at the start of
/// a line (after a list mark, number or table bar), or after a sentence, as
/// agents write them in one paragraph ("Merged. PASS | cargo test | 12 passed").
/// Inside a line only capitals count, so prose is not read as a result.
fn checks(note: &str) -> Vec<&str> {
    let mut out = Vec::new();
    for line in note.lines() {
        let start = line.trim_start_matches([' ', '\t', '-', '*', '|']);
        out.push(start);
        // "1 PASS | …" numbers a criterion; "0 failed | …" is a count.
        let numbered = start.trim_start_matches(|c: char| c.is_ascii_digit() || matches!(c, '.' | ')' | ' '));
        if !start.starts_with('0') && ["PASS", "FAIL", "GAGAL"].iter().any(|w| numbered.starts_with(w)) {
            out.push(numbered);
        }
        for word in ["PASS", "FAIL", "FAILED", "GAGAL"] {
            for (at, _) in line.match_indices(word) {
                let before = &line[..at];
                let ends = before.ends_with(char::is_whitespace) && before.trim_end().ends_with(['.', ';', ':', ')']);
                if ends && line[at + word.len()..].trim_start().starts_with('|') {
                    out.push(&line[at..]);
                }
            }
        }
    }
    out
}

pub(super) fn failed_check(note: &str) -> bool {
    checks(note).into_iter().any(|l| matches!(normalized(l.split('|').next().unwrap_or_default()).as_str(), "fail" | "failed" | "gagal"))
}

pub(super) fn passed_check(note: &str) -> bool {
    checks(note).into_iter().any(|line| {
        let mut fields = line.splitn(3, '|').map(str::trim);
        fields.next().is_some_and(|s| s.eq_ignore_ascii_case("PASS"))
            && fields.next().is_some_and(|s| !s.is_empty())
            && fields.next().is_some_and(|s| !s.is_empty())
    })
}

fn evidence(line: &str) -> Option<(String, String)> {
    let parts: Vec<_> = line.splitn(7, '|').map(str::trim).collect();
    (parts.len() == 7 && parts.iter().all(|s| !s.is_empty()) && parts[0].eq_ignore_ascii_case("BLOCKING"))
        .then(|| (normalized(parts[1]), normalized(parts[3])))
}

/// A verifier is asked this often to complete a report; then the owner decides.
const ASKS: usize = 2;

/// What is missing in the form of a reviewer's or tester's report. What it
/// found is not judged here.
fn incomplete(status: &str, note: &str) -> Option<&'static str> {
    let found = || note.lines().filter(|l| blocking(l));
    match status {
        "revisi" if found().next().is_none() => Some("Tidak ada baris BLOCKING"),
        "revisi" if found().any(|l| evidence(l).is_none()) => Some("Baris BLOCKING tidak lengkap"),
        // One that passes and blocks at once contradicts itself: that is the owner's (decide).
        "selesai" if found().next().is_none() && !failed_check(note) && !passed_check(note) => Some("Tidak ada baris PASS"),
        _ => None,
    }
}

/// The verifier still knows what it saw: it is asked to complete its report in
/// the same turn, instead of a stop for the owner. The rule, the line for the
/// card and the answer to the report.
pub(super) fn ask_complete(c: &Card, session: &str, status: &str, note: &str) -> Option<(&'static str, String, String)> {
    let why = incomplete(status, note)?;
    let line = format!("Laporan sesi {session} diminta dilengkapi: {why}.");
    if c.notes.iter().filter(|n| n.starts_with(&format!("Laporan sesi {session} diminta dilengkapi"))).count() >= ASKS {
        return None;
    }
    Some((why, line, kanban::say(
        format!("Belum diterima: {why}. Jangan memeriksa ulang; lapor lagi sekarang dengan yang sudah kamu lihat. Untuk revisi, tiap hambatan satu baris dengan tujuh bagian: BLOCKING | lokasi | cacat | bukti | syarat | harapan | cara uji ulang. Untuk selesai: PASS | pemeriksaan | hasil pengamatan. Catatan yang bukan hambatan memakai NON_BLOCKING."),
        format!("Not accepted yet: {why}. Do not check again; report again now with what you already saw. For revisi, one line per blocker with seven parts: BLOCKING | location | defect | evidence | requirement | expected | recheck. For selesai: PASS | check | observed result. Notes that block nothing use NON_BLOCKING."),
    )))
}

pub(super) fn correction(c: &Card, s: &Orchestration, note: &str) -> Result<String, &'static str> {
    let mut actionable = Vec::new();
    let mut unique = HashSet::new();
    for line in note.lines().filter(|line| blocking(line)) {
        let key = evidence(line).ok_or("Temuan tidak lengkap. Periksa bukti dan cara uji ulang.")?;
        let seen = c.rejections.iter().filter_map(|r| c.notes.get(r.note))
            .chain(std::iter::once(&c.findings))
            .any(|old| old.lines().filter_map(evidence).any(|prior| prior == key));
        if !seen && unique.insert(key) {
            actionable.push(line);
        }
    }
    if actionable.is_empty() {
        return Err("Tidak ada bukti BLOCKING baru. Pemilik perlu memeriksa temuan.");
    }
    // Keep the configured QA allowance, without stacking review, QA and conflict loops.
    if rework_spent(c, s) {
        return Err("Batas perbaikan otomatis kartu tercapai. Periksa bukti terakhir.");
    }
    Ok(actionable.join("\n"))
}

pub(super) fn rework_spent(c: &Card, s: &Orchestration) -> bool {
    c.revisions.saturating_add(c.qa_fails).saturating_add(c.merge_conflicts) >= revisions_allowed(c).max(s.qa.max_fails)
}

/// Bind the active verifier to the issue and approved inputs. Other cards,
/// activity notes and phone revisions must not invalidate the assignment.
pub(super) fn context(root: &Path, p: &Pipeline, c: &Card) -> Result<String, String> {
    use sha2::{Digest, Sha256};
    let mut hash = Sha256::new();
    hash.update(json!([c.id, c.title, c.body, c.criteria, c.deps, c.labels,
        p.prd.round, p.prd.status, p.alur.round, p.alur.status, p.ui.round, p.ui.status, p.ui.target]).to_string());
    for x in chain::earlier(p, c).chain(p.cards.iter().filter(|x| c.qa_with.contains(&x.id))) {
        hash.update(json!([x.id, x.title, x.body, x.criteria]).to_string());
    }
    let dir = spec::folder(root, &p.name)?;
    for doc in [brief_doc(p), "USER_FLOW.md", "DECISIONS.md"] {
        if (doc == "USER_FLOW.md" && p.alur.status == "dilewati") || (doc == "DECISIONS.md" && p.existing) {
            continue;
        }
        match std::fs::read(dir.join(doc)) {
            Ok(bytes) => {
                hash.update(doc);
                hash.update(Sha256::digest(bytes));
            }
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
            Err(e) => return Err(format!("{doc}: {e}")),
        }
    }
    Ok(format!("{:x}", hash.finalize()))
}

/// A non-empty return is a reason for owner intervention. Empty snapshots are
/// supported outside Git. A previously recorded revision must never disappear.
pub(super) fn stale(root: &Path, p: &Pipeline, s: &Orchestration, c: &Card, qa: bool) -> Option<String> {
    if !c.verification_context.is_empty() && context(root, p, c).as_ref() != Ok(&c.verification_context) {
        return Some("Kriteria atau dokumen blueprint berubah. Verifikasi ulang.".into());
    }
    let expected = if qa { &c.qa_revision } else { &c.review_revision };
    let (head, tree) = match branches::current(root, s, p, c, qa) {
        Ok(pair) => pair,
        Err(e) => return Some(format!("Revisi tidak dapat diperiksa: {e}")),
    };
    if *expected != head || (!c.verification_tree.is_empty() && c.verification_tree != tree) {
        return Some(format!("Revisi berubah selama verifikasi ({expected} → {head}). Periksa perubahan lokal dan verifikasi ulang."));
    }
    None
}

pub(super) fn permanent(note: &str) -> bool {
    let lower = normalized(note);
    ["requirement", "environment", "ambiguous requirement", "missing dependency", "invalid configuration",
     "perlu klarifikasi", "konfigurasi tidak valid"].iter().any(|tag| lower.starts_with(tag))
}

pub(super) fn transient(note: &str) -> bool {
    let lower = normalized(note);
    ["transient", "rate limit", "429", "service unavailable", "temporary network"].iter().any(|tag| lower.starts_with(tag))
}

pub(super) fn rejected(c: &Card, tree: &str) -> bool {
    !tree.is_empty() && c.rejections.iter().any(|r| !r.resolved && r.tree == tree)
}

/// The reviewer's findings go to the worker: every blocker, or the whole report when none is written as one.
fn send_back(p: &mut Pipeline, id: &str, next: Next, note: &str) -> (Next, String) {
    if !reserve_recovery(p, id) {
        return (Next::Status("terblokir"), format!("Batas pemulihan kartu tercapai.\n{note}"));
    }
    let c = p.cards.iter_mut().find(|c| c.id == id).unwrap();
    c.rejections.push(Rejection { source: c.status.clone(), note: c.notes.len(), tree: c.verification_tree.clone(), resolved: false });
    c.notes.push(note.into());
    let lines: Vec<&str> = note.lines().filter(|l| blocking(l)).collect();
    (next, if lines.is_empty() { note.into() } else { lines.join("\n") })
}

/// Called under store::LOCK after role checks, before any new session or merge.
pub(super) fn decide(root: &Path, p: &mut Pipeline, s: &Orchestration, id: &str, next: Next, status: &str, note: &str) -> (Next, String) {
    let c = p.cards.iter().find(|c| c.id == id).unwrap();
    let verifier = matches!(c.status.as_str(), "qa" | "review");
    let block = |why: &str| (Next::Status("terblokir"), format!("{why}\n{note}"));
    // No card waits for the owner: what would stop it is worked on, as often as
    // is allowed, and then its best result is used (versions.rs).
    let alone = versions::alone(s) && !c.approved && !c.settled;
    if status == "selesai" {
        let failed = failed_check(note) || note.lines().any(blocking);
        if alone && failed && verifier && c.status == "review" && c.revisions < revisions_allowed(c) {
            return send_back(p, id, Next::Revise, note);
        }
        if alone && failed && !verifier && c.retries < MAX_RETRIES && reserve_recovery(p, id) {
            return (Next::Retry, note.into());
        }
        let c = p.cards.iter().find(|c| c.id == id).unwrap();
        if note.lines().any(blocking) {
            return block("Laporan selesai masih memuat BLOCKING.");
        }
        if failed_check(note) {
            return block("Pemeriksaan gagal. Periksa bukti sebelum melanjutkan.");
        }
        if verifier && !passed_check(note) {
            return block("Hasil verifikasi belum lengkap. Periksa bukti.");
        }
        // The worker was asked once; the reviewer runs the tests then.
        if !verifier && matches!(next, Next::Passed | Next::AiReview) && s.tests_required && !passed_check(note) && !alone {
            return (Next::Status("review"), format!("Hasil tes wajib belum dilaporkan. Periksa sebelum menyetujui.\n{note}"));
        }
        if !verifier && !alone && c.rejections.iter().any(|r| !r.resolved && !r.tree.is_empty()) {
            match branches::current(root, s, p, c, false) {
                Ok((_, tree)) if rejected(c, &tree) => return block("Isi pekerjaan sama dengan versi yang ditolak. Periksa temuan."),
                Ok((_, tree)) if !tree.is_empty() => {}
                _ => return block("Perubahan setelah penolakan tidak dapat diverifikasi."),
            }
        }
        if verifier {
            let c = p.cards.iter_mut().find(|c| c.id == id).unwrap();
            for r in &mut c.rejections {
                if r.source == c.status { r.resolved = true; }
            }
            if c.status == "review" {
                c.findings.clear();
                c.reviewed.clear();
            }
        }
        return (next, note.into());
    }
    if status == "revisi" {
        if !matches!(next, Next::Revise | Next::QaFail) {
            return block("Batas revisi atau QA tercapai. Periksa temuan.");
        }
        if alone && next == Next::Revise { return send_back(p, id, next, note); }
        let extra = match correction(c, s, note) {
            Ok(extra) => extra,
            Err(why) => return block(why),
        };
        if !reserve_recovery(p, id) { return block("Batas pemulihan kartu tercapai."); }
        let c = p.cards.iter_mut().find(|c| c.id == id).unwrap();
        c.rejections.push(Rejection { source: c.status.clone(), note: c.notes.len(), tree: c.verification_tree.clone(), resolved: false });
        c.notes.push(note.into());
        return (next, extra);
    }
    if next == Next::Retry && alone {
        if !reserve_recovery(p, id) { return block("Batas pemulihan kartu tercapai."); }
    } else if next == Next::Retry {
        if permanent(note) {
            return block("Perlu keputusan atau perbaikan lingkungan dari pemilik.");
        }
        let mut fields = note.splitn(4, '|').map(str::trim);
        if !fields.next().is_some_and(|tag| tag.eq_ignore_ascii_case("IMPLEMENTATION"))
            || !(0..3).all(|_| fields.next().is_some_and(|field| !field.is_empty())) {
            return block(if note.lines().any(permanent) { "Perlu keputusan atau perbaikan lingkungan dari pemilik." }
                else { "Tidak ada strategi perbaikan dan pemeriksaan baru. Periksa penyebab hambatan." });
        }
        if !reserve_recovery(p, id) { return block("Batas pemulihan kartu tercapai."); }
    }
    (next, note.into())
}
