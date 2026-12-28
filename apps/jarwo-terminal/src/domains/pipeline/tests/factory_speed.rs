//! What made the dark factory slower than one agent: sessions left open after
//! their part, conflicts found only after the review, context lost on a restart.
use super::*;
use super::convergence::{working, Fixture, ID};
use crate::domains::workspace::worktrees::git;

fn session(id: &str, alive: bool, managed: bool, last_ms: u64) -> sessions::SessionInfo {
    serde_json::from_value(json!({
        "id": id, "title": id, "agent": "claude", "workspace": "x", "cwd": "x", "branch": "", "state": "idle", "detail": "",
        "started_ms": 1, "last_ms": last_ms, "chain": [], "turns": 1, "alive": alive, "managed": managed,
    })).unwrap()
}

#[test]
fn sessions_done_with_their_card_are_spent_and_the_ones_in_use_are_not() {
    let f = Fixture::new("spent", Card { session: "w1".into(), ..working() });
    let step = |change: &dyn Fn(&mut Card)| {
        edit(&f.0, "Rev", |p| { change(&mut p.cards[0]); Ok(()) }).unwrap();
        f.state().cards[0].clone()
    };
    let open = |id: &str| Some(session(id, true, true, 1));
    let c = step(&|c| { c.status = "review".into(); c.reviewer = "r1".into(); });
    assert!(spent(&c, open).is_empty(), "worker and reviewer are both in use");
    // A conflict: a second worker took over, the first review is over.
    let c = step(&|c| { c.status = "dikerjakan".into(); c.session = "w2".into(); c.reviewer.clear(); });
    assert_eq!(spent(&c, open), ["r1", "w1"]);
    // Ended already, or opened again by the owner: not ours to close.
    assert!(spent(&c, |id| Some(session(id, false, true, 1))).is_empty());
    assert!(spent(&c, |id| Some(session(id, true, false, 1))).is_empty());
    // Waiting for the owner: the worker stays for a send-back.
    let c = step(&|c| c.status = "review".into());
    assert_eq!(spent(&c, open), ["r1", "w1"]);
    let c = step(&|c| c.status = "selesai".into());
    assert_eq!(spent(&c, open), ["r1", "w1", "w2"]);
}

/// A repo whose dev branch and issue branch both changed price.txt.
fn diverged(tag: &str, card: Card, theirs: &str) -> Fixture {
    let f = Fixture::new(tag, card);
    orchestration_save(&f.0, Orchestration { after_done: "review".into(), ..Default::default() }).unwrap();
    let run = |args: &[&str]| { git(&f.0, args, 10).unwrap(); };
    run(&["init", "-q"]);
    run(&["config", "user.email", "test@example.org"]);
    run(&["config", "user.name", "Test"]);
    std::fs::write(f.0.join("price.txt"), "one\ntwo\nthree\n").unwrap();
    std::fs::write(f.0.join("other.txt"), "a\n").unwrap();
    run(&["add", "-A"]);
    run(&["commit", "-qm", "base"]);
    let p = f.state();
    run(&["branch", &branches::dev_branch(&p)]);
    run(&["switch", "-qc", &branches::issue_branch(&p.cards[0])]);
    std::fs::write(f.0.join("price.txt"), "one\nISSUE\nthree\n").unwrap();
    run(&["commit", "-qam", "issue"]);
    run(&["switch", "-q", &branches::dev_branch(&p)]);
    std::fs::write(f.0.join("price.txt"), theirs).unwrap();
    std::fs::write(f.0.join("other.txt"), "b\n").unwrap();
    run(&["commit", "-qam", "another card"]);
    f
}

#[test]
fn a_conflict_is_told_to_the_worker_before_any_review() {
    let f = diverged("early-conflict", working(), "one\nDEV\nthree\n");
    let s = orchestration(&f.0);
    let p = f.state();
    let (_, files) = branches::conflicts(&f.0, &s, &p, &p.cards[0]).unwrap();
    assert_eq!(files, ["price.txt"]);
    let send = || report(&f.0, "Rev", "worker", ID, "selesai", "PASS | cargo test | ok", ("", "")).unwrap();
    let reply = send();
    assert!(reply.contains("price.txt"), "{reply}");
    let c = &f.state().cards[0];
    assert_eq!((c.status.as_str(), c.session.as_str(), c.work_attempts, c.merge_conflicts), ("dikerjakan", "worker", 1, 0));
    // The same dev branch is not a reason twice: the report goes on.
    send();
    assert_eq!(f.state().cards[0].status, "review");
}

#[test]
fn changes_that_merge_cleanly_are_no_conflict() {
    let f = diverged("clean-merge", working(), "one\ntwo\nthree\n");
    let s = orchestration(&f.0);
    let p = f.state();
    assert!(branches::conflicts(&f.0, &s, &p, &p.cards[0]).is_none());
    // Branches off: nothing to compare.
    assert!(branches::conflicts(&f.0, &Orchestration { branch_per_issue: false, ..s }, &p, &p.cards[0]).is_none());
}

#[test]
fn only_a_conversation_the_restart_cut_off_is_continued() {
    assert!(recovery::untouched(&session("w", false, true, 999), Some(1_000)));
    assert!(!recovery::untouched(&session("w", false, true, 1_000), Some(1_000)));
    assert!(!recovery::untouched(&session("w", false, true, 999), None));
}
