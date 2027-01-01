//! A card's results, kept the way a person keeps drafts: the first one and up
//! to three revisions, each a commit of its branch. The review picks the one
//! that is used, also an older one, and a revision goes on from the best so
//! far. What is still open in it is noted on the card (`Card::left`) and holds
//! nothing up.
//!
//! In dark factory (`alone`) no card waits for the owner: where an agent would
//! stop, the best result that passes the tests is used (`instead`). A card
//! stops only when there is none.

use super::*;
use crate::domains::security as scanner;
use crate::domains::workspace::worktrees::{self, git, git_ok};

/// What an agent says about the version it reports on (kanban_lapor).
#[derive(Serialize, Deserialize, Clone, Default, Debug)]
#[serde(default)]
pub struct Told {
    /// The version to use (selesai) or to go on from (revisi), by a reviewer.
    pub version: Option<usize>,
    pub met: Option<u32>,
    pub open: Vec<String>,
    pub why: String,
    /// Criteria the owner's change takes the place of, by a reviewer (asks.rs).
    pub replaced: Vec<String>,
}

const LINE: usize = 240;

impl Told {
    pub(super) fn read(a: &Value) -> Told {
        let number = |key: &str| a[key].as_u64();
        let open = strings(&a["kurang"]).iter().map(|t| short(t)).filter(|t| !t.is_empty()).take(12).collect();
        Told {
            version: number("versi").map(|n| n as usize),
            met: number("terpenuhi").map(|n| n.min(999) as u32),
            open,
            why: a["alasan_versi"].as_str().unwrap_or_default().trim().chars().take(600).collect(),
            replaced: strings(&a["diganti"]),
        }
    }
}

fn short(text: &str) -> String {
    sessions::short(text.trim().lines().next().unwrap_or_default(), LINE)
}

/// No card waits for the owner: an AI reviewer decides (dark factory).
pub(super) fn alone(s: &Orchestration) -> bool {
    ai_reviews(s)
}

/// The criteria one review is about: the card's, and those of the cards before it in its chain.
fn criteria(p: &Pipeline, c: &Card) -> u32 {
    (c.wanted().len() + chain::earlier(p, c).map(|x| x.wanted().len()).sum::<usize>()) as u32
}

pub(super) fn name(i: usize, english: bool) -> String {
    match (i, english) {
        (0, true) => "the first result".into(),
        (0, false) => "hasil awal".into(),
        (n, true) => format!("revision {n}"),
        (n, false) => format!("revisi {n}"),
    }
}

/// A commit git must not clean up, also once the branch has moved off it.
fn hold(root: &Path, branch: &str, commit: &str) {
    let at = format!("refs/jarwo/{branch}/{}", commit.get(..12).unwrap_or(commit));
    if let Err(e) = git(root, &["update-ref", &at, commit], 15) {
        tracing::warn!(%e, %branch, "versions: commit not held");
    }
}

/// The worker reported a result: the commit it is at is a version.
/// Only on branches of its own: a shared folder has no versions to go back to.
pub(super) fn keep(root: &Path, p: &mut Pipeline, s: &Orchestration, id: &str, note: &str, tested: bool, told: &Told) {
    let Some(c) = p.cards.iter().find(|c| c.id == id) else { return };
    if !branches::active(root, s) { return; }
    let Ok((commit, _)) = branches::current(root, s, p, c, false) else { return };
    if commit.is_empty() { return; }
    let of = criteria(p, c);
    hold(root, &branches::issue_branch(c), &commit);
    let tests = if convergence::failed_check(note) { "failed" } else if tested || convergence::passed_check(note) { "passed" } else { "" };
    let c = p.cards.iter_mut().find(|c| c.id == id).unwrap();
    // The version was chosen already: this is the same one with the dev branch in it.
    if c.approved || c.settled {
        if let Some(v) = c.pick.and_then(|i| c.versions.get_mut(i)) {
            v.commit = commit;
            v.tests = tests.into();
        }
        return;
    }
    c.pick = None;
    c.pick_why.clear();
    let from = c.base.take().or(c.versions.len().checked_sub(1));
    let now = Version { commit, at: crate::helpers::time::now_ms(), text: short(note), met: told.met.map(|n| n.min(of)), of, tests: tests.into(), from, open: told.open.clone(), reviewed: false };
    match c.versions.last_mut().filter(|v| v.commit == now.commit) {
        Some(same) => { if !now.tests.is_empty() { same.tests = now.tests; } }
        None => c.versions.push(now),
    }
}

/// A card from before versions were kept: its work as it is now is the first.
pub(super) fn ensure(root: &Path, p: &mut Pipeline, s: &Orchestration, id: &str) {
    let note = p.cards.iter().find(|c| c.id == id).filter(|c| c.versions.is_empty()).map(|c| c.notes.last().cloned().unwrap_or_default());
    if let Some(note) = note {
        keep(root, p, s, id, &note, false, &Told::default());
    }
}

/// The version a reviewer names must be there, and pass its tests to be used.
pub(super) fn refuse(c: &Card, status: &str, told: &Told) -> Result<(), String> {
    let Some(i) = told.version.filter(|_| !c.versions.is_empty()) else { return Ok(()) };
    match c.versions.get(i) {
        None => Err(format!("versi: 0 sampai {}", c.versions.len() - 1)),
        Some(v) if status == "selesai" && v.tests == "failed" => Err("Versi itu tidak lulus tes. Pilih versi lain.".into()),
        _ => Ok(()),
    }
}

/// The part of a finding a person reads: what is wrong.
pub(super) fn defects(note: &str) -> Vec<String> {
    note.lines().filter(|l| convergence::blocking(l)).filter_map(|l| {
        let parts: Vec<&str> = l.split('|').map(str::trim).collect();
        parts.get(2).or(parts.get(1)).map(|t| short(t)).filter(|t| !t.is_empty())
    }).collect()
}

/// The reviewer's verdict on the version it looked at, and the one it names.
pub(super) fn judged(p: &mut Pipeline, id: &str, status: &str, note: &str, told: &Told) {
    let Some(c) = p.cards.iter().find(|c| c.id == id) else { return };
    let Some(i) = c.versions.iter().position(|v| v.commit == c.review_revision).or(c.versions.len().checked_sub(1)) else { return };
    let found = defects(note);
    if let Some(c) = p.cards.iter_mut().find(|c| c.id == id) { asks::replaced(c, &told.replaced); }
    let of = criteria(p, p.cards.iter().find(|c| c.id == id).unwrap());
    let c = p.cards.iter_mut().find(|c| c.id == id).unwrap();
    let pick = told.version.filter(|n| *n < c.versions.len()).or((status == "selesai").then_some(i));
    let v = &mut c.versions[i];
    let mut open = told.open.clone();
    // The worker's own choice on a card that needed one stays in the list.
    if open.is_empty() || c.decision { open.splice(0..0, std::mem::take(&mut v.open)); }
    open.extend(found);
    let mut seen = HashSet::new();
    open.retain(|t| seen.insert(t.to_lowercase()));
    v.of = of;
    // A number is only kept when somebody counted.
    v.met = told.met.map(|n| n.min(of)).or((status == "selesai" && pick == Some(i) && open.is_empty()).then_some(of));
    v.open = open;
    v.reviewed = true;
    if v.tests.is_empty() && convergence::passed_check(note) && !convergence::failed_check(note) { v.tests = "passed".into(); }
    c.pick = pick;
    c.pick_why = told.why.clone();
    c.reasons.extend(note.lines().filter(|l| l.contains("TEST_CHANGE")).map(|l| sessions::short(l.trim(), LINE)));
}

/// Most criteria met, then least left open, then the latest.
fn best(c: &Card, ok: impl Fn(usize, &Version) -> bool) -> Option<usize> {
    c.versions.iter().enumerate().filter(|(i, v)| ok(*i, v))
        .max_by_key(|(i, v)| (v.met.unwrap_or(0), std::cmp::Reverse(v.open.len()), *i)).map(|(i, _)| i)
}

/// The card's folder and branch at this version. What was there stays in git
/// (`hold`): its last commit, and what was not committed as a stash of its own.
fn go_to(root: &Path, s: &Orchestration, p: &Pipeline, c: &Card, i: usize) -> Result<(), String> {
    let commit = &c.versions.get(i).ok_or("Versi itu tidak ada.")?.commit;
    let dir = branches::card_dir(root, s, p, c)?;
    let (head, tree) = branches::snapshot(&dir)?;
    if head == *commit { return Ok(()); }
    if let Some(busy) = worktrees::rebasing(&dir) { return Err(format!("{busy} masih di tengah rebase.")); }
    let branch = branches::issue_branch(c);
    hold(root, &branch, &head);
    if tree.starts_with("dirty-") {
        let left = git(&dir, &["stash", "create"], 60)?;
        if !left.trim().is_empty() { hold(root, &branch, left.trim()); }
    }
    git(&dir, &["reset", "--hard", "--quiet", commit], 60).map(drop)
}

/// This version is the one that is merged.
pub(super) fn choose(root: &Path, p: &mut Pipeline, s: &Orchestration, id: &str, i: usize) -> Result<(), String> {
    let c = p.cards.iter().find(|c| c.id == id).ok_or("kartu tidak ditemukan")?;
    go_to(root, s, p, c, i)?;
    let commit = c.versions[i].commit.clone();
    let tree = git(root, &["rev-parse", &format!("{commit}^{{tree}}")], 15)?.trim().to_string();
    let c = p.cards.iter_mut().find(|c| c.id == id).unwrap();
    c.pick = Some(i);
    (c.review_revision, c.verification_tree) = (commit, tree);
    Ok(())
}

/// The next revision goes on from the version the reviewer named, else the best.
pub(super) fn go_on_from(root: &Path, p: &mut Pipeline, s: &Orchestration, id: &str) {
    let Some(c) = p.cards.iter().find(|c| c.id == id).filter(|c| !c.versions.is_empty()) else { return };
    // What is merged already is where a fix after QA begins.
    let first = c.used.unwrap_or(0);
    let Some(i) = c.pick.filter(|i| *i >= first).or_else(|| best(c, |i, v| i >= first && v.tests != "failed")) else { return };
    let gone = go_to(root, s, p, c, i);
    let last = c.versions.len() - 1;
    let c = p.cards.iter_mut().find(|c| c.id == id).unwrap();
    match gone {
        Ok(()) => c.base = Some(i),
        Err(e) => {
            c.base = Some(last);
            c.notes.push(format!("Tidak bisa kembali ke {} ({e}); dilanjutkan dari hasil terakhir.", name(i, false)));
        }
    }
}

/// What the worker of a revision is told about the folder it finds.
pub(super) fn base_rule(c: &Card, english: bool) -> String {
    let Some(i) = c.base.filter(|i| i + 1 < c.versions.len()) else { return String::new() };
    let v = &c.versions[i];
    let (what, commit) = (name(i, english), v.commit.get(..9).unwrap_or(&v.commit));
    if english {
        format!(" The folder and the branch now hold {what} (commit {commit}), the best result so far: go on from it. The later attempts were put aside; do not bring them back.")
    } else {
        format!(" Folder dan branch sekarang berisi {what} (commit {commit}), hasil terbaik sejauh ini: lanjutkan dari situ. Percobaan sesudahnya disimpan; jangan dikembalikan.")
    }
}

/// What the worker adds to its report, and in dark factory: nobody answers questions.
pub(super) fn work_rule(s: &Orchestration, english: bool) -> String {
    let mut out = if english {
        " When you report selesai, also fill terpenuhi (how many acceptance criteria are met) and kurang (a short line for each thing still open, also what cannot run on this PC; empty when nothing is)."
    } else {
        " Saat lapor selesai, isi juga terpenuhi (berapa kriteria penerimaan yang terpenuhi) dan kurang (satu baris pendek untuk tiap hal yang belum beres, juga yang tidak bisa dijalankan di PC ini; kosongkan bila tidak ada)."
    }.to_string();
    if alone(s) {
        out += if english {
            " Nobody is there to answer questions: where something is unclear or missing, take the most sensible way yourself, note it in kurang and finish the rest. Report terblokir only when no useful result is possible at all."
        } else {
            " Tidak ada yang menjawab pertanyaan: bila ada yang kurang jelas atau tidak tersedia, ambil jalan yang paling masuk akal, catat di kurang, dan selesaikan sisanya. Lapor terblokir hanya bila sama sekali tidak ada hasil yang berguna."
        };
    }
    out
}

/// What the reviewer decides: the version to use, or to go on from.
pub(super) fn review_rule(p: &Pipeline, c: &Card, english: bool) -> String {
    if c.versions.is_empty() { return String::new(); }
    let (last, of) = (c.versions.len() - 1, criteria(p, c));
    let left = revisions_allowed(c).saturating_sub(c.revisions);
    let mut out = if english {
        format!("\nFill terpenuhi with how many of the {of} criteria this version meets, and kurang with a short line for each thing still open. What cannot run on this PC (a device, an account, a paid service) goes in kurang; it is no reason for revisi or terblokir.")
    } else {
        format!("\nIsi terpenuhi dengan berapa dari {of} kriteria yang dipenuhi versi ini, dan kurang dengan satu baris pendek untuk tiap hal yang belum beres. Yang tidak bisa dijalankan di PC ini (perangkat, akun, layanan berbayar) masuk kurang; itu bukan alasan revisi atau terblokir.")
    };
    out += asks::review_rule(c, english);
    if last > 0 {
        out += if english { "\nThe versions of this work:" } else { "\nVersi pekerjaan ini:" };
        for (i, v) in c.versions.iter().enumerate() {
            let met = v.met.map_or(String::new(), |n| if english { format!(", {n} of {} criteria", v.of) } else { format!(", {n} dari {} kriteria", v.of) });
            let open = if v.open.is_empty() { String::new() } else { format!(": {}", v.open.join("; ")) };
            out += &format!("\nversi {i} = {}, commit {}{met}{open}", name(i, english), v.commit.get(..9).unwrap_or(&v.commit));
        }
        out += &if english {
            format!("\nYou look at versi {last}, which is in this folder. Compare it with the others: when an older one is better, that one is used.")
        } else {
            format!("\nKamu memeriksa versi {last}, yang ada di folder ini. Bandingkan dengan yang lain: bila yang lama lebih baik, yang itu yang dipakai.")
        };
    }
    out += &match (left, english) {
        (0, true) => "\nThis was the last revision, so revisi is no longer possible. Choose the best version that passes the tests: selesai with versi, one or two sentences why in alasan_versi, and what is still open in it in kurang. An open criterion does not hold the card up now.".to_string(),
        (0, false) => "\nIni revisi terakhir, jadi revisi tidak bisa lagi. Pilih versi terbaik yang lulus tes: selesai dengan versi, satu atau dua kalimat alasannya di alasan_versi, dan yang belum beres di kurang. Kriteria yang belum terpenuhi sekarang tidak menahan kartu.".to_string(),
        (n, true) => format!("\nWith selesai give versi, the version to use, and one or two sentences why in alasan_versi. With revisi give versi, the version the worker goes on from (the best one, not always the last). Revisions left: {n}."),
        (n, false) => format!("\nDengan selesai isi versi, yaitu versi yang dipakai, dan satu atau dua kalimat alasannya di alasan_versi. Dengan revisi isi versi, yaitu versi yang dilanjutkan pekerja (yang terbaik, tidak selalu yang terakhir). Sisa revisi: {n}."),
    };
    out
}

/// In dark factory a worker's report that would only stop the card is answered
/// once, while the worker is here. The line for the card, and the answer.
pub(super) fn hold_worker(root: &Path, s: &Orchestration, p: &Pipeline, c: &Card, status: &str, note: &str) -> Option<(String, String)> {
    if !alone(s) || c.approved || c.settled { return None; }
    let told = |line: String, id: &str, en: &str| (!c.notes.contains(&line)).then(|| (line, say(id.into(), en.into())));
    let round = c.work_attempts;
    if status == "terblokir" {
        if convergence::transient(note) { return None; }
        return told("Laporan terblokir dikembalikan: agen diminta memilih sendiri dan mencatat yang kurang.".into(),
            "Belum dicatat: kartu ini tidak menunggu pemilik. Ambil jalan yang paling masuk akal untuk yang belum jelas atau tidak tersedia, selesaikan yang bisa, commit, lalu lapor selesai dengan kurang berisi pilihanmu dan yang belum beres. Lapor terblokir lagi hanya bila memang tidak ada hasil yang berguna atau tesnya tidak bisa lulus.",
            "Not recorded yet: this card does not wait for the owner. Take the most sensible way where something is unclear or missing, finish what can be done, commit, then report selesai with your choices and what is open in kurang. Report terblokir again only when there is no useful result at all or the tests cannot pass.");
    }
    if status != "selesai" { return None; }
    if convergence::failed_check(note) || note.lines().any(convergence::blocking) {
        return told(format!("Laporan selesai dengan tes yang gagal dikembalikan ke pekerja ({round})."),
            "Belum diterima: laporanmu menyebut tes yang gagal. Perbaiki, commit, lalu lapor selesai lagi dengan PASS | perintah | hasil. Yang tidak bisa dijalankan di PC ini ditulis di kurang, bukan sebagai FAIL.",
            "Not accepted yet: your report names a failing test. Fix it, commit, then report selesai again with PASS | command | result. What cannot run on this PC goes in kurang, not as FAIL.");
    }
    if s.tests_required && !convergence::passed_check(note) {
        return told(format!("Pekerja diminta menyebut hasil tesnya ({round})."),
            "Belum diterima: hasil tesnya belum disebut. Jalankan tes untuk yang kamu ubah bila belum, lalu lapor selesai lagi dengan PASS | perintah | hasil.",
            "Not accepted yet: the result of the tests is missing. Run the tests for what you changed if you have not, then report selesai again with PASS | command | result.");
    }
    if branches::active(root, s) && branches::current(root, s, p, c, false).is_ok_and(|(_, tree)| tree.starts_with("dirty-")) {
        return told(format!("Pekerja diminta meng-commit perubahannya ({round})."),
            "Belum diterima: masih ada perubahan yang belum di-commit. Commit yang termasuk pekerjaanmu, hapus atau abaikan file sisa, lalu lapor selesai lagi.",
            "Not accepted yet: there are changes that are not committed. Commit what belongs to your work, delete or ignore leftover files, then report selesai again.");
    }
    None
}

/// The same for a reviewer: it asks for another revision when none is left, or
/// stops on something that cannot be checked here.
pub(super) fn hold_reviewer(s: &Orchestration, c: &Card, status: &str, note: &str) -> Option<(String, String)> {
    if !alone(s) || c.versions.is_empty() { return None; }
    let spent = status == "revisi" && c.revisions >= revisions_allowed(c);
    if !spent && (status != "terblokir" || convergence::transient(note)) { return None; }
    let line = format!("Reviewer {} diminta memilih versi.", c.reviewer);
    if c.notes.contains(&line) { return None; }
    let reply = if spent {
        say("Belum diterima: revisinya sudah habis. Pilih versi terbaik yang lulus tes: lapor selesai dengan versi, alasan_versi, kurang, dan PASS | pemeriksaan | hasil.".into(),
            "Not accepted yet: no revision is left. Choose the best version that passes the tests: report selesai with versi, alasan_versi, kurang, and PASS | check | result.".into())
    } else {
        say("Belum diterima: kartu ini tidak menunggu pemilik. Putuskan dari yang bisa diperiksa di sini: selesai dengan versi, atau revisi dengan BLOCKING. Yang tidak bisa diperiksa di PC ini ditulis di kurang.".into(),
            "Not accepted yet: this card does not wait for the owner. Decide from what can be checked here: selesai with versi, or revisi with BLOCKING. What cannot be checked on this PC goes in kurang.".into())
    };
    Some((line, reply))
}

/// A test or a rule was changed and no reviewer said why it is right: the
/// worker puts it back, while a revision is left. What it is told.
pub(super) fn take_back(root: &Path, p: &mut Pipeline, s: &Orchestration, id: &str, c: &Card) -> Option<String> {
    if !alone(s) || c.landing || c.revisions >= revisions_allowed(c) { return None; }
    let file = test_edits::unexplained(&test_edits::of(root, s, p, c), &c.reasons.join("\n"))?;
    reserve_recovery(p, id).then(|| say(
        format!("BLOCKING | {file} | tes atau aturan proyek diubah tanpa alasan | reviewer tidak menemukan alasannya | pekerjaan tidak boleh melemahkan yang menilainya | kembalikan seperti semula dan perbaiki kodenya | jalankan tes itu lagi"),
        format!("BLOCKING | {file} | a test or project rule was changed without a reason | the reviewer found none | work may not weaken what judges it | put it back as it was and fix the code instead | run that test again"),
    ))
}

/// Why this version may not be merged without the owner.
fn usable(root: &Path, s: &Orchestration, p: &Pipeline, c: &Card, v: &Version, reasons: &str) -> Result<(), String> {
    if v.tests == "failed" || git_ok(root, &["cat-file", "-t", &v.commit]).as_deref().map(str::trim) != Some("commit") {
        return Err("tidak lulus tes".into());
    }
    if test_gate::on(root) {
        if !test_gate::passed(root, &p.name, &c.id, &v.commit) { return Err("belum lulus tes Jarwo".into()); }
    } else if s.tests_required && v.tests != "passed" {
        return Err("hasil tesnya tidak diketahui".into());
    }
    match test_edits::between(root, &branches::dev_branch(p), &v.commit, false)? {
        Some(edits) => test_edits::objection(&edits, Some(reasons), true).map_or(Ok(()), Err),
        None => Ok(()),
    }
}

/// A card would stop here (`why`). In dark factory its best result that passes
/// the tests is used instead, and what is open is noted. None: it does stop.
pub(super) fn instead(root: &Path, p: &mut Pipeline, s: &Orchestration, id: &str, why: &str) -> Option<Option<String>> {
    if !alone(s) || !matches!(scanner::mode(), Ok(scanner::Mode::Off | scanner::Mode::Advisory)) { return None; }
    let c = p.cards.iter().find(|c| c.id == id)?;
    if c.landing || !matches!(c.status.as_str(), "dikerjakan" | "review" | "qa") { return None; }
    if c.status == "qa" { return Some(finish(root, p, s, id, why)); }
    if !branches::active(root, s) { return None; }
    let (first, reasons) = (c.used.map_or(0, |u| u + 1), c.reasons.join("\n"));
    let ok = |i: usize, v: &Version| i >= first && usable(root, s, p, c, v, &reasons).is_ok();
    let found = c.pick.filter(|i| c.versions.get(*i).is_some_and(|v| ok(*i, v))).or_else(|| best(c, ok));
    let Some(i) = found else { return c.used.is_some().then(|| finish(root, p, s, id, why)) };
    if let Err(e) = choose(root, p, s, id, i) {
        p.log(format!("{id}: {} tidak bisa dipakai: {e}", name(i, false)));
        return None;
    }
    let c = p.cards.iter_mut().find(|c| c.id == id).unwrap();
    c.landing = true;
    c.status = "review".into();
    c.reviewer.clear();
    c.ai_waiting = false;
    c.notes.push(format!("{}\nDipakai {}, hasil terbaik yang lulus tes.", why.trim(), name(i, false)));
    if !c.versions[i].reviewed {
        c.versions[i].open.push("Belum diperiksa reviewer.".into());
    }
    p.log(format!("{id}: dipakai {}, hasil terbaik yang lulus tes", name(i, false)));
    let tell = advance(root, p, s, id, Next::Passed, "");
    p.cards.iter_mut().find(|c| c.id == id).unwrap().landing = false;
    Some(tell)
}

/// Its work is in the dev branch already, and QA cannot bring it further: done,
/// with what QA found noted.
fn finish(root: &Path, p: &mut Pipeline, s: &Orchestration, id: &str, why: &str) -> Option<String> {
    let c = p.cards.iter_mut().find(|c| c.id == id)?;
    let mut open = defects(why);
    if open.is_empty() { open = defects(&c.findings); }
    if open.is_empty() { open.push(format!("QA belum selesai: {}", short(why))); }
    note_left(c, open);
    (c.settled, c.base) = (false, None);
    advance(root, p, s, id, Next::Status("selesai"), why);
    package::settle_qa(p, id, None);
    None
}

fn note_left(c: &mut Card, open: Vec<String>) {
    for text in open {
        if !c.left.iter().any(|x| x.text.eq_ignore_ascii_case(&text)) {
            c.left.push(Left { text, state: String::new() });
        }
    }
}

/// The card's branch is in the dev branch: which version that is, and what is open in it.
pub(super) fn landed(c: &mut Card, more: Vec<String>) {
    c.settled = false;
    c.base = None;
    let Some(i) = c.pick.filter(|i| *i < c.versions.len()).or(c.versions.len().checked_sub(1)) else { return };
    c.used = Some(i);
    let mut open = c.versions[i].open.clone();
    if c.decision && open.is_empty() { open.push("Agen memilih sendiri; kamu belum melihatnya.".into()); }
    open.extend(more);
    note_left(c, open);
}

/// The owner begins the card anew: what was tried before is not carried along.
pub(super) fn forget(c: &mut Card) {
    c.versions.clear();
    c.left.retain(|x| !x.state.is_empty());
    (c.pick, c.used, c.base, c.settled) = (None, None, None, false);
    c.pick_why.clear();
    c.reasons.clear();
    c.asked.clear();
}

// ── The owner's side ────────────────────────────────────────────────────────

/// The owner decides in Review: this version is merged, and the card is done.
pub fn card_use(root: &Path, name: &str, id: &str, version: usize) -> Result<Value, String> {
    let s = orchestration(root);
    edit(root, name, |p| {
        let c = p.cards.iter().find(|c| c.id == id).ok_or("kartu tidak ditemukan")?;
        if !matches!(c.status.as_str(), "review" | "terblokir") {
            return Err("Versi dipilih saat kartu di Tinjau atau Terblokir.".into());
        }
        chain::refuse(p, c)?;
        refuse(c, "selesai", &Told { version: Some(version), ..Default::default() })?;
        choose(root, p, &s, id, version)?;
        let c = p.cards.iter_mut().find(|c| c.id == id).unwrap();
        c.updated = crate::helpers::time::now_ms();
        c.notes.push(format!("Pemilik memilih {}.", self::name(version, false)));
        Ok(())
    })?;
    card_move(root, name, id, "selesai", "")
}

/// The owner's change goes on from this version.
pub(super) fn start_from(root: &Path, p: &mut Pipeline, s: &Orchestration, id: &str, version: usize) -> Result<(), String> {
    let c = p.cards.iter().find(|c| c.id == id).ok_or("kartu tidak ditemukan")?;
    go_to(root, s, p, c, version)?;
    p.cards.iter_mut().find(|c| c.id == id).unwrap().base = Some(version);
    Ok(())
}

/// What a version changed against the dev branch, as a diff.
pub fn version_diff(root: &Path, name: &str, id: &str, version: usize) -> Result<Value, String> {
    const MOST: usize = 400_000;
    let p = {
        let _guard = LOCK.lock().unwrap();
        load(root, name)?
    };
    let c = p.cards.iter().find(|c| c.id == id).ok_or("kartu tidak ditemukan")?;
    let commit = &c.versions.get(version).ok_or("Versi itu tidak ada.")?.commit;
    let text = git(root, &["diff", "--no-color", &format!("{}...{commit}", branches::dev_branch(&p))], 30)?;
    let cut: String = text.chars().take(MOST).collect();
    Ok(json!({ "text": cut, "cut": cut.len() < text.len() }))
}

/// What is still open on done cards: made into tasks, or accepted as it is.
/// `id` empty: everything on the board; else the line `at` of that card.
pub fn left(root: &Path, name: &str, action: &str, id: &str, at: usize) -> Result<Value, String> {
    if !matches!(action, "task" | "accept") { return Err("aksi: task atau accept".into()); }
    let made = edit(root, name, |p| {
        // A batch of their own: the finished cards of their module stay finished (package.rs).
        let batch = p.cards.iter().map(|c| c.batch).max().unwrap_or(0) + 1;
        let now = crate::helpers::time::now_ms();
        let mut made = Vec::new();
        for c in p.cards.iter_mut().filter(|c| id.is_empty() || c.id == id) {
            let from = (c.id.clone(), c.title.clone(), c.module.clone(), c.files.clone());
            for (i, x) in c.left.iter_mut().enumerate().filter(|(i, x)| x.state.is_empty() && (id.is_empty() || *i == at)) {
                let _ = i;
                x.state = if action == "task" { "task" } else { "ok" }.into();
                if action == "task" {
                    made.push(Card {
                        title: sessions::short(&x.text, 80),
                        body: say(format!("Lanjutan dari {} ({}), yang sudah selesai dan digabung: {}", from.0, from.1, x.text), format!("Follows {} ({}), which is done and merged: {}", from.0, from.1, x.text)),
                        criteria: vec![x.text.clone()],
                        priority: "P2".into(),
                        module: from.2.clone(),
                        files: from.3.clone(),
                        batch,
                        status: "backlog".into(),
                        updated: now,
                        ..Default::default()
                    });
                }
            }
        }
        if p.cards.len() + made.len() > MAX_CARDS { return Err(format!("Maksimal {MAX_CARDS} tugas per blueprint.")); }
        let count = made.len();
        for mut card in made {
            card.id = requests::next_id(&p.cards);
            p.event(&card.id.clone(), "created", &[], format!("{} dibuat dari hal yang belum sempurna", card.id));
            p.cards.push(card);
        }
        Ok(count)
    })?;
    let s = orchestration(root);
    if made > 0 && s.auto_start && s.mode != "manual" && load(root, name).is_ok_and(|p| !p.orch.running && !p.orch.paused) {
        let _ = orchestrate(root, name, true, "", 0);
    }
    open(root, name)
}
