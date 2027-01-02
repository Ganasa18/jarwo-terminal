//! Cards worked as one package (package.rs), on real repos and without agents.
use super::*;
use super::chain::{commit, Shop, PASS};
use super::super::package as pack;
use super::super::chain as line;

fn part(id: &str, module: &str, deps: &[&str], files: &[&str]) -> Card {
    Card { module: module.into(), files: files.iter().map(|f| f.to_string()).collect(), ..card(id, "P1", deps, "backlog") }
}

fn names(cards: &[Card], max: u32) -> Vec<(String, String)> {
    packages(cards, max).into_iter().map(|x| (x.name, x.cards.join(" "))).collect()
}

fn pair(a: &str, b: &str) -> (String, String) {
    (a.into(), b.into())
}

#[test]
fn cards_of_a_module_make_packages_of_the_owners_size() {
    let cards = vec![part("A1", "Pay", &[], &[]), part("B1", "Promo", &[], &[]), part("A2", "pay ", &[], &[]), part("A3", "Pay", &[], &[]), card("X", "P1", &[], "backlog")];
    assert_eq!(names(&cards, 4), [pair("Pay", "A1 A2 A3"), pair("Promo", "B1")]);
    assert_eq!(names(&cards, 2), [pair("Pay 1", "A1 A2"), pair("Promo", "B1"), pair("Pay 2", "A3")]);
    // What the owner decides stands alone; issues asked for later are a package of their own.
    let cards = vec![part("A1", "Pay", &[], &[]), Card { decision: true, ..part("A2", "Pay", &[], &[]) }, Card { batch: 1, ..part("A3", "Pay", &[], &[]) }];
    assert_eq!(names(&cards, 4), [pair("Pay 1", "A1"), pair("Pay 2", "A3")]);
    // A3 waits for B1, which waits for A1: one agent could not do A1 and A3 in a row.
    let cards = vec![part("A1", "Pay", &[], &[]), part("B1", "Promo", &["A1"], &[]), part("A3", "Pay", &["B1"], &[])];
    assert_eq!(names(&cards, 4), [pair("Pay 1", "A1"), pair("Promo", "B1"), pair("Pay 2", "A3")]);
}

#[test]
fn two_packages_never_change_the_same_file_at_once() {
    let s = Orchestration::default();
    let mut p = Pipeline { cards: vec![
        Card { status: "dikerjakan".into(), session: "w".into(), ..part("A1", "Pay", &[], &["src/pay.rs"]) },
        part("A2", "Pay", &[], &["src/checkout.rs"]),
        part("B1", "Promo", &[], &["./src\\Checkout.rs"]),
        part("C1", "Theme", &[], &["src/theme.css"]),
        part("D1", "Docs", &[], &["src/"]),
        card("X", "P1", &[], "backlog"),
    ], ..Default::default() };
    let held = |p: &Pipeline, id: &str| pack::held_by(p, &s, id).map(|h| (h.package, h.file));
    assert_eq!(held(&p, "A2"), Some(pair("Pay", "")), "its own package's agent comes to it");
    assert_eq!(held(&p, "B1"), Some(pair("Pay", "./src\\Checkout.rs")), "a later card of the package at work changes it too");
    assert_eq!(held(&p, "D1"), Some(pair("Pay", "src/")), "a folder covers its files");
    assert_eq!((held(&p, "C1"), held(&p, "X")), (None, None));
    // An AI review may still send it back; waiting for the owner holds nothing.
    p.cards[0].status = "review".into();
    p.cards[0].reviewer = "r".into();
    assert!(held(&p, "B1").is_some());
    p.cards[0].reviewer.clear();
    assert_eq!((held(&p, "B1"), held(&p, "A2")), (None, None));
    // Its earlier card waits in Review for a last card that is blocked: the owner's too.
    p.cards[0].ai_waiting = true;
    p.cards[1] = Card { status: "terblokir".into(), chain: vec!["A1".into()], ..p.cards[1].clone() };
    assert_eq!(held(&p, "B1"), None);
}

#[test]
fn the_worker_goes_through_its_package_and_stops_at_its_end() {
    let s = Orchestration::default();
    let next = |cards: Vec<Card>| line::follower(&Pipeline { cards: cards.clone(), ..Default::default() }, &s, &cards[0]).map(|c| c.id.clone());
    // No dependency needed inside a package; a card of another module is not its business.
    assert_eq!(next(vec![part("A1", "Pay", &[], &[]), part("B1", "Promo", &["A1"], &[]), part("A2", "Pay", &[], &[]), part("A3", "Pay", &[], &[])]).as_deref(), Some("A2"));
    assert_eq!(next(vec![part("A1", "Pay", &[], &[]), part("B1", "Promo", &["A1"], &[])]), None);
    assert_eq!(next(vec![part("A1", "Pay", &[], &[]), part("B1", "Promo", &[], &[]), part("A2", "Pay", &["B1"], &[])]), None, "waits for another package");
    // Nor does it take a card the owner has to decide on.
    assert_eq!(next(vec![card("A1", "P1", &[], "dikerjakan"), Card { decision: true, ..card("A2", "P1", &["A1"], "backlog") }]), None);
}

fn shop(tag: &str) -> Shop {
    let first = Card { session: "worker".into(), work_attempts: 1, status: "dikerjakan".into(), ..part("ISS-001", "Pay", &[], &["one.txt"]) };
    let b = Shop::new(tag, vec![first, part("ISS-002", "Pay", &[], &["two.txt"])]);
    commit(&b.folder("ISS-001"), "one.txt", "one");
    b
}

#[test]
fn a_package_is_tested_whole_once_and_approved_once_by_the_owner() {
    let b = shop("pack");
    orchestration_save(&b.0, Orchestration { executor: "test".into(), ..Default::default() }).unwrap();
    let told = b.carry_on("ISS-001").expect("the owner's review waits for the end of the package too");
    assert!(told.contains("ISS-002"));
    let dir = b.folder("ISS-002");
    let task = std::fs::read_to_string(dir.join(".jarwo/tasks/ISS-002-kerja-worker.md")).unwrap();
    assert!(task.contains("bukan seluruh tes") || task.contains("not the whole suite"), "{task}");
    commit(&dir, "two.txt", "two");
    // The last card: the whole suite is asked for once, then it is recorded.
    b.send("worker", "ISS-002", "selesai", PASS);
    assert_eq!(b.card("ISS-002").status, "dikerjakan");
    b.send("worker", "ISS-002", "selesai", PASS);
    assert_eq!((b.card("ISS-002").status.as_str(), b.card("ISS-001").status.as_str()), ("review", "review"));
    card_move(&b.0, "Rev", "ISS-002", "selesai", "").unwrap();
    assert_eq!((b.card("ISS-001").status.as_str(), b.card("ISS-002").status.as_str()), ("selesai", "selesai"));
    // Sent back later, either goes on with the branch the package was made on.
    assert_eq!(branches::issue_branch(&b.card("ISS-002")), "issue/ISS-001");
}

fn in_qa(ids: &[&str]) -> Pipeline {
    let mut p = Pipeline { cards: ids.iter().map(|id| Card { status: "qa".into(), ..part(id, "Pay", &[], &[]) }).collect(), ..Default::default() };
    let last = p.cards.len() - 1;
    p.cards[last].folder = "folder".into();
    pack::bundle_qa(&mut p, &ids.iter().map(|id| id.to_string()).collect::<Vec<_>>());
    (p.cards[last].tester, p.cards[last].vm) = ("t".into(), "vm".into());
    p
}

fn states(p: &Pipeline) -> Vec<&str> {
    p.cards.iter().map(|c| c.status.as_str()).collect()
}

#[test]
fn qa_tests_a_package_once_and_returns_only_the_card_with_the_problem() {
    let mut p = in_qa(&["A1", "A2", "A3"]);
    assert_eq!(p.cards[2].qa_with, ["A1", "A2"]);
    assert_eq!(line::waits_with(&p, &p.cards[0]).map(|c| c.id.as_str()), Some("A3"));
    assert!(line::refuse(&p, &p.cards[1]).unwrap_err().contains("A3"));
    assert!(pack::qa_rule_for(&p, &p.cards[2], true).contains("A1: A1"));

    // Found in A1: it takes the run and the folder, the two others are done.
    assert_eq!(pack::faulty(&mut p, "A3", "BLOCKING | A1 pay screen | wrong total | seen | sum | 10 | open it"), "A1");
    assert_eq!(states(&p), ["qa", "selesai", "selesai"]);
    assert_eq!((p.cards[0].tester.as_str(), p.cards[0].vm.as_str(), p.cards[0].folder.as_str()), ("t", "vm", "folder"));
    assert!(p.cards[2].tester.is_empty() && p.cards[2].qa_with.is_empty());

    // Found in two: one is worked on, the other waits with it and is done with it.
    let mut p = in_qa(&["A1", "A2", "A3"]);
    assert_eq!(pack::faulty(&mut p, "A3", "BLOCKING | A2 list | a\nBLOCKING | A3 form | b"), "A3");
    assert_eq!(states(&p), ["selesai", "qa", "qa"]);
    assert_eq!(p.cards[2].qa_with, ["A2"]);
}

#[test]
fn a_finding_without_a_code_is_about_the_whole_package() {
    let mut p = in_qa(&["A1", "A2"]);
    assert_eq!(pack::faulty(&mut p, "A2", "BLOCKING | A10 form | b"), "A2");
    assert_eq!(p.cards[1].qa_with, ["A1"]);
    p.cards[1].status = "selesai".into();
    pack::settle_qa(&mut p, "A2", Some("PASS | both | seen"));
    assert_eq!(states(&p), ["selesai", "selesai"]);
    assert!(p.cards[0].completion_evidence.is_some() && p.cards[1].qa_with.is_empty());
}

#[test]
fn a_card_for_the_owner_goes_to_them_and_does_not_stop_the_rest() {
    let s = preset("semi", Orchestration::default());
    let c = Card { decision: true, ..card("A1", "P1", &[], "dikerjakan") };
    assert_eq!(after_worker(&Orchestration { after_done: "selesai".into(), ..s.clone() }, &c, "selesai"), Next::Status("review"));
    // In dark factory nothing waits for them: the agent picks, and it is noted (versions.rs).
    let dark = preset("dark", Orchestration { reviewer: "claude".into(), ..Default::default() });
    assert_eq!(after_worker(&dark, &c, "selesai"), Next::AiReview);
    let mut p = Pipeline { name: "Rev".into(), cards: vec![c], ..Default::default() };
    advance(&std::env::temp_dir(), &mut p, &s, "A1", Next::Status("terblokir"), "REQUIREMENT | Which colour?");
    assert_eq!((p.cards[0].status.as_str(), p.orch.blocked_run), ("terblokir", 0));
}

#[test]
fn the_generator_names_modules_and_files_and_is_asked_once_to_split_better() {
    let good = |id: &str, module: &str, file: &str| Card { size: "sedang".into(), ..part(id, module, &[], &[file]) };
    assert!(pack::check_split(&[part("A1", "", &[], &["a"])], "g1").unwrap_err().contains("modul"));
    assert!(pack::check_split(&[part("A1", "Pay", &[], &[])], "g1").unwrap_err().contains("berkas"));
    assert!(pack::check_split(&[Card { decision: true, ..part("A1", "", &[], &[]) }], "g1").is_ok());
    assert!(pack::check_split(&[good("A1", "Pay", "a"), good("B1", "Promo", "a")], "g1").is_ok());
    let list = [good("A1", "Pay", "src/tool.rs"), good("B1", "Promo", "src/tool.rs"), good("C1", "Theme", "src/tool.rs")];
    assert!(pack::check_split(&list, "g1").unwrap_err().contains("src/tool.rs"));
    assert!(pack::check_split(&list, "g1").is_ok(), "the project may force it");
    // Small issues are the slow ones: each starts an agent.
    let small: Vec<Card> = ["A1", "A2", "A3", "A4"].iter().map(|id| Card { size: if *id < "A3" { "kecil" } else { "sedang" }.into(), ..good(id, "Pay", "a") }).collect();
    assert!(pack::check_split(&small, "g2").unwrap_err().contains("2 dari 4 issue berukuran kecil (A1, A2)"));
    assert!(pack::check_split(&[part("A1", "Pay", &[], &["a"])], "g3").unwrap_err().contains("ukuran"));
}

#[test]
fn a_finished_board_gets_one_check_of_everything_together() {
    let b = Shop::new("final", vec![card("ISS-001", "P1", &[], "selesai"), card("ISS-002", "P1", &[], "selesai")]);
    let s = orchestration(&b.0);
    let add = || edit(&b.0, "Rev", |p| Ok(pack::add_final_check(&b.0, p, &s))).unwrap();
    assert_eq!(add().as_deref(), Some("ISS-003"));
    assert_eq!(add(), None, "once");
    // Hours of slow tests the cards already ran are not asked for again, in its text nor by the rule for other cards.
    let last = b.card("ISS-003");
    assert!(last.body.contains("30") && !last.body.contains("whole test suite") && !last.body.contains("seluruh tes proyek"), "{}", last.body);
    for english in [true, false] {
        let rule = pack::test_rule(&b.state(), &s, &last, false, english);
        assert!(rule.contains("PASS |") && !rule.contains("whole") && !rule.contains("seluruh"), "{rule}");
    }
    // Nothing broken, nothing changed: there is nothing to review.
    b.folder("ISS-003");
    edit(&b.0, "Rev", |p| { p.cards[2].status = "dikerjakan".into(); p.cards[2].session = "worker".into(); Ok(()) }).unwrap();
    b.send("worker", "ISS-003", "selesai", PASS);
    assert_eq!(b.card("ISS-003").status, "selesai", "{:?}", b.card("ISS-003").notes);
    // More issues afterwards are checked again; one card alone is not.
    edit(&b.0, "Rev", |p| { p.cards.push(card("ISS-004", "P1", &[], "selesai")); Ok(()) }).unwrap();
    assert_eq!(add().as_deref(), Some("ISS-005"));
    let alone = Shop::new("final-one", vec![card("ISS-001", "P1", &[], "selesai")]);
    assert_eq!(edit(&alone.0, "Rev", |p| Ok(pack::add_final_check(&alone.0, p, &s))).unwrap(), None);
}

#[test]
fn stopping_everything_keeps_the_work_and_starts_nothing() {
    let b = shop("stop-all");
    b.carry_on("ISS-001").unwrap();
    edit(&b.0, "Rev", |p| { p.cards.push(Card { reviewer: "rev".into(), ..card("ISS-003", "P1", &[], "review") }); Ok(()) }).unwrap();
    stop_all(&b.0, "Rev").unwrap();
    let p = b.state();
    assert!(!p.orch.running && p.orch.paused && p.orch.halted);
    assert_eq!((p.cards[1].status.as_str(), p.cards[1].session.as_str(), p.cards[1].chain.len()), ("backlog", "", 1));
    assert_eq!((p.cards[2].status.as_str(), p.cards[2].reviewer.as_str(), p.cards[2].ai_waiting), ("review", "", true));
    assert!(b.folder("ISS-002").join("one.txt").is_file());
    tick(&b.0, "Rev").unwrap();
    assert_eq!((b.card("ISS-002").status.as_str(), b.card("ISS-003").reviewer.as_str()), ("backlog", ""));
    // Started again, the package goes on where it stopped.
    assert!(ready(&b.state().cards).contains(&"ISS-002".to_string()));
}
