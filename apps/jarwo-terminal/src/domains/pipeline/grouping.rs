//! Which issues make one card. Issues of one module are worked as one package
//! (package.rs); small ones of neighbouring modules are merged, because an
//! agent needs about ten minutes only to start. The owner can change it: take
//! an issue out, merge two cards, split one, or have the generator divide the
//! work again before it starts (`plan`).

use super::*;

/// `Card::group` of an issue the owner took out: worked on its own.
const ALONE: &str = "sendiri";
/// The most issues the owner can merge into one card.
pub const MAX_GROUP: usize = 6;
/// Before what the generator is told about dividing the work again.
const AGAIN: &str = "\n\n---\n\n";
pub(super) const SIZES: [&str; 3] = ["kecil", "sedang", "besar"];

/// Issues worked as one card, in the board's order.
#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Package {
    pub name: String,
    pub cards: Vec<String>,
}

/// What an issue is merged by; None when it stands alone.
fn key(c: &Card) -> Option<String> {
    let (module, group) = (c.module.trim().to_lowercase(), c.group.as_str());
    match group {
        _ if c.decision || c.last_check => None,
        ALONE => None,
        "" => (!module.is_empty()).then(|| format!("{} {module}", c.batch)),
        group => Some(format!("+{group}")),
    }
}

/// Every card `id` waits for, over the others too.
fn before<'a>(cards: &'a [Card], id: &str) -> HashSet<&'a str> {
    let deps = |id: &str| cards.iter().find(|c| c.id == id).map(|c| c.deps.as_slice()).unwrap_or_default();
    let mut found = HashSet::new();
    let mut next: Vec<&str> = deps(id).iter().map(String::as_str).collect();
    while let Some(id) = next.pop() {
        if found.insert(id) {
            next.extend(deps(id).iter().map(String::as_str));
        }
    }
    found
}

/// A card outside waits for one of `ids` while another of them waits for it:
/// one agent could not do them in a row.
fn crossed(cards: &[Card], ids: &[&str]) -> bool {
    let outside: HashSet<&str> = ids.iter().flat_map(|id| before(cards, id)).filter(|d| !ids.contains(d)).collect();
    outside.into_iter().any(|d| before(cards, d).iter().any(|e| ids.contains(e)))
}

struct Open<'a> {
    key: String,
    cards: Vec<&'a Card>,
}

impl Open<'_> {
    fn ids(&self) -> Vec<&str> {
        self.cards.iter().map(|c| c.id.as_str()).collect()
    }

    fn small(&self) -> bool {
        self.cards.len() <= 2 && !self.key.starts_with('+') && self.cards.iter().all(|c| c.size == SIZES[0])
    }

    /// How close the work of two is: 0 the same file, 1 the same folder, 2 one waits for the other.
    fn near(&self, other: &Open) -> Option<u8> {
        let folder = |file: &str| package::path(file).rsplit_once('/').map(|(dir, _)| dir.to_string());
        let pairs = || self.cards.iter().flat_map(|a| other.cards.iter().map(move |b| (*a, *b)));
        if pairs().any(|(a, b)| package::shared(a, b).is_some()) {
            return Some(0);
        }
        if pairs().any(|(a, b)| a.files.iter().filter_map(|f| folder(f)).any(|f| b.files.iter().filter_map(|g| folder(g)).any(|g| f == g))) {
            return Some(1);
        }
        pairs().any(|(a, b)| a.deps.contains(&b.id) || b.deps.contains(&a.id)).then_some(2)
    }

    fn name(&self) -> String {
        let mut names: Vec<&str> = Vec::new();
        for c in &self.cards {
            let name = if c.module.trim().is_empty() { c.title.trim() } else { c.module.trim() };
            if !names.iter().any(|n| n.to_lowercase() == name.to_lowercase()) {
                names.push(name);
            }
        }
        match names.split_last() {
            Some((last, rest)) if !rest.is_empty() => format!("{} & {last}", rest.join(", ")),
            _ => names.concat(),
        }
    }
}

/// The board's packages. A module larger than `max` is split, also where a
/// card waits for another module that waits for this package itself, and where
/// the owner asked for more issues later.
pub fn packages(cards: &[Card], max: u32) -> Vec<Package> {
    let max = max.max(1) as usize;
    let mut open: Vec<Open> = Vec::new();
    for c in cards {
        let Some(key) = key(c) else { continue };
        let at = open.iter().rposition(|x| x.key == key).filter(|at| {
            let mut ids = open[*at].ids();
            ids.push(&c.id);
            (ids.len() <= max || (key.starts_with('+') && ids.len() <= MAX_GROUP)) && !crossed(cards, &ids)
        });
        match at {
            Some(at) => open[at].cards.push(c),
            None => open.push(Open { key, cards: vec![c] }),
        }
    }
    merge_small(cards, &mut open, max);
    let names: Vec<String> = open.iter().map(Open::name).collect();
    open.iter().enumerate().map(|(i, x)| {
        let of = |upto: usize| names[..upto].iter().filter(|n| n.to_lowercase() == names[i].to_lowercase()).count();
        let name = if of(names.len()) > 1 { format!("{} {}", names[i], of(i) + 1) } else { names[i].clone() };
        Package { name, cards: x.cards.iter().map(|c| c.id.clone()).collect() }
    }).collect()
}

/// A package of one or two small issues goes with the nearest one that has room.
fn merge_small(cards: &[Card], open: &mut Vec<Open>, max: usize) {
    let mut i = 0;
    while i < open.len() {
        let one = &open[i];
        let to = if one.small() {
            (0..open.len()).filter(|j| *j != i).filter(|j| {
                let x = &open[*j];
                let ids: Vec<&str> = one.ids().into_iter().chain(x.ids()).collect();
                x.cards[0].batch == one.cards[0].batch && !x.key.starts_with('+') && ids.len() <= max && !crossed(cards, &ids)
            }).filter_map(|j| one.near(&open[j]).map(|near| (near, open[j].cards.len(), j))).min().map(|x| x.2)
        } else { None };
        let Some(to) = to else {
            i += 1;
            continue;
        };
        let more = open.remove(i).cards;
        let to = if to > i { to - 1 } else { to };
        open[to].cards.extend(more);
        open[to].cards.sort_by_key(|c| cards.iter().position(|x| x.id == c.id));
        i = 0;
    }
}

/// `id` with the issues it is worked with.
fn whole(p: &Pipeline, s: &Orchestration, id: &str) -> Vec<String> {
    package::package_of(p, s, id).map_or_else(|| vec![id.to_string()], |x| x.cards)
}

fn started(c: &Card) -> bool {
    c.status != "backlog" || c.work_attempts > 0
}

/// The owner changes what one card holds. `alone`: `id` is worked on its own;
/// `split`: each issue of its card is; `merge`: with the card of `with`;
/// `restore`: the issues of its module that were taken out go back.
pub fn card_group(root: &Path, name: &str, action: &str, id: &str, with: &str) -> Result<Value, String> {
    let s = orchestration(root);
    edit(root, name, |p| {
        let card = p.cards.iter().find(|c| c.id == id).ok_or("kartu tidak ditemukan")?.clone();
        let waits = |p: &Pipeline, ids: &[String]| ids.iter().all(|id| p.cards.iter().any(|c| c.id == *id && c.status == "backlog"));
        let (ids, group) = match action {
            "alone" => (vec![id.to_string()], ALONE.to_string()),
            "split" => (whole(p, &s, id), ALONE.to_string()),
            "restore" => (p.cards.iter().filter(|c| c.group == ALONE && c.batch == card.batch && !card.module.is_empty() && c.module.eq_ignore_ascii_case(&card.module)).map(|c| c.id.clone()).collect(), String::new()),
            "merge" => {
                let (mut one, mut two) = (whole(p, &s, id), whole(p, &s, with));
                if one.iter().any(|x| two.contains(x)) {
                    return Err("Keduanya sudah satu kartu.".into());
                }
                let of = |ids: &[String]| p.cards.iter().filter(|c| ids.contains(&c.id)).collect::<Vec<_>>();
                if of(&one).iter().chain(&of(&two)).any(|c| c.decision || c.last_check) {
                    return Err("Kartu yang butuh keputusanmu dikerjakan sendiri.".into());
                }
                // An agent already at work goes on to the new issues; those must not have begun.
                if !waits(p, &two) && waits(p, &one) {
                    std::mem::swap(&mut one, &mut two);
                }
                if !waits(p, &two) || !of(&one).iter().any(|c| matches!(c.status.as_str(), "backlog" | "dikerjakan")) {
                    return Err("Hanya kartu yang belum dikerjakan yang bisa digabung.".into());
                }
                if one.len() + two.len() > MAX_GROUP {
                    return Err(format!("Satu kartu paling banyak {MAX_GROUP} issue."));
                }
                one.extend(two);
                let refs: Vec<&str> = one.iter().map(String::as_str).collect();
                if crossed(&p.cards, &refs) {
                    return Err("Kartu lain harus dikerjakan di antara keduanya, jadi tidak bisa digabung.".into());
                }
                let next = p.cards.iter().filter_map(|c| c.group.parse::<u32>().ok()).max().unwrap_or(0) + 1;
                (one, next.to_string())
            }
            _ => return Err("aksi: alone, split, merge atau restore".into()),
        };
        if matches!(action, "alone" | "split") && !waits(p, &ids) {
            return Err("Hanya issue yang belum dikerjakan yang bisa dikeluarkan.".into());
        }
        for c in p.cards.iter_mut().filter(|c| ids.contains(&c.id)) {
            c.group.clone_from(&group);
            c.updated = crate::helpers::time::now_ms();
        }
        p.log(if action == "merge" { format!("{} digabung menjadi satu kartu oleh pemilik", ids.join(", ")) } else { format!("Isi kartu {} diubah pemilik", ids.join(", ")) });
        Ok(())
    })?;
    open(root, name)
}

/// The issues the generator just wrote, while none of them has started: the
/// owner may look at how they are merged. It holds nothing up.
pub(super) fn plan(p: &Pipeline) -> Vec<&Card> {
    let Some(batch) = p.plan else { return Vec::new() };
    let new: Vec<&Card> = p.cards.iter().filter(|c| c.batch == batch && !c.last_check).collect();
    if new.iter().any(|c| started(c)) { Vec::new() } else { new }
}

pub fn plan_accept(root: &Path, name: &str) -> Result<Value, String> {
    edit(root, name, |p| {
        p.plan = None;
        Ok(())
    })?;
    open(root, name)
}

/// The owner wants the work divided again: the generator is asked once more,
/// and its answer replaces the issues of the plan (issues.rs). Until then
/// they stay on the board.
pub fn plan_again(root: &Path, name: &str) -> Result<Value, String> {
    let session = launch::new_id();
    let s = orchestration(root);
    let (p, now) = edit(root, name, |p| {
        gate(root, p, "issues")?;
        if issue_running(p) {
            return Err("Issue Generator masih berjalan. Tutup sesi generator untuk mencoba lagi.".into());
        }
        let ids: Vec<String> = plan(p).iter().map(|c| c.id.clone()).collect();
        if ids.is_empty() {
            return Err("Sebagian issue sudah dikerjakan, jadi tidak bisa dibagi ulang.".into());
        }
        if p.settings.generator.is_empty() {
            return Err("Pilih agen Issue Generator.".into());
        }
        let merged = packages(&p.cards, s.package_max);
        let line = |c: &&Card| format!("- {} {} ({}{})", c.id, c.title, if c.module.is_empty() { "-" } else { &c.module }, if c.size.is_empty() { String::new() } else { format!(", {}", c.size) });
        let list = p.cards.iter().filter(|c| ids.contains(&c.id)).collect::<Vec<_>>().iter().map(line).collect::<Vec<_>>().join("\n");
        let count = merged.iter().filter(|x| ids.contains(&x.cards[0])).count() + ids.iter().filter(|id| !merged.iter().any(|x| x.cards.contains(id))).count();
        let old = std::mem::replace(&mut p.issue_session, session.clone());
        p.issue_started_at = crate::helpers::time::now_ms();
        (p.issue_asked, p.issue_again) = (true, true);
        p.event("", "issues_asked", &[], "Pemilik meminta issue dibagi ulang");
        Ok((p.clone(), (list, ids.len(), count, old)))
    })?;
    let (list, issues, count, old) = now;
    let base = requests::asked(root, &old).map_or_else(|| issues::generator_prompt(root, &p, &session), |text| text.replace(&old, &session));
    let base = base.split(AGAIN).next().unwrap_or_default();
    let text = format!("{base}{AGAIN}{}", say(
        format!("Pemilik meminta pembagian ulang. Pembagian sebelumnya, {issues} issue menjadi {count} kartu, diganti seluruhnya oleh kirimanmu:\n{list}\nBuat issue yang lebih utuh: satu issue adalah satu bagian yang bisa langsung dicoba pemilik."),
        format!("The owner asks for another split. The one before, {issues} issues in {count} cards, is replaced as a whole by what you send:\n{list}\nMake the issues more complete: one issue is one part the owner can try right away."),
    ));
    let done = requests::request_file(root, &session, &text).and_then(|file| launch::start(Start {
        agent: p.settings.generator.clone(), cwd: root.display().to_string(), title: Some(format!("Issue Generator · {name}")),
        cols: 120, rows: 32, resume: None, prompt: Some(task_prompt(&file)), chain: Vec::new(), id: Some(session.clone()),
    }));
    if let Err(error) = done {
        edit(root, name, |p| {
            if p.issue_session == session {
                p.issue_session.clear();
                (p.issue_asked, p.issue_again) = (false, false);
            }
            Ok(())
        })?;
        return Err(error);
    }
    open(root, name)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn issue(id: &str, module: &str, size: &str, deps: &[&str], file: &str) -> Card {
        Card { id: id.into(), title: format!("Judul {id}"), module: module.into(), size: size.into(), status: "backlog".into(),
            deps: deps.iter().map(|d| d.to_string()).collect(), files: vec![file.into()], ..Card::default() }
    }

    fn names(cards: &[Card], max: u32) -> Vec<String> {
        packages(cards, max).into_iter().map(|x| format!("{}: {}", x.name, x.cards.join(" "))).collect()
    }

    #[test]
    fn small_issues_go_with_their_neighbour() {
        let cards = vec![
            issue("A", "Laporan", "kecil", &[], "src/report/day.ts"),
            issue("B", "Bayar", "sedang", &[], "src/pay/qris.ts"),
            issue("C", "Ekspor", "kecil", &[], "src/report/csv.ts"),
            issue("D", "Promo", "kecil", &["B"], "src/promo.ts"),
            issue("E", "Tema", "kecil", &[], "style/theme.css"),
            issue("F", "Akun", "sedang", &[], "src/account.ts"),
        ];
        // A and C change one folder; D is nearer to F (same folder) than to B, which it waits for; E has no neighbour.
        let all: HashSet<String> = names(&cards, 4).into_iter().collect();
        assert_eq!(all, ["Bayar: B", "Laporan & Ekspor: A C", "Tema: E", "Promo & Akun: D F"].map(String::from).into());
        // No room, or no size known (issues from before): left as they are.
        assert_eq!(names(&cards, 1).len(), 6);
        let old: Vec<Card> = cards.into_iter().map(|c| Card { size: String::new(), ..c }).collect();
        assert_eq!(names(&old, 4).len(), 6);
    }

    #[test]
    fn a_small_issue_is_not_merged_over_a_card_between() {
        // C waits for B, which waits for A.
        let cards = vec![issue("A", "Satu", "kecil", &[], "src/a/x.ts"), issue("B", "Dua", "besar", &["A"], "lib/b.ts"), issue("C", "Tiga", "kecil", &["B"], "src/a/y.ts")];
        assert!(!names(&cards, 6).iter().any(|n| n.ends_with("A C")));
    }

    fn board(cards: Vec<Card>) -> PathBuf {
        let root = std::env::temp_dir().join(format!("jt-group-{}-{}", std::process::id(), rand::random::<u32>()));
        spec::create_existing(&root, "Toko", "").unwrap();
        stages_set(&root, "Toko", false, false, "").unwrap();
        std::fs::write(spec::folder(&root, "Toko").unwrap().join("PROJECT.md"), "# Toko").unwrap();
        edit(&root, "Toko", |p| {
            p.cards = cards;
            Ok(())
        }).unwrap();
        root
    }

    #[test]
    fn the_owner_takes_out_merges_and_restores() {
        let root = board(vec![
            Card { status: "dikerjakan".into(), session: "w".into(), ..issue("A", "Bayar", "", &[], "a") },
            issue("B", "Bayar", "", &[], "b"), issue("C", "", "", &[], "c"), Card { decision: true, ..issue("D", "", "", &[], "d") }, issue("E", "Bayar", "", &[], "e"),
        ]);
        let now = || names(&load(&root, "Toko").unwrap().cards, 4);
        let act = |action: &str, id: &str, with: &str| card_group(&root, "Toko", action, id, with).map(|_| ());
        act("alone", "B", "").unwrap();
        assert_eq!(now(), ["Bayar: A E"]);
        act("merge", "A", "C").unwrap();
        assert_eq!(now(), ["Bayar & Judul C: A C E"]);
        assert!(act("alone", "A", "").is_err(), "being worked on");
        assert!(act("merge", "A", "C").is_err() && act("merge", "A", "D").is_err());
        act("restore", "B", "").unwrap();
        act("split", "B", "").unwrap();
        assert_eq!(now(), ["Bayar & Judul C: A C E"]);
        act("merge", "B", "A").unwrap();
        assert_eq!(now(), ["Bayar & Judul C: A B C E"]);
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn another_split_replaces_the_plan_and_nothing_else() {
        let root = board(vec![Card { status: "selesai".into(), ..issue("ISS-001", "Awal", "", &[], "a") }, Card { batch: 1, ..issue("ISS-002", "Bayar", "kecil", &[], "b") }, Card { batch: 1, ..issue("ISS-003", "Bayar", "kecil", &["ISS-002"], "c") }]);
        let asked = |started: bool| edit(&root, "Toko", |p| {
            (p.issue_session, p.issue_asked, p.issue_again, p.plan) = ("gen".into(), true, true, Some(1));
            if started { p.cards[1].work_attempts = 1 }
            Ok(())
        }).unwrap();
        let list = [json!({ "kode": "ISS-001", "judul": "Pembayaran utuh", "modul": "Bayar", "berkas": ["src/pay/"], "ukuran": "sedang" })];
        asked(false);
        submit_issues(&root, "Toko", "gen", &list).unwrap();
        let p = load(&root, "Toko").unwrap();
        assert_eq!(p.cards.iter().map(|c| (c.id.as_str(), c.title.as_str())).collect::<Vec<_>>(), [("ISS-001", "Judul ISS-001"), ("ISS-002", "Pembayaran utuh")]);
        assert_eq!((p.plan, p.issue_again, p.issue_asked), (Some(1), false, false));
        // Begun in the meantime: the board stays as it is.
        asked(true);
        assert!(submit_issues(&root, "Toko", "gen", &list).unwrap().contains("pembagian lama"));
        assert_eq!(load(&root, "Toko").unwrap().cards.len(), 2);
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn the_plan_is_shown_until_one_of_its_issues_starts() {
        let mut p = Pipeline { cards: vec![Card { status: "selesai".into(), ..issue("A", "x", "", &[], "a") }, Card { batch: 1, ..issue("B", "x", "", &[], "b") }], plan: Some(1), ..Pipeline::default() };
        assert_eq!(plan(&p).iter().map(|c| c.id.as_str()).collect::<Vec<_>>(), ["B"]);
        p.cards[1].status = "dikerjakan".into();
        assert!(plan(&p).is_empty());
    }
}
