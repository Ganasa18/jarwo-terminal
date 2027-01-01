//! A review that got no verdict, and reports whose results were not seen:
//! neither may leave a card waiting for the owner in dark factory.
use super::*;
use super::super::convergence as policy;
use super::convergence::{dark, reviewing, working, Fixture, ID};

#[test]
fn results_inside_a_paragraph_count_and_so_do_failures() {
    for (note, passed, failed) in [
        // As ISS-014 of Produksi Video reported it: after a sentence, on one line.
        ("Merged dev into the branch. PASS | cargo test (apps/x) | 529 passed, 0 failed. Not run: ui", true, false),
        ("1 PASS | Benchmark A | 450 frames\n- PASS | npm test | ok", true, false),
        ("0 failed | 12 passed | ok", false, false),
        ("2 FAIL | Benchmark B | black frame", false, true),
        ("| PASS | cargo test | ok |", true, false),
        ("Merged. PASS | cargo test | ok. FAIL | npm test | 2 failed", true, true),
        ("Report as PASS | command | result", false, false),
        ("All good. PASS", false, false),
        ("Tests pass | mostly | fine", false, false),
        ("BYPASS | x | y", false, false),
    ] {
        assert_eq!((policy::passed_check(note), policy::failed_check(note)), (passed, failed), "{note}");
    }
}

/// The reviewer's session is gone or hung: the work is not at fault.
#[test]
fn a_review_without_a_verdict_is_tried_again_then_the_owner_decides() {
    let f = Fixture::new("review-again", reviewing());
    dark(&f);
    let s = orchestration(&f.0);
    let mut p = f.state();
    for n in 1..=MAX_REVIEW_TRIES {
        p.cards[0].reviewer = "gone".into();
        p.cards[0].ai_waiting = false;
        assert!(recover_ended(&f.0, &mut p, &s, &mut Vec::new()));
        let c = &p.cards[0];
        assert_eq!((c.status.as_str(), c.reviewer.as_str(), c.ai_waiting, c.review_tries), ("review", "", true, n));
        assert!(!qa_held(c) && qa_active(&p), "the ticker starts the next reviewer");
    }
    p.cards[0].reviewer = "gone".into();
    let mut tell = Vec::new();
    recover_ended(&f.0, &mut p, &s, &mut tell);
    assert_eq!((p.cards[0].status.as_str(), tell.len()), ("terblokir", 1));
    // A usage limit passes by itself: more tries, each after a wait.
    p.cards[0] = Card { review_tries: MAX_REVIEW_TRIES, ..reviewing() };
    assert!(review_again(&f.0, &mut p, &s, ID, LIMIT_WHY, true).is_none());
    assert!(p.cards[0].ai_waiting && qa_held(&p.cards[0]));
    // No AI review any more: the owner's Review.
    p.cards[0] = reviewing();
    review_again(&f.0, &mut p, &Orchestration::default(), ID, "AI reviewer tidak merespons", false);
    assert_eq!((p.cards[0].status.as_str(), p.cards[0].ai_waiting), ("review", false));
}

/// ISS-019: every try went to the same agent while the level had others.
#[test]
fn a_reviewer_out_of_quota_waits_in_the_queue_instead_of_failing_three_times() {
    let f = Fixture::new("review-out", working());
    dark(&f);
    let mut s = orchestration(&f.0);
    let agents = ["fake-a", "fake-b"].map(|a| levels::LevelAgent { agent: a.into(), ..Default::default() });
    s.models.configs = vec![levels::ModelConfig { name: "one".into(), levels: vec![levels::Level { name: "High".into(), agents: agents.into(), ..Default::default() }] }];
    s.reviewer = "config:one".into();
    let c = working();
    assert!(!reviewer_out(&s, &c));
    out_for("fake-a", "", 40 * 60_000);
    assert!(!reviewer_out(&s, &c), "the level's second agent can review");
    out_for("fake-b", "", 20 * 60_000);
    assert!(reviewer_out(&s, &c));
    let wait = levels::wait(&s, &c, "config:one", levels::Role::Review).unwrap();
    assert!(wait > 19 * 60_000 && wait <= 20 * 60_000, "until the first of them is back");
    let mut p = f.state();
    advance(&f.0, &mut p, &s, ID, Next::AiReview, "PASS | cargo test | ok");
    let c = &p.cards[0];
    assert_eq!((c.status.as_str(), c.reviewer.as_str(), c.ai_waiting, c.review_tries), ("review", "", true, 0));
}

#[test]
fn unblocking_into_review_queues_an_ai_review_only_in_dark_factory() {
    let blocked = || Card { review_tries: MAX_REVIEW_TRIES, ..Card { status: "terblokir".into(), ..working() } };
    for (tag, is_dark, card, queued) in [
        ("unblock-dark", true, blocked(), true),
        ("unblock-semi", false, blocked(), false),
        ("unblock-spent", true, Card { revisions: MAX_REVISIONS, ..blocked() }, false),
        ("unblock-untouched", true, Card { work_attempts: 0, ..blocked() }, false),
    ] {
        let f = Fixture::new(tag, card);
        if is_dark { dark(&f); }
        card_move(&f.0, "Rev", ID, "review", "").unwrap();
        let c = &f.state().cards[0];
        assert_eq!((c.status.as_str(), c.ai_waiting), ("review", queued), "{tag}");
        if queued { assert_eq!(c.review_tries, 0); }
    }
}

/// Nobody waits for the owner here: it is tried again later.
#[test]
fn a_reviewer_that_cannot_start_is_written_on_the_card_and_tried_again() {
    let f = Fixture::new("no-reviewer", working());
    let s = preset("dark", Orchestration { reviewer: "no-such-agent".into(), ..Default::default() });
    let mut p = f.state();
    for n in 1..=2 {
        advance(&f.0, &mut p, &s, ID, Next::AiReview, "PASS | cargo test | ok");
        let c = &p.cards[0];
        assert_eq!((c.status.as_str(), c.reviewer.as_str(), c.ai_waiting, c.review_tries), ("review", "", true, n));
        assert!(qa_held(c) && c.notes.iter().any(|x| x.starts_with("AI reviewer tidak bisa dijalankan (")), "{:?}", c.notes);
    }
}

#[test]
fn every_session_is_told_not_to_leave_tests_running_behind_it() {
    let f = Fixture::new("stay", working());
    let p = f.state();
    let rule = policy::stay(ui_language::agent_language().english());
    assert!(card_prompt(&f.0, &f.0, &p, &p.cards[0], "w", "").contains(rule));
    assert!(policy::instructions(true).contains(policy::stay(true)));
    assert!(policy::instructions(false).contains(policy::stay(false)));
}
