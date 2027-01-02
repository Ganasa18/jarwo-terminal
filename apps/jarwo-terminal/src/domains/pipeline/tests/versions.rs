//! A card's results as versions (versions.rs): the best one is used, and a
//! card gets to Done by itself. Real repos, no agents: where a worker would
//! start, the next report is sent as if it had.
use super::*;
use super::chain::{commit, Shop, PASS};
use super::super::versions::{self, Told};
use crate::domains::workspace::worktrees::git;

const ID: &str = "ISS-001";
const BAD: &str = "BLOCKING | src/login.ts | A wrong password gives no message | seen | criterion 2 | a message | try it";

struct Desk { shop: Shop, dir: PathBuf }

fn told(version: Option<usize>, met: Option<u32>, open: &[&str]) -> Told {
    Told { version, met, open: open.iter().map(|t| t.to_string()).collect(), ..Default::default() }
}

impl Desk {
    fn new(tag: &str) -> Desk {
        let c = Card { session: "worker".into(), work_attempts: 1, criteria: (1..=6).map(|n| format!("c{n}")).collect(), ..card(ID, "P1", &[], "dikerjakan") };
        let shop = Shop::new(tag, vec![c, card("ISS-002", "P1", &[ID], "backlog")]);
        // No agent can start here: reviews wait, and nothing else begins.
        edit(&shop.0, "Rev", |p| { p.orch.running = false; Ok(()) }).unwrap();
        let dir = shop.folder(ID);
        Desk { shop, dir }
    }

    fn card(&self) -> Card { self.shop.card(ID) }

    fn say(&self, who: &str, status: &str, note: &str, told: Told) -> Result<String, String> {
        super::super::tool::report_as(&self.shop.0, "Rev", who, ID, status, note, ("", ""), &told, false)
    }

    /// The worker makes `text` and reports it; then a reviewer has the card.
    fn result(&self, text: &str, met: u32) {
        // A waiting review puts the board on the ticker, which would notice that no session lives.
        RUNNING.lock().unwrap().retain(|(r, _)| r != &self.shop.0);
        edit(&self.shop.0, "Rev", |p| {
            let c = &mut p.cards[0];
            (c.status, c.session) = ("dikerjakan".into(), "worker".into());
            c.work_attempts += 1;
            c.reviewer.clear();
            Ok(())
        }).unwrap();
        commit(&self.dir, "src/login.ts", text);
        self.say("worker", "selesai", PASS, told(None, Some(met), &[])).unwrap();
        assert_eq!(self.card().status, "review", "{:?}", self.card().notes);
        self.shop.under_review(ID);
    }

    /// The reviewer sends it back. There is no agent to start, so the board is
    /// put as `advance` leaves it: the folder at the version to go on from.
    fn back(&self, note: &str, t: Told) {
        edit(&self.shop.0, "Rev", |p| {
            versions::judged(p, ID, "revisi", note, &t);
            versions::go_on_from(&self.shop.0, p, &orchestration(&self.shop.0), ID);
            p.cards[0].revisions += 1;
            p.cards[0].reviewer.clear();
            Ok(())
        }).unwrap();
    }

    fn here(&self) -> String { std::fs::read_to_string(self.dir.join("src/login.ts")).unwrap() }

    fn merged(&self) -> Option<String> { git(&self.shop.0, &["show", "dev/rev:src/login.ts"], 15).ok() }
}

/// The owner's own words: first, revision 1, 2; revision 1 turns out best, so 1 is used.
#[test]
fn the_best_version_is_used_also_when_a_later_one_was_tried() {
    let d = Desk::new("best");
    d.result("first", 4);
    d.back(BAD, told(None, Some(4), &[]));
    d.result("one", 6);
    d.back("BLOCKING | css | Not tidy | seen | c5 | tidy | look", told(None, Some(5), &[]));
    d.result("two", 6);
    let c = d.card();
    assert_eq!(c.versions.iter().map(|v| v.met).collect::<Vec<_>>(), [Some(4), Some(5), Some(6)]);
    assert!(c.versions.iter().all(|v| v.tests == "passed" && v.of == 6));
    assert_eq!(c.versions[1].from, Some(0));
    assert!(d.say("rev", "selesai", PASS, told(Some(9), None, &[])).unwrap_err().contains("0 sampai 2"));
    let why = Told { why: "Revision 2 breaks the photo.".into(), ..told(Some(1), Some(5), &["Photo takes 3 seconds"]) };
    d.say("rev", "selesai", &format!("{PASS}
PASS | security review | nothing new comes in"), why).unwrap();
    let c = d.card();
    assert_eq!((c.status.as_str(), c.used, c.pick_why.as_str()), ("selesai", Some(1), "Revision 2 breaks the photo."), "{:?}", c.notes);
    assert_eq!(d.merged().as_deref().map(str::trim), Some("one"));
    // What was put aside stays in git.
    assert_eq!(git(&d.shop.0, &["show", &format!("{}:src/login.ts", c.versions[2].commit)], 15).unwrap().trim(), "two");
    assert!(git(&d.shop.0, &["for-each-ref", "refs/jarwo/issue/ISS-001"], 15).unwrap().lines().count() >= 3);
}

#[test]
fn a_revision_goes_on_from_the_best_so_far() {
    let d = Desk::new("go-on");
    d.result("first", 5);
    d.back(BAD, told(None, Some(5), &[]));
    assert_eq!(d.here(), "first");
    d.result("worse", 6);
    std::fs::write(d.dir.join("src/login.ts"), "not committed").unwrap();
    d.back(BAD, told(Some(0), Some(2), &[]));
    assert_eq!((d.here().as_str(), d.card().base), ("first", Some(0)));
    assert!(versions::base_rule(&d.card(), true).contains("the first result"));
    d.result("better", 6);
    assert_eq!(d.card().versions[2].from, Some(0));
    assert_eq!(d.card().base, None);
}

/// A reviewer that asks for a fourth revision is asked to choose, and when it does not, Jarwo does.
#[test]
fn after_the_last_revision_a_version_is_used_and_the_rest_is_noted() {
    let d = Desk::new("spent");
    for (n, (text, met)) in [("first", 3), ("one", 5), ("two", 4), ("three", 4)].into_iter().enumerate() {
        d.result(text, met);
        if n < 3 { d.back(BAD, told(Some(n.min(1)), Some(met), &[])); }
    }
    let prompt = versions::review_rule(&d.shop.state(), &d.card(), true);
    assert!(prompt.contains("last revision") && prompt.contains("versi 1 = revision 1"), "{prompt}");
    let asked = d.say("rev", "revisi", BAD, told(Some(1), Some(4), &[])).unwrap();
    assert_eq!(d.card().status, "review", "{asked}");
    d.say("rev", "revisi", BAD, told(Some(1), Some(4), &[])).unwrap();
    let c = d.card();
    assert_eq!((c.status.as_str(), c.used), ("selesai", Some(1)), "{:?}", c.notes);
    assert_eq!(c.left.iter().map(|x| x.text.as_str()).collect::<Vec<_>>(), ["A wrong password gives no message"]);
    assert_eq!(d.merged().as_deref().map(str::trim), Some("one"));
}

#[test]
fn nothing_that_fails_its_tests_is_used() {
    let d = Desk::new("red");
    d.result("first", 3);
    edit(&d.shop.0, "Rev", |p| { p.cards[0].versions[0].tests = "failed".into(); p.cards[0].revisions = MAX_REVISIONS; Ok(()) }).unwrap();
    assert!(d.say("rev", "selesai", PASS, told(Some(0), None, &[])).unwrap_err().contains("tidak lulus tes"));
    d.say("rev", "revisi", BAD, told(None, None, &[])).unwrap();
    d.say("rev", "revisi", BAD, told(None, None, &[])).unwrap();
    assert_eq!(d.card().status, "terblokir");
    assert!(d.merged().is_none());
}

#[test]
fn a_worker_that_gives_up_on_a_revision_leaves_the_version_before_it() {
    let d = Desk::new("gives-up");
    d.result("first", 5);
    d.back(BAD, told(None, Some(5), &[]));
    edit(&d.shop.0, "Rev", |p| { let c = &mut p.cards[0]; c.status = "dikerjakan".into(); c.retries = MAX_RETRIES; Ok(()) }).unwrap();
    let asked = d.say("worker", "terblokir", "REQUIREMENT | Which words?", Told::default()).unwrap();
    assert!(asked.contains("kurang") && d.card().status == "dikerjakan", "{asked}");
    d.say("worker", "terblokir", "REQUIREMENT | Which words?", Told::default()).unwrap();
    let c = d.card();
    assert_eq!((c.status.as_str(), c.used), ("selesai", Some(0)), "{:?}", c.notes);
    assert!(!c.left.is_empty() && ready(&d.shop.state().cards) == ["ISS-002"], "the next card goes on");
}

#[test]
fn a_worker_is_asked_once_for_what_is_missing_in_its_report() {
    let d = Desk::new("asked");
    std::fs::write(d.dir.join("new.txt"), "x").unwrap();
    for (note, line) in [("FAIL | npm test | 1 failed", "gagal"), ("Done.", "hasil tes"), (PASS, "commit")] {
        let reply = d.say("worker", "selesai", note, Told::default()).unwrap();
        assert!(reply.starts_with("Belum diterima") || reply.starts_with("Not accepted yet"), "{line}: {reply}");
        assert_eq!(d.card().status, "dikerjakan");
    }
    d.say("worker", "selesai", PASS, Told::default()).unwrap();
    assert_eq!(d.card().status, "review");
}

/// The chosen version only has to be brought together with the dev branch: no second review.
#[test]
fn a_conflict_after_the_choice_does_not_begin_the_review_again() {
    let d = Desk::new("settled");
    d.result("first", 6);
    edit(&d.shop.0, "Rev", |p| {
        let c = &mut p.cards[0];
        (c.status, c.settled, c.pick, c.merge_conflicts) = ("dikerjakan".into(), true, Some(0), 1);
        c.reviewer.clear();
        Ok(())
    }).unwrap();
    commit(&d.dir, "src/login.ts", "first and theirs");
    d.say("worker", "selesai", PASS, Told::default()).unwrap();
    let c = d.card();
    assert_eq!((c.status.as_str(), c.versions.len(), c.used, c.settled), ("selesai", 1, Some(0), false), "{:?}", c.notes);
    assert_eq!(d.merged().as_deref().map(str::trim), Some("first and theirs"));
}

#[test]
fn qa_that_cannot_go_further_is_noted_on_a_done_card() {
    let d = Desk::new("qa-end");
    d.result("first", 6);
    d.say("rev", "selesai", PASS, told(None, Some(6), &[])).unwrap();
    let s = orchestration(&d.shop.0);
    edit(&d.shop.0, "Rev", |p| {
        p.cards[0].status = "qa".into();
        advance(&d.shop.0, p, &s, ID, Next::Status("terblokir"), "Batas revisi atau QA tercapai.\nBLOCKING | cart | The total is wrong | seen | c1 | right | again");
        assert_eq!((p.cards[0].status.as_str(), p.cards[0].left[0].text.as_str()), ("selesai", "The total is wrong"));
        // Stopped by the owner is stopped.
        p.cards[0].status = "qa".into();
        advance(&d.shop.0, p, &s, ID, Next::Halt, "Sesi dihentikan pemilik.");
        assert_eq!(p.cards[0].status, "terblokir");
        Ok(())
    }).unwrap();
}

#[test]
fn the_owner_picks_a_version_and_goes_on_from_one() {
    let d = Desk::new("owner");
    let s = orchestration(&d.shop.0);
    orchestration_save(&d.shop.0, Orchestration { after_done: "review".into(), ..s }).unwrap();
    d.result("first", 5);
    d.back(BAD, Told::default());
    d.result("one", 4);
    let diff = version_diff(&d.shop.0, "Rev", ID, 1).unwrap();
    assert!(diff["text"].as_str().unwrap().contains("+one"), "{diff}");
    // No agent can start here; the folder is at the version by then.
    assert!(card_revise_from(&d.shop.0, "Rev", ID, "softer", Some(0)).is_err());
    assert_eq!(d.here(), "first");
    card_use(&d.shop.0, "Rev", ID, 1).unwrap();
    let c = d.card();
    assert_eq!((c.status.as_str(), c.used), ("selesai", Some(1)), "{:?}", c.notes);
    assert_eq!(d.merged().as_deref().map(str::trim), Some("one"));
}

#[test]
fn what_is_left_becomes_tasks_or_is_accepted() {
    let d = Desk::new("left");
    let line = |t: &str| Left { text: t.into(), ..Default::default() };
    edit(&d.shop.0, "Rev", |p| {
        p.orch.paused = true;
        for c in &mut p.cards { c.status = "selesai".into(); c.module = "Pay".into(); }
        p.cards[0].left = vec![line("Slow with 1,000 orders"), line("No account here")];
        p.cards[1].left = vec![line("Colour not seen")];
        Ok(())
    }).unwrap();
    left(&d.shop.0, "Rev", "task", ID, 1).unwrap();
    let p = d.shop.state();
    assert_eq!((p.cards[2].title.as_str(), p.cards[2].status.as_str(), p.cards[2].module.as_str()), ("No account here", "backlog", "Pay"));
    assert!(p.cards[2].batch > p.cards[0].batch, "the done card of its module stays done");
    left(&d.shop.0, "Rev", "accept", "", 0).unwrap();
    let p = d.shop.state();
    assert_eq!(p.cards.iter().flat_map(|c| &c.left).map(|x| x.state.as_str()).collect::<Vec<_>>(), ["ok", "task", "ok"]);
    assert_eq!(p.cards.len(), 3);
}

/// No worker could start on what the reviewer asked for, so the best version was
/// used: the card tells of no revision that never was.
#[test]
fn a_revision_that_never_began_is_not_told() {
    let d = Desk::new("never-began");
    d.result("first", 4);
    d.say("rev", "revisi", BAD, told(Some(0), Some(4), &[])).unwrap();
    let c = d.card();
    assert_eq!((c.status.as_str(), c.asked.len()), ("selesai", 0), "{:?}", c.notes);
    let road = summary(&d.shop.0, "Rev")["roads"][0].clone();
    assert_eq!((&road["round"], &road["used"], &road["stops"][1]["state"]), (&json!(0), &json!(0), &json!("done")), "{road}");
}
