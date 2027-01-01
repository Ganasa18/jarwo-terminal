//! An owner's approval that met a conflict (approval.rs), and a board that
//! stands still behind a blocked card. Real repos, no agents.
use super::*;
use super::chain::{commit, Shop};
use crate::domains::workspace::worktrees::git;

const MERGED: &str = "PASS | cargo test pay | 9 passed";
const OPEN: &str = "Merged.\nENVIRONMENT | no device here | recheck on a phone";

/// The last card of a chain, approved by the owner: its branch conflicts with
/// the dev branch, and a worker is on it, as `card_move` leaves it.
fn conflicted(tag: &str) -> (Shop, PathBuf) {
    let first = Card { session: "worker".into(), work_attempts: 1, ..card("ISS-001", "P1", &[], "dikerjakan") };
    let b = Shop::new(tag, vec![first, card("ISS-002", "P1", &["ISS-001"], "backlog")]);
    let dir = b.folder("ISS-001");
    commit(&dir, "one.txt", "one");
    b.carry_on("ISS-001").unwrap();
    commit(&dir, "price.txt", "issue");
    commit(&dev(&b), "price.txt", "dev");
    edit(&b.0, "Rev", |p| { p.cards[1].approved = true; p.cards[1].merge_conflicts = 1; Ok(()) }).unwrap();
    (b, dir)
}

fn dev(b: &Shop) -> PathBuf {
    branches::qa_dir(&b.0, &orchestration(&b.0), &b.state()).unwrap()
}

fn resolve(dir: &Path) {
    let _ = git(dir, &["merge", "dev/rev"], 30);
    commit(dir, "price.txt", "both");
}

#[test]
fn an_approved_card_is_done_once_its_conflict_is_resolved() {
    let (b, dir) = conflicted("approved");
    let rule = super::super::approval::rule(&b.card("ISS-002"), ui_language::agent_language().english());
    assert!(card_prompt(&b.0, &dir, &b.state(), &b.card("ISS-002"), "worker", "").contains(rule));
    // Not merged yet: the worker hears about the conflict, as always.
    assert!(b.send("worker", "ISS-002", "selesai", MERGED).contains("price.txt"));
    resolve(&dir);
    // What is still open was known when the owner approved.
    b.send("worker", "ISS-002", "terblokir", OPEN);
    assert_eq!(b.card("ISS-002").status, "dikerjakan");
    b.send("worker", "ISS-002", "selesai", MERGED);
    let (one, two) = (b.card("ISS-001"), b.card("ISS-002"));
    assert_eq!((one.status.as_str(), two.status.as_str()), ("selesai", "selesai"), "{:?}", two.notes);
    assert!(!two.approved && two.reviewer.is_empty());
    assert_eq!(std::fs::read_to_string(dev(&b).join("price.txt")).unwrap(), "both");
}

#[test]
fn a_merge_that_is_not_made_stays_blocked() {
    let (b, _) = conflicted("approved-stuck");
    b.send("worker", "ISS-002", "terblokir", OPEN);
    assert_eq!(b.card("ISS-002").status, "terblokir");
}

#[test]
fn a_merge_that_fails_its_tests_is_not_taken_for_done() {
    let (b, dir) = conflicted("approved-red");
    resolve(&dir);
    b.send("worker", "ISS-002", "selesai", "FAIL | cargo test pay | 1 failed");
    assert_eq!(b.card("ISS-002").status, "terblokir");
    assert_eq!(std::fs::read_to_string(dev(&b).join("price.txt")).unwrap(), "dev");
}

#[test]
fn a_blocked_card_says_when_it_needs_the_owner() {
    let (b, _) = conflicted("why-blocked");
    edit(&b.0, "Rev", |p| { p.cards[1].approved = false; Ok(()) }).unwrap();
    // With the owner in Review a question is theirs; in dark factory it is not asked (versions.rs).
    let s = orchestration(&b.0);
    orchestration_save(&b.0, Orchestration { after_done: "review".into(), ..s }).unwrap();
    b.send("worker", "ISS-002", "terblokir", OPEN);
    assert!(b.card("ISS-002").notes.iter().any(|n| n.starts_with("Perlu keputusan atau perbaikan lingkungan dari pemilik.")));
}

/// The first card is in Review, but only the blocked one behind it can move it.
#[test]
fn the_orchestrator_says_so_when_all_wait_for_a_blocked_card() {
    let (b, _) = conflicted("standstill");
    edit(&b.0, "Rev", |p| { p.cards[1].status = "terblokir".into(); Ok(()) }).unwrap();
    super::super::orchestrator::tick(&b.0, "Rev").unwrap();
    let p = b.state();
    assert!(!p.orch.running, "{:?}", p.orch.log);
    assert!(p.orch.log.last().unwrap().contains("ISS-002"), "{:?}", p.orch.log);
}
