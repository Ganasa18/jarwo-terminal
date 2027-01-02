//! Packages: cards that change the same part of the product, worked as one.
//!
//! The issue generator writes each card's module and the files it changes; which
//! cards make a package is in grouping.rs.
//! Cards of one module make packages of at most `package_max` cards. One agent
//! does a package's cards in a row on one branch (chain.rs), with quick tests
//! for each card; the whole test suite, the review and QA come once, at its
//! end. Two packages that change the same file never run at the same time: the
//! second waits, and a package that touches other files starts instead.
//!
//! A card that needs a decision of the owner is never in a package, so what
//! waits for the owner holds nothing else.
//!
//! When every card is done, one more card checks the merged whole before it
//! goes into the main branch (`final_check`).

use super::*;
use super::grouping::Package;

/// The sizes the owner can pick on the Orkestrasi page.
pub const PACKAGE_SIZES: [u32; 4] = [2, 3, 4, 6];
/// A package's worker was asked for the whole test suite (kept in the last card's notes).
const ASKED: &str = "Akhir paket: seluruh tes dijalankan sekali.";

/// The package `id` is in.
pub(super) fn package_of(p: &Pipeline, s: &Orchestration, id: &str) -> Option<Package> {
    packages(&p.cards, s.package_max).into_iter().find(|x| x.cards.iter().any(|c| c == id))
}

/// It shares its package with other cards.
pub(super) fn in_package(p: &Pipeline, s: &Orchestration, id: &str) -> bool {
    package_of(p, s, id).is_some_and(|x| x.cards.len() > 1)
}

/// Its cards still to do, `id` included.
pub(super) fn left_in(p: &Pipeline, s: &Orchestration, id: &str) -> usize {
    package_of(p, s, id).map_or(1, |x| p.cards.iter().filter(|c| c.status == "backlog" && x.cards.contains(&c.id)).count().max(1))
}

pub(super) fn path(file: &str) -> String {
    file.trim().trim_matches('`').replace('\\', "/").trim_start_matches("./").trim_end_matches('*').to_lowercase()
}

/// The file (or folder, written "src/pay/") both change.
pub(super) fn shared<'a>(a: &'a Card, b: &Card) -> Option<&'a str> {
    let covers = |dir: &str, file: &str| dir.ends_with('/') && file.starts_with(dir);
    a.files.iter().find(|x| {
        let x = path(x);
        !x.is_empty() && b.files.iter().map(|y| path(y)).any(|y| x == y || (!y.is_empty() && (covers(&x, &y) || covers(&y, &x))))
    }).map(String::as_str)
}

/// Why a card that could start waits.
#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Hold {
    /// The package at work, or the card's code when it is in none.
    pub package: String,
    /// The file both change; empty when it is the card's own package.
    pub file: String,
}

/// An agent works on or reviews it now. A card that waits for the owner holds
/// nothing back, and an earlier card of a chain goes by its last one.
fn at_work(p: &Pipeline, c: &Card) -> bool {
    match c.status.as_str() {
        "dikerjakan" => !c.session.is_empty(),
        "review" => (!c.reviewer.is_empty() || c.ai_waiting) && chain::waits_with(p, c).is_none(),
        _ => false,
    }
}

/// The package at work that `id` waits for: its own, or one that changes a
/// file this card changes too. Files count for the whole package, as its agent
/// goes on to those cards.
pub(super) fn held_by(p: &Pipeline, s: &Orchestration, id: &str) -> Option<Hold> {
    let card = p.cards.iter().find(|c| c.id == id)?;
    let all = packages(&p.cards, s.package_max);
    let of = |id: &str| all.iter().find(|x| x.cards.iter().any(|c| c == id));
    p.cards.iter().filter(|c| c.id != id && at_work(p, c)).find_map(|c| {
        let Some(at) = of(&c.id) else {
            return shared(card, c).map(|file| Hold { package: c.id.clone(), file: file.into() });
        };
        if at.cards.iter().any(|x| x == id) {
            return Some(Hold { package: at.name.clone(), file: String::new() });
        }
        p.cards.iter().filter(|x| x.status != "selesai" && at.cards.contains(&x.id)).find_map(|x| shared(card, x))
            .map(|file| Hold { package: at.name.clone(), file: file.into() })
    })
}

/// Why each card that is ready waits, for the board.
pub(super) fn holds(p: &Pipeline, s: &Orchestration) -> HashMap<String, Hold> {
    ready(&p.cards).into_iter().filter_map(|id| held_by(p, s, &id).map(|h| (id, h))).collect()
}

/// One session does the whole package: it starts on the most capable level any
/// of its cards asks for, so it does not have to stop for one of them.
pub(super) fn lift(s: &Orchestration, p: &mut Pipeline, id: &str) {
    let Some(all) = package_of(p, s, id).filter(|x| x.cards.len() > 1) else { return };
    let todo: Vec<String> = p.cards.iter().filter(|c| c.status == "backlog" && all.cards.contains(&c.id)).map(|c| c.id.clone()).collect();
    for card in &todo {
        ensure_level(s, p, card);
    }
    let Some(card) = p.cards.iter().find(|c| c.id == id) else { return };
    let agent = agent_for(s, p, card, "");
    let with: Vec<&Card> = p.cards.iter().filter(|c| todo.contains(&c.id) && agent_for(s, p, c, "") == agent).collect();
    let Some(level) = levels::highest(s, &with, &agent).filter(|level| *level != card.level) else { return };
    if let Some(c) = p.cards.iter_mut().find(|c| c.id == id) {
        c.level = level;
        c.level_why = format!("paket {}", all.name);
    }
}

/// What the worker is told about testing its card.
pub(super) fn test_rule(p: &Pipeline, s: &Orchestration, c: &Card, jarwo_tests: bool, english: bool) -> &'static str {
    // Which tests the final check runs stands in its own text.
    if c.last_check {
        return if english { " Report selesai only if the tests this issue asks for pass, with PASS | command | result in your note." }
            else { " Lapor selesai hanya bila tes yang diminta issue ini lulus, dengan catatan PASS | perintah | hasil." };
    }
    match (in_package(p, s, &c.id), jarwo_tests, english) {
        (true, false, true) => " Run only the quick tests for what you change, not the whole suite and nothing slow or live: Jarwo asks for the whole suite once, at the end of this package. Report selesai only if they pass, with PASS | command | result in your note.",
        (true, false, false) => " Jalankan hanya tes cepat untuk yang kamu ubah, bukan seluruh tes dan bukan yang lambat atau live: Jarwo meminta seluruh tes satu kali, di akhir paket ini. Lapor selesai hanya bila lulus dengan catatan PASS | perintah | hasil.",
        (_, true, true) => " Run only the quick tests for what you change. Report selesai only if they pass, with PASS | command | result in your note.",
        (_, true, false) => " Jalankan hanya tes cepat untuk yang kamu ubah. Lapor selesai hanya bila lulus dengan catatan PASS | perintah | hasil.",
        (false, false, true) => " Run the quick tests for what you change while you work, and the project's whole test suite once, before you report. Report selesai only if they pass, with PASS | command | result in your note.",
        (false, false, false) => " Jalankan tes cepat untuk yang kamu ubah selama bekerja, dan seluruh tes proyek satu kali sebelum melapor. Lapor selesai hanya bila lulus dengan catatan PASS | perintah | hasil.",
    }
}

/// The package ends with this card, and only quick tests ran so far: its worker
/// runs the whole suite, once. With the owner's test command set Jarwo does it
/// (test_gate.rs). The line for the card and the answer to the report.
pub(super) fn ask_all_tests(p: &Pipeline, s: &Orchestration, c: &Card, note: &str) -> Option<(String, String)> {
    if !s.tests_required || !in_package(p, s, &c.id) || c.notes.iter().any(|n| n == ASKED) || convergence::failed_check(note) {
        return None;
    }
    Some((ASKED.into(), say(
        format!("Belum diterima: {} adalah kartu terakhir paket ini untuk sekarang. Jalankan seluruh tes proyek satu kali, termasuk yang lambat bila menyangkut paket ini, perbaiki yang gagal, commit, lalu lapor {} selesai lagi dengan PASS | perintah | hasil.", c.id, c.id),
        format!("Not accepted yet: {} is the last card of this package for now. Run the project's whole test suite once, the slow ones too where they are about this package, fix what fails, commit, then report {} selesai again with PASS | command | result.", c.id, c.id),
    )))
}

/// What a worker is told about a card that needs the owner.
pub(super) fn decision_rule(s: &Orchestration, c: &Card, english: bool) -> &'static str {
    match (c.decision, english) {
        (false, _) => "",
        (true, true) if versions::alone(s) => " This issue needs a choice the owner has not made. Make it yourself: take the option that fits the blueprint best, build it so it is easy to change later, and write in kurang, in one line, what you chose and that the owner has not seen it.",
        (true, false) if versions::alone(s) => " Issue ini butuh pilihan yang belum dibuat pemilik. Pilih sendiri: ambil yang paling cocok dengan blueprint, buat supaya mudah diganti nanti, dan tulis di kurang, satu baris, apa yang kamu pilih dan bahwa pemilik belum melihatnya.",
        (true, true) => " This issue needs a decision of the owner. Prepare it (the options, your advice, pictures when it is about looks), commit it, and report terblokir with REQUIREMENT | your question. Do not decide for them and do not wait in this session: their answer comes to you.",
        (true, false) => " Issue ini butuh keputusan pemilik. Siapkan bahannya (pilihan, saranmu, gambar bila soal tampilan), commit, lalu lapor terblokir dengan REQUIREMENT | pertanyaanmu. Jangan memutuskan sendiri dan jangan menunggu di sesi ini: jawabannya dikirim kepadamu.",
    }
}

// ── QA once for a package ───────────────────────────────────────────────────

/// The cards of a package just merged that need QA are tested in one run: the
/// last of them carries it, the others wait with it.
pub(super) fn bundle_qa(p: &mut Pipeline, ids: &[String]) {
    let mut need: Vec<String> = ids.iter().filter(|id| p.cards.iter().any(|c| c.id == **id && c.status == "qa")).cloned().collect();
    let Some(carrier) = need.pop() else { return };
    // The folder stays while its work may still come back.
    let folder = p.cards.iter_mut().filter(|c| c.id != carrier && ids.contains(&c.id) && !c.folder.is_empty()).map(|c| std::mem::take(&mut c.folder)).last();
    if let Some(c) = p.cards.iter_mut().find(|c| c.id == carrier) {
        if let Some(folder) = folder {
            c.folder = folder;
        }
        c.qa_with.extend(need.iter().cloned());
    }
    for c in p.cards.iter_mut().filter(|c| need.contains(&c.id)) {
        c.notes.push(format!("QA bersama {carrier}."));
    }
}

/// The card whose QA run `c` waits for.
pub(super) fn tested_with<'a>(p: &'a Pipeline, c: &Card) -> Option<&'a Card> {
    if c.status != "qa" {
        return None;
    }
    p.cards.iter().find(|x| x.qa_with.contains(&c.id))
}

/// `report`: the tester's; None when the owner decided, or QA found nothing about them.
fn pass_qa(p: &mut Pipeline, ids: &[String], with: &str, report: Option<&str>, by: (&str, &str)) {
    for c in p.cards.iter_mut().filter(|c| c.status == "qa" && ids.contains(&c.id)) {
        let first = c.notes.len();
        c.status = "selesai".into();
        c.updated = crate::helpers::time::now_ms();
        c.notes.push(format!("Lulus QA bersama {with}."));
        steps::add(c, by.0, by.1, "");
        if let Some(report) = report {
            c.notes.push(report.into());
            history::record(c, true, report, first);
        }
    }
    for id in ids {
        p.event(id, "passed_with", &[with, "selesai"], format!("{id} lulus bersama {with} → selesai"));
    }
}

/// `id` is done: so are the cards that waited in its QA run.
pub(super) fn settle_qa(p: &mut Pipeline, id: &str, report: Option<&str>) {
    let Some(c) = p.cards.iter_mut().find(|c| c.id == id && c.status == "selesai" && !c.qa_with.is_empty()) else { return };
    let with = std::mem::take(&mut c.qa_with);
    pass_qa(p, &with, id, report, if report.is_some() { ("qa", "passed") } else { ("owner", "approved") });
}

/// QA sent a package back: only the cards its findings name go on. The run
/// moves to one of them (its code is returned), the others named wait with it,
/// the rest are done. Findings without a code are about the carrier.
pub(super) fn faulty(p: &mut Pipeline, id: &str, note: &str) -> String {
    let Some(at) = p.cards.iter().position(|c| c.id == id && !c.qa_with.is_empty()) else { return id.into() };
    let words: HashSet<String> = note.split(|c: char| !(c.is_ascii_alphanumeric() || c == '-' || c == '_')).map(str::to_uppercase).collect();
    let mut group = p.cards[at].qa_with.clone();
    group.push(id.to_string());
    let mut named: Vec<String> = group.iter().filter(|x| words.contains(&x.to_uppercase())).cloned().collect();
    if named.is_empty() {
        return id.into();
    }
    let to = if named.iter().any(|x| x == id) { id.to_string() } else { named[named.len() - 1].clone() };
    named.retain(|x| *x != to);
    let fine: Vec<String> = group.into_iter().filter(|x| *x != to && !named.contains(x)).collect();
    if to != id {
        // The run, what it checked and the folder the fix is made in move along.
        let old = &mut p.cards[at];
        old.qa_with.clear();
        let (tester, vm, folder) = (std::mem::take(&mut old.tester), std::mem::take(&mut old.vm), std::mem::take(&mut old.folder));
        let old = old.clone();
        if let Some(c) = p.cards.iter_mut().find(|c| c.id == to) {
            (c.tester, c.vm, c.folder) = (tester, vm, folder);
            c.qa_revision = old.qa_revision;
            c.verification_tree = old.verification_tree;
            c.verification_context = old.verification_context;
            c.qa_attempts = c.qa_attempts.max(old.qa_attempts);
        }
    }
    if let Some(c) = p.cards.iter_mut().find(|c| c.id == to) {
        c.qa_with = named;
    }
    pass_qa(p, &fine, &to, None, ("qa", "passed"));
    to
}

/// What the tester is told about the other cards of its run.
pub(super) fn qa_rule_for(p: &Pipeline, c: &Card, english: bool) -> String {
    if c.qa_with.is_empty() {
        return String::new();
    }
    let list = p.cards.iter().filter(|x| c.qa_with.contains(&x.id)).map(|x| format!("{}: {} — {}", x.id, x.title, x.wanted().join("; "))).collect::<Vec<_>>().join("\n");
    if english {
        format!(" These issues of the same package are tested in this run too; your one report (kode {}) counts for all of them. Start the location of each finding with the code of the issue it is about, so only that one goes back:\n{list}\n", c.id)
    } else {
        format!(" Issue dari paket yang sama ini juga diuji sekarang; satu laporanmu (kode {}) berlaku untuk semuanya. Awali lokasi tiap temuan dengan kode issue yang bersangkutan, supaya hanya issue itu yang dikembalikan:\n{list}\n", c.id)
    }
}

// ── The final check ─────────────────────────────────────────────────────────

/// Every card is done and nothing checked them together yet: one card more,
/// on the merged branch. Its code, when it was added.
pub(super) fn add_final_check(root: &Path, p: &mut Pipeline, s: &Orchestration) -> Option<String> {
    let work = |c: &&Card| !c.last_check;
    let checked = p.cards.iter().rposition(|c| c.last_check);
    let last = p.cards.iter().rposition(|c| !c.last_check)?;
    if !s.final_check || p.cards.iter().filter(work).count() < 2 || checked.is_some_and(|at| at > last) || !branches::active(root, s) {
        return None;
    }
    let dev = branches::dev_branch(p);
    let id = requests::next_id(&p.cards);
    p.cards.push(Card {
        id: id.clone(),
        title: say("Pemeriksaan akhir".into(), "Final check".into()),
        body: say(
            format!("Semua issue sudah digabung di {dev}; folder ini dibuat darinya. Periksa hasil gabungannya sebelum masuk ke branch utama: jalankan tes proyek yang biasa (cepat) seluruhnya satu kali, lalu coba alur yang melewati lebih dari satu bagian. Tes yang lambat atau live (lebih dari beberapa menit) sudah dijalankan di kartu masing-masing: ulangi hanya yang melewati beberapa bagian sekaligus dan yang kodenya berubah sesudahnya, paling lama sekitar 30 menit seluruhnya. Sisanya sebut di catatan sebagai tidak diulang. Perbaiki di sini yang rusak; sesudah perbaikan ulangi hanya tes untuk kode yang berubah. Yang tidak bisa dijalankan di PC ini (perangkat, akun, layanan berbayar, memori kurang) tidak menahan kartu ini: sebut di catatan sebagai tidak dijalankan, dengan alasannya. Bila tidak ada yang rusak, jangan ubah apa pun."),
            format!("Every issue is merged into {dev}; this folder is made from it. Check the merged whole before it goes into the main branch: run the project's ordinary (quick) tests all once, then try the flows that cross more than one part. Slow or live tests (more than a few minutes) already ran on their own cards: repeat only those that cross several parts at once and those whose code changed afterwards, about 30 minutes in all. Name the others in the note as not repeated. Fix here what is broken; after a fix repeat only the tests for the code that changed. What cannot run on this PC (a device, an account, a paid service, too little memory) does not hold this card up: name it in the note as not run, with the reason. When nothing is broken, change nothing."),
        ),
        criteria: vec![
            say("Tes proyek yang biasa lulus pada gabungan semua issue; tes lambat yang tidak diulang disebut di catatan.".into(), "The project's ordinary tests pass on all issues together; slow tests that were not repeated are named in the note.".into()),
            say("Alur utama berjalan dari awal sampai akhir.".into(), "The main flows work from start to end.".into()),
        ],
        priority: "P0".into(),
        labels: vec!["test".into()],
        status: "backlog".into(),
        updated: crate::helpers::time::now_ms(),
        last_check: true,
        ..Default::default()
    });
    p.event(&id, "created", &[], format!("{id}: pemeriksaan akhir untuk gabungan semua issue di {dev}"));
    Some(id)
}

/// The final check found nothing to fix: there is no change to review.
pub(super) fn nothing_changed(root: &Path, s: &Orchestration, p: &Pipeline, c: &Card) -> bool {
    c.last_check && branches::changed_files(root, s, p, c).is_some_and(|files| files.is_empty())
}

// ── What the generator writes ───────────────────────────────────────────────

/// Generators told once that their split makes agents wait for each other.
static TOLD: Mutex<Vec<String>> = Mutex::new(Vec::new());

/// What is wrong with a generator's issues: a module or files left out (each
/// time), or a split that cannot run side by side (once: the project may force it).
pub(super) fn check_split(cards: &[Card], session: &str) -> Result<(), String> {
    if let Some(c) = cards.iter().find(|c| c.module.is_empty() && !c.decision) {
        return Err(format!("{}: isi modul (bagian produk yang diubah). Issue dengan modul sama dikerjakan satu agen.", c.id));
    }
    if let Some(c) = cards.iter().find(|c| c.files.is_empty() && !c.decision) {
        return Err(format!("{}: isi berkas (path file yang dibuat atau diubah). Dua agen tidak mengubah file yang sama bersamaan.", c.id));
    }
    let mut told = TOLD.lock().unwrap();
    if told.iter().any(|x| x == session) {
        return Ok(());
    }
    let mut lines = Vec::new();
    let mut by_file: Vec<(String, Vec<String>)> = Vec::new();
    let mut modules: Vec<(String, usize)> = Vec::new();
    for c in cards.iter().filter(|c| !c.decision) {
        let module = c.module.to_lowercase();
        match modules.iter_mut().find(|(m, _)| *m == module) {
            Some((_, n)) => *n += 1,
            None => modules.push((module.clone(), 1)),
        }
        for file in &c.files {
            let file = path(file);
            match by_file.iter_mut().find(|(f, _)| *f == file) {
                Some((_, m)) => if !m.contains(&module) { m.push(module.clone()) },
                None => by_file.push((file, vec![module.clone()])),
            }
        }
    }
    for (file, m) in by_file.iter().filter(|(_, m)| m.len() > 2).take(8) {
        lines.push(format!("- {file}: diubah {} modul ({})", m.len(), m.join(", ")));
    }
    if let Some(c) = cards.iter().find(|c| c.size.is_empty() && !c.decision) {
        lines.push(format!("- {}: isi ukuran (kecil, sedang, besar)", c.id));
    }
    let small: Vec<&str> = cards.iter().filter(|c| c.size == grouping::SIZES[0] && !c.decision).map(|c| c.id.as_str()).collect();
    if cards.len() >= 4 && small.len() * 3 > cards.len() {
        lines.push(format!("- {} dari {} issue berukuran kecil ({}): gabungkan dengan issue tetangganya, karena agen butuh sekitar 10 menit hanya untuk mulai", small.len(), cards.len(), small.join(", ")));
    }
    let alone = modules.iter().filter(|(_, n)| *n == 1).count();
    if cards.len() >= 6 && alone * 2 > modules.len() {
        lines.push(format!("- {alone} dari {} modul hanya berisi satu issue", modules.len()));
    }
    if lines.is_empty() {
        return Ok(());
    }
    told.push(session.into());
    Err(format!(
        "Belum dicatat. Pembagian ini memperlambat agen:\n{}\nPindahkan bagian bersama ke satu issue fondasi yang dikerjakan lebih dulu, sehingga tiap fitur cukup menambah file sendiri; gabungkan modul kecil yang berdekatan. Bila struktur proyek memang memaksanya, kirim lagi daftar yang sama.",
        lines.join("\n")
    ))
}

/// What the generator is told about dividing the work.
pub(super) fn split_rule(max: u32, english: bool) -> String {
    if english {
        format!(" Give each issue modul: the part of the product it changes, two or three words, the same name for every issue of that part. One agent does the issues of a module in a row, up to {max}, with one review and one QA run, so put issues that change the same files in the same module and avoid modules of a single small issue. Give berkas: the paths of the files it creates or changes, as exact as the code lets you say (a folder ends with /). Two modules that change the same file cannot run side by side: put what features share (schema, routes, registries, shared types) in one foundation issue done first, and let each feature add its own file instead of growing a shared one. Do not make issues too small: an agent needs about ten minutes only to start (reading the code, preparing its folder), so one issue is one part the owner can try right away, and a change of a few lines belongs to the issue next to it. Give ukuran: kecil (less than half an hour of agent work), sedang, or besar (more than two hours). Set keputusan to true on an issue that needs a choice of the owner (a colour, a price, a wording); let other issues depend on it only when they really cannot start without the answer.")
    } else {
        format!(" Isi modul di tiap issue: bagian produk yang diubah, dua atau tiga kata, dengan nama yang sama untuk semua issue di bagian itu. Satu agen mengerjakan issue satu modul berurutan, sampai {max}, dengan satu review dan satu QA; jadi taruh issue yang mengubah file yang sama di modul yang sama, dan hindari modul yang hanya berisi satu issue kecil. Isi berkas: path file yang dibuat atau diubah, setepat yang bisa dilihat dari kode (folder diakhiri /). Dua modul yang mengubah file yang sama tidak bisa jalan berdampingan: taruh yang dipakai bersama (skema, rute, registry, tipe bersama) di satu issue fondasi yang dikerjakan lebih dulu, dan biarkan tiap fitur menambah file sendiri, bukan memperbesar file bersama. Jangan membuat issue terlalu kecil: agen butuh sekitar sepuluh menit hanya untuk mulai (membaca kode, menyiapkan folder), jadi satu issue adalah satu bagian yang bisa langsung dicoba pemilik, dan perubahan beberapa baris masuk ke issue di dekatnya. Isi ukuran: kecil (di bawah setengah jam kerja agen), sedang, atau besar (lebih dari dua jam). Isi keputusan true pada issue yang butuh pilihan pemilik (warna, harga, kalimat); issue lain bergantung padanya hanya bila memang tidak bisa mulai tanpa jawabannya.")
    }
}
