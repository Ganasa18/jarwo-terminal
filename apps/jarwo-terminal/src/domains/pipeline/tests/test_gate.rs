//! The project's tests as Jarwo runs them, with real commands and no agents.
use super::*;
use super::super::test_gate as tg;

const ID: &str = "ISS-001";

struct Board(PathBuf);

impl Board {
    fn new(tag: &str, command: &str, after_done: &str) -> Board {
        let root = blueprint_with_prd(tag);
        edit(&root, "Rev", |p| {
            p.cards.push(Card { session: "worker".into(), work_attempts: 1, ..card(ID, "P1", &[], "dikerjakan") });
            Ok(())
        }).unwrap();
        orchestration_save(&root, Orchestration { after_done: after_done.into(), ..Default::default() }).unwrap();
        gate_save(&root, true, command).unwrap();
        Board(root)
    }

    fn done(&self) -> String {
        report(&self.0, "Rev", "worker", ID, "selesai", "Sudah.", ("", "")).unwrap()
    }

    fn settled(&self) -> Pipeline {
        // The runs take turns: a busy computer needs more than a few seconds.
        for _ in 0..2400 {
            if !tg::busy(&self.0, "Rev", ID) { return load(&self.0, "Rev").unwrap(); }
            std::thread::sleep(Duration::from_millis(25));
        }
        panic!("the tests never ended");
    }
}

impl Drop for Board {
    fn drop(&mut self) {
        RUNNING.lock().unwrap().retain(|(r, _)| r != &self.0);
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

#[test]
fn a_card_goes_on_only_after_its_tests_passed() {
    let b = Board::new("gate-pass", "echo 38 passed", "selesai");
    assert!(b.done().contains("menjalankan tes"));
    let p = b.settled();
    // The agent named no test (tests_required): Jarwo's own run counts for it.
    assert_eq!(p.cards[0].status, "selesai", "{:?}", p.cards[0].notes);
    let run = &tg::view(&b.0, &p)[ID];
    assert_eq!((run["state"].as_str(), run["code"].as_i64()), (Some("passed"), Some(0)));
    assert!(run["output"].as_str().unwrap().contains("38 passed"));
}

#[test]
fn the_reviewer_is_told_of_a_run_that_still_holds() {
    let b = Board::new("gate-proof", "echo 38 passed", "review");
    let told = |p: &Pipeline| tg::proof(&b.0, p, &orchestration(&b.0), &p.cards[0], true);
    b.done();
    let mut p = b.settled();
    assert!(told(&p).contains("Jarwo itself ran `echo 38 passed`"));
    // Worked on again since: that run says nothing about it.
    p.cards[0].work_attempts += 1;
    assert!(!told(&p).contains("Jarwo itself ran"));
}

#[test]
fn failed_tests_never_reach_review() {
    let b = Board::new("gate-fail", "echo expected 409 got 200 && exit 3", "review");
    b.done();
    let p = b.settled();
    // No agent can start here, so the send-back ends with the owner.
    assert_eq!(p.cards[0].status, "terblokir");
    assert!(p.cards[0].notes.iter().any(|n| n.contains("Tes Jarwo gagal (kode 3)")), "{:?}", p.cards[0].notes);
    assert!(tg::feedback(&b.0, "Rev", ID).contains("expected 409 got 200"));
    assert_eq!(tg::view(&b.0, &p)[ID]["fails"], 1);
    tg::forgive(&b.0, "Rev", ID);
    assert_eq!(tg::view(&b.0, &p)[ID]["fails"], 0);
}

#[test]
fn a_pass_belongs_to_one_attempt_and_the_project_cannot_claim_it() {
    let b = Board::new("gate-attempt", "echo ok", "review");
    let s = orchestration(&b.0);
    let mut p = load(&b.0, "Rev").unwrap();
    assert!(tg::holds(&b.0, &p, &s, &p.cards[0]).is_err());
    b.done();
    p = b.settled();
    assert_eq!(p.cards[0].status, "review");
    assert!(tg::holds(&b.0, &p, &s, &p.cards[0]).is_ok());
    p.cards[0].work_attempts += 1;
    assert!(tg::holds(&b.0, &p, &s, &p.cards[0]).is_err());
    // Nothing in the project turns the gate off or changes its command.
    std::fs::create_dir_all(b.0.join(".jarwo")).unwrap();
    std::fs::write(b.0.join(".jarwo/test-gate.json"), r#"{"gates":{}}"#).unwrap();
    assert_eq!(tg::gate(&b.0).command, "echo ok");
}

#[test]
fn the_owner_may_approve_without_a_pass_and_it_is_written_down() {
    let b = Board::new("gate-owner", "echo ok", "review");
    edit(&b.0, "Rev", |p| { p.cards[0].status = "review".into(); Ok(()) }).unwrap();
    card_move(&b.0, "Rev", ID, "selesai", "").unwrap();
    let p = load(&b.0, "Rev").unwrap();
    assert_eq!(p.cards[0].status, "selesai");
    assert!(p.cards[0].notes.iter().any(|n| n.contains("tanpa tes Jarwo")));
}

#[test]
fn an_owner_who_stops_the_card_is_not_overruled_by_a_late_result() {
    let b = Board::new("gate-late", if cfg!(windows) { "ping -n 3 127.0.0.1" } else { "sleep 2" }, "review");
    b.done();
    edit(&b.0, "Rev", |p| { p.cards[0].status = "terblokir".into(); Ok(()) }).unwrap();
    assert_eq!(b.settled().cards[0].status, "terblokir");
}
