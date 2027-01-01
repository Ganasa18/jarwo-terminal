//! Each replay uses a private blueprint. No Docker, CLI agents or provider calls.
use super::*;
use super::super::convergence as policy;
use crate::domains::workspace::worktrees::git;

pub(super) const ID: &str = "ISS-001";

pub(super) struct Fixture(pub(super) PathBuf);

impl Fixture {
    pub(super) fn new(tag: &str, c: Card) -> Self {
        let root = blueprint_with_prd(tag);
        edit(&root, "Rev", |p| {
            p.cards.push(c);
            Ok(())
        }).unwrap();
        Self(root)
    }

    pub(super) fn state(&self) -> Pipeline {
        load(&self.0, "Rev").unwrap()
    }

    fn send(&self, session: &str, status: &str, note: &str) -> String {
        report(&self.0, "Rev", session, ID, status, note, ("", "")).unwrap()
    }
}

impl Drop for Fixture {
    fn drop(&mut self) {
        RUNNING.lock().unwrap().retain(|(r, _)| r != &self.0);
        std::fs::remove_dir_all(&self.0).unwrap();
    }
}

pub(super) fn working() -> Card {
    Card { session: "worker".into(), work_attempts: 1, ..card(ID, "P1", &[], "dikerjakan") }
}

#[test]
fn interrupted_restart_keeps_the_charge_and_blocks_ambiguous_replay() {
    let f = Fixture::new("restart-charge", working());
    let mut p = f.state();
    assert!(reserve_recovery(&mut p, ID));
    recovery::checkpoint(&f.0, &mut p, ID).unwrap();
    let disk = f.state();
    assert_eq!(disk.revision, p.revision);
    assert_eq!(disk.cards[0].recoveries, 1);
    assert_eq!(disk.cards[0].status, "terblokir");
    assert!(disk.cards[0].session.is_empty());
    assert_eq!(p.cards[0].status, "dikerjakan");
    assert!(recovery::brief(&p.cards[0], true).contains("recoveries_left"));
    p.cards[0].session = "replacement".into();
    save(&f.0, &mut p).unwrap();
    assert_eq!(f.state().cards[0].session, "replacement");
}

#[test]
fn missing_pre_restart_assignments_stop_once_without_retrying() {
    let f = Fixture::new("lost-sessions", working());
    let mut board = f.state();
    board.cards.push(Card { id: "r".into(), ..reviewing() });
    board.cards.push(Card { id: "q".into(), status: "qa".into(), tester: "lost-qa".into(), ..working() });
    board.cards.push(Card { id: "waiting".into(), status: "qa".into(), ..working() });
    board.cards.push(Card { id: "recent".into(), updated: 50, ..working() });
    let s = orchestration(&f.0);
    let mut tell = Vec::new();
    assert!(recovery::reconcile(&f.0, &mut board, &s, &mut tell, 50, false));
    for c in &board.cards[..3] {
        assert_eq!(c.status, "terblokir");
        assert_eq!(c.recoveries, 0);
        assert_eq!(c.work_attempts, 1);
    }
    assert_eq!(board.cards[3].status, "qa");
    assert_eq!(board.cards[4].status, "dikerjakan");
    assert!(!recovery::reconcile(&f.0, &mut board, &s, &mut tell, 50, false));
}

#[test]
fn restart_requires_original_checkout_and_branch() {
    let f = Fixture::new("restart-cwd", working());
    let s = orchestration(&f.0);
    let c = working();
    assert!(recovery::directory(&f.0, &s, &c, &f.0, "").is_ok());
    assert!(recovery::directory(&f.0, &s, &c, &f.0, "different").is_err());
    assert!(recovery::directory(&f.0, &s, &c, &f.0.join("docs"), "").is_err());
}

#[test]
fn duplicate_reports_do_not_write_or_invalidate_remote_decisions() {
    let f = Fixture::new("duplicate", working());
    f.send("worker", "selesai", "cargo test OK");
    let before = f.state().revision;
    for _ in 0..3 {
        f.send("worker", "selesai", "cargo test OK");
    }
    assert_eq!(f.state().revision - before, 0);
}

#[test]
fn completed_card_rejects_late_routing_hints() {
    let f = Fixture::new("completed", Card { status: "selesai".into(), ..working() });
    let before = f.state();
    report(&f.0, "Rev", "worker", ID, "selesai", "late", ("vm", "late")).unwrap();
    assert_eq!(f.state().cards[0].qa_hint, "");
    assert_eq!(f.state().revision, before.revision);
}

#[test]
fn qa_cannot_certify_a_different_commit() {
    let f = repo("qa-stale");
    let (qa_revision, verification_tree) = branches::snapshot(&f.0).unwrap();
    edit(&f.0, "Rev", |p| {
        p.cards[0] = Card { tester: "qa1".into(), qa_revision, verification_tree, status: "qa".into(), ..working() };
        Ok(())
    }).unwrap();
    commit(&f, "B");
    f.send("qa1", "selesai", "PASS | price | EUR");
    assert_eq!(f.state().cards[0].status, "terblokir");
    assert!(f.state().cards[0].tester.is_empty());
    let board = open(&f.0, "Rev").unwrap();
    assert_eq!(board["issue_metrics"][0]["stale_reports"], 1);
    assert_eq!(board["pipeline"]["cards"][0]["diagnostics"]["last_report"]["disposition"], "rejected_stale");
}

#[test]
fn qa_cannot_borrow_another_allowance_after_worker_exhaustion() {
    let f = Fixture::new("qa-parent", Card {
        tester: "qa1".into(), recoveries: MAX_LIMIT_TRIES, status: "qa".into(), ..working()
    });
    f.send("qa1", "terblokir", "Service unavailable");
    assert_eq!(f.state().cards[0].status, "terblokir");
    assert_eq!(f.state().cards[0].qa_tries, 0);
}

#[test]
fn passing_benchmark_cannot_override_a_blocking_business_failure() {
    let f = Fixture::new("bad-pass", Card { reviewer: "rev1".into(), status: "review".into(), ..working() });
    f.send("rev1", "selesai", "Benchmark 20% faster\nBLOCKING | checkout | negative price | test fails | total >= 0 | reject | rerun checkout");
    assert_eq!(f.state().cards[0].status, "terblokir");
}

/// ISS-019: a finding without its evidence stopped the card for the owner.
#[test]
fn an_incomplete_report_is_completed_by_the_one_who_wrote_it() {
    let f = Fixture::new("incomplete", reviewing());
    assert!(f.send("rev", "revisi", "BLOCKING | checkout | negative price").contains("BLOCKING"));
    let state = f.state();
    assert_eq!((state.cards[0].status.as_str(), state.cards[0].reviewer.as_str(), state.orch.stuck[0].cause.as_str()), ("review", "rev", "incomplete_report"));
    f.send("rev", "selesai", "Looks good");
    assert_eq!(f.state().cards[0].status, "review");
    // Asked twice already: the owner decides, as before.
    f.send("rev", "revisi", "BLOCKING | checkout | negative price");
    let c = &f.state().cards[0];
    assert_eq!((c.status.as_str(), c.revisions), ("terblokir", 0));
    assert!(c.notes.last().unwrap().contains("Temuan tidak lengkap"));
}

#[test]
fn required_checks_cannot_be_replaced_by_an_empty_direct_pass() {
    let f = Fixture::new("missing-tests", working());
    orchestration_save(&f.0, Orchestration { after_done: "selesai".into(), ..Default::default() }).unwrap();
    f.send("worker", "selesai", "");
    assert_eq!(f.state().cards[0].status, "review");
}

#[test]
fn simple_manual_approval_finishes_without_another_session() {
    let f = Fixture::new("simple", working());
    f.send("worker", "selesai", "cargo test OK");
    assert_eq!(f.state().cards[0].status, "review");
    card_move(&f.0, "Rev", ID, "selesai", "").unwrap();
    tick(&f.0, "Rev").unwrap();
    let c = &f.state().cards[0];
    assert_eq!(c.status, "selesai");
    assert_eq!((c.work_attempts, c.review_attempts, c.qa_attempts), (1, 0, 0));
}

const FAILURE: &str = "BLOCKING | cart.rs:7 | negative total | test_discount got -1 | no debt | clamp at 0 | run test_discount";
const OTHER: &str = "BLOCKING | cart.rs:9 | wrong currency | test_price USD | use EUR | EUR | run test_price";

pub(super) fn reviewing() -> Card {
    Card { status: "review".into(), reviewer: "rev".into(), review_attempts: 1, ..working() }
}

// Stop at the external process boundary. Persist the exact decision and
// simulate a fresh reviewing session without launching a user's CLI.
fn reject(f: &Fixture, evidence: &str) {
    edit(&f.0, "Rev", |p| {
        let next = after_reviewer(&p.cards[0], "revisi");
        let (decision, extra) = policy::decide(&f.0, p, &Orchestration::default(), ID, next, "revisi", evidence);
        assert_eq!(decision, Next::Revise);
        assert_eq!(extra, FAILURE);
        let c = &mut p.cards[0];
        c.revisions += 1;
        c.work_attempts += 1;
        c.findings = extra;
        c.reviewer = "rev2".into();
        Ok(())
    }).unwrap();
}

#[test]
fn independent_completion_reuses_one_note_and_invalidates_corrections() {
    for (tag, who, source, card) in [
        ("history-review", "rev", "review_report", reviewing()),
        ("history-qa", "qa1", "qa_report", Card { tester: "qa1".into(), status: "qa".into(), ..working() }),
    ] {
        let f = Fixture::new(tag, card);
        let note = "PASS | test_discount | total = 0";
        f.send(who, "selesai", note);
        let mut stored = f.state();
        let evidence = |p: &Pipeline| {
            let out: Value = serde_json::from_str(&history::search(p, ID)).unwrap();
            out["hits"][0]["completion_evidence"].clone()
        };
        let result = evidence(&stored);
        assert_eq!(result["source"], source);
        assert_eq!(result["verification"], "agent_reported_unverified");
        assert_eq!(result["applicability"], "historical_only");
        assert_eq!(stored.cards[0].notes.iter().filter(|s| *s == note).count(), 1);
        let key = result["note_ref"].as_str().unwrap();
        let page = history::note_page(&stored.cards[0], "reader", key, 0, None).unwrap();
        assert!(page.contains(note));
        stored.cards[0].criteria.push("new requirement".into());
        assert!(evidence(&stored).is_null());
        stored.cards[0].criteria.pop();
        stored.cards[0].notes.clear();
        assert!(evidence(&stored).is_null());
    }
}

#[test]
fn worker_and_failed_review_cannot_publish_independent_history() {
    let f = Fixture::new("history-worker", working());
    orchestration_save(&f.0, Orchestration { after_done: "selesai".into(), ..Default::default() }).unwrap();
    f.send("worker", "selesai", "PASS | test | result");
    assert!(f.state().cards[0].completion_evidence.is_none());
    let f = Fixture::new("history-blocked", reviewing());
    f.send("rev", "selesai", "FAIL | test | result");
    assert!(f.state().cards[0].completion_evidence.is_none());
}

#[test]
fn one_targeted_correction_then_early_acceptance() {
    let f = Fixture::new("correct", reviewing());
    reject(&f, &format!("{FAILURE}\nSUGGESTION | rename cart"));
    f.send("rev2", "selesai", "PASS | test_discount | total = 0");
    let c = &f.state().cards[0];
    assert_eq!(c.status, "selesai");
    assert_eq!((c.revisions, c.recoveries, c.work_attempts), (1, 1, 2));
    assert!(c.findings.is_empty() && c.rejections[0].resolved);
    assert!(c.notes[c.rejections[0].note].contains("SUGGESTION"));
}

#[test]
fn same_test_failure_with_reworded_advice_cannot_continue() {
    let f = Fixture::new("repeat", reviewing());
    reject(&f, FAILURE);
    f.send("rev2", "revisi", &FAILURE.replace("clamp at 0", "try another clamp").replace("test_discount got", "TEST_DISCOUNT  got"));
    let c = &f.state().cards[0];
    assert_eq!(c.status, "terblokir");
    assert_eq!(c.recoveries, 1);
    assert!(c.notes.last().unwrap().contains("BLOCKING baru"));
}

#[test]
fn resolved_evidence_cannot_be_reopened_but_a_new_failure_can() {
    let f = Fixture::new("resolved", reviewing());
    reject(&f, FAILURE);
    f.send("rev2", "selesai", "PASS | test_discount | total = 0");
    let c = &f.state().cards[0];
    let s = Orchestration::default();
    assert!(policy::correction(c, &s, FAILURE).is_err());
    assert_eq!(policy::correction(c, &s, &format!("{FAILURE}\n{OTHER}")).unwrap(), OTHER);
}

#[test]
fn all_failed_proposals_stop_at_the_shared_rework_limit() {
    let f = Fixture::new("all-fail", Card { qa_fails: 1, revisions: 1, ..reviewing() });
    f.send("rev", "revisi", OTHER);
    let c = &f.state().cards[0];
    assert_eq!(c.status, "terblokir");
    assert!(c.notes.last().unwrap().contains("Batas perbaikan"));
    assert_eq!(c.work_attempts, 1);
}

#[test]
fn qa_environment_failure_never_rewrites_application_code() {
    let f = Fixture::new("infra", Card { tester: "qa1".into(), status: "qa".into(), ..working() });
    f.send("qa1", "terblokir", "ENVIRONMENT | missing Docker socket");
    let c = &f.state().cards[0];
    assert_eq!(c.status, "terblokir");
    assert!(c.tester.is_empty());
    assert_eq!((c.qa_tries, c.qa_fails, c.work_attempts), (0, 0, 1));
}

#[test]
fn no_rework_for_preferences_or_incomplete_findings() {
    for note in ["", "BLOCKING | style", "NON_BLOCKING | style", "SUGGESTION | unrelated", "INFORMATIONAL | docs"] {
        assert!(policy::correction(&reviewing(), &Orchestration::default(), note).is_err());
    }
}

#[test]
fn budget_survives_restart_and_reviewer_cannot_spawn_another_worker() {
    let f = Fixture::new("nested", Card { recoveries: MAX_LIMIT_TRIES, ..reviewing() });
    f.send("rev", "revisi", FAILURE);
    let c = &f.state().cards[0];
    assert_eq!(c.status, "terblokir");
    assert_eq!((c.work_attempts, c.recoveries), (1, MAX_LIMIT_TRIES));
    assert!(c.notes.last().unwrap().contains("Batas pemulihan"));
}

#[test]
fn interruption_cannot_repeat_forever() {
    let f = Fixture::new("interruption", working());
    tick(&f.0, "Rev").unwrap();
    let c = &f.state().cards[0];
    assert_eq!(c.status, "backlog");
    assert!(c.hold_until > 0 && c.recoveries == 1);
    edit(&f.0, "Rev", |p| {
        p.cards[0].session = "another-interrupted".into();
        p.cards[0].status = "dikerjakan".into();
        Ok(())
    }).unwrap();
    tick(&f.0, "Rev").unwrap();
    assert_eq!(f.state().cards[0].status, "terblokir");
    assert!(ready(&f.state().cards).is_empty());
}

#[test]
fn disabling_optional_routes_preserves_direct_completion() {
    let f = Fixture::new("direct", working());
    orchestration_save(&f.0, Orchestration {
        after_done: "selesai".into(), tests_required: false, branch_per_issue: false, ..Default::default()
    }).unwrap();
    f.send("worker", "selesai", "Updated docs");
    let c = &f.state().cards[0];
    assert_eq!(c.status, "selesai");
    assert_eq!(c.work_attempts + c.review_attempts + c.qa_attempts, 1);
}

pub(super) fn dark(f: &Fixture) {
    orchestration_save(&f.0, preset("dark", Orchestration { reviewer: "test".into(), ..Default::default() })).unwrap();
}

#[test]
fn ambiguous_requirement_waits_for_a_decision() {
    let f = Fixture::new("clarify", working());
    dark(&f);
    f.send("worker", "terblokir", "REQUIREMENT | Which tax region applies?");
    let c = &f.state().cards[0];
    assert!(c.notes.last().unwrap().contains("Which tax region"));
    assert_eq!(c.status, "terblokir");
    assert_eq!(c.recoveries, 0);
}

#[test]
fn transient_report_has_one_delayed_retry() {
    let f = Fixture::new("transient", working());
    dark(&f);
    f.send("worker", "terblokir", "TRANSIENT | provider timeout");
    let c = &f.state().cards[0];
    assert_eq!(c.status, "backlog");
    assert!(ready(&f.state().cards).is_empty());
    assert_eq!((c.recoveries, c.retries), (1, 1));
    assert_eq!(after_worker(&orchestration(&f.0), c, "terblokir"), Next::Status("terblokir"));
}

#[test]
fn same_status_move_cannot_restart_stopped_orchestration() {
    let f = Fixture::new("nodrag", working());
    let before = f.state().revision;
    card_move(&f.0, "Rev", ID, "dikerjakan", "").unwrap();
    assert!(!f.state().orch.running);
    assert_eq!(f.state().revision, before);
}

#[test]
fn concurrent_cancellation_detaches_only_stopped_assignments() {
    let f = Fixture::new("cancel", working());
    edit(&f.0, "Rev", |p| {
        p.cards.extend([
            Card { id: "ISS-002".into(), tester: "qa".into(), status: "qa".into(), ..working() },
            Card { id: "ISS-003".into(), session: "other".into(), ..working() },
        ]);
        let mut tell = vec![];
        let stopped = |session: &str| matches!(session, "worker" | "qa");
        assert!(cancel_stopped(&f.0, p, &Orchestration::default(), &mut tell, stopped));
        assert!(!cancel_stopped(&f.0, p, &Orchestration::default(), &mut tell, stopped));
        assert_eq!(tell.len(), 2);
        assert_eq!(busy(p), 1);
        Ok(())
    }).unwrap();
    let p = f.state();
    assert_eq!(p.cards[2].session, "other");
    assert!(p.cards[..2].iter().all(|c| c.status == "terblokir" && c.tester.is_empty() && c.recoveries == 0));
    assert!(ready(&p.cards).is_empty());
    assert!(report(&f.0, "Rev", "worker", ID, "selesai", "", ("", "")).is_err());
}

fn repo(tag: &str) -> Fixture {
    let f = Fixture::new(tag, reviewing());
    orchestration_save(&f.0, Orchestration { branch_per_issue: false, ..Default::default() }).unwrap();
    git(&f.0, &["init", "-q"], 10).unwrap();
    git(&f.0, &["config", "user.email", "test@example.org"], 10).unwrap();
    git(&f.0, &["config", "user.name", "Test"], 10).unwrap();
    // Commit the fixture's initial state so only the proposed edits are dirty.
    git(&f.0, &["add", "-A"], 10).unwrap();
    commit(&f, "A");
    f
}

fn commit(f: &Fixture, contents: &str) -> (String, String) {
    std::fs::write(f.0.join("price.txt"), contents).unwrap();
    git(&f.0, &["add", "price.txt"], 10).unwrap();
    git(&f.0, &["commit", "--allow-empty", "-qm", contents], 10).unwrap();
    branches::snapshot(&f.0).unwrap()
}

fn assign_review(f: &Fixture) {
    let (head, tree) = branches::snapshot(&f.0).unwrap();
    edit(&f.0, "Rev", |p| {
        p.cards[0].review_revision = head;
        p.cards[0].verification_tree = tree;
        p.cards[0].verification_context = policy::context(&f.0, p, &p.cards[0])?;
        Ok(())
    }).unwrap();
}

#[test]
fn equivalent_commits_share_the_same_proposal_fingerprint() {
    let f = repo("equivalent");
    let (h1, a) = branches::snapshot(&f.0).unwrap();
    let (h2, b) = commit(&f, "A");
    assert_ne!(h1, h2);
    assert_eq!(a, b);
}

#[test]
fn alternating_proposals_stop_before_another_review() {
    let f = repo("alternating");
    let (_, a) = branches::snapshot(&f.0).unwrap();
    let (_, b) = commit(&f, "B");
    assert_ne!(a, b);
    commit(&f, "A");
    edit(&f.0, "Rev", |p| {
        let mut c = working();
        for tree in [a, b] {
            c.rejections.push(Rejection { tree, note: c.notes.len(), source: "review".into(), resolved: false });
            c.notes.push(FAILURE.into());
        }
        p.cards[0] = c;
        Ok(())
    }).unwrap();
    f.send("worker", "selesai", "cargo test OK");
    let c = &f.state().cards[0];
    assert_eq!(c.status, "terblokir");
    assert_eq!(c.review_attempts, 0);
    assert!(c.notes.last().unwrap().contains("versi yang ditolak"));
}

#[test]
fn changing_uncommitted_content_invalidates_a_review() {
    let f = repo("dirty");
    std::fs::write(f.0.join("price.txt"), "before").unwrap();
    assign_review(&f);
    std::fs::write(f.0.join("price.txt"), "after").unwrap();
    f.send("rev", "selesai", "PASS | test_price | EUR");
    assert_eq!(f.state().cards[0].status, "terblokir");
}

#[test]
fn stable_revision_survives_pipeline_writes_without_extra_agents() {
    let f = repo("stable");
    assign_review(&f);
    edit(&f.0, "Rev", |p| { p.log("another card moved"); Ok(()) }).unwrap();
    f.send("rev", "selesai", "PASS | test_price | EUR");
    let c = &f.state().cards[0];
    assert_eq!(c.status, "selesai");
    assert_eq!((c.work_attempts, c.review_attempts, c.qa_attempts, c.recoveries), (1, 1, 0, 0));
}

#[test]
fn concurrent_duplicate_completion_consumes_one_revision() {
    let f = Fixture::new("race", working());
    let before = f.state().revision;
    std::thread::scope(|scope| {
        for _ in 0..4 {
            scope.spawn(|| f.send("worker", "selesai", "cargo test OK"));
        }
    });
    assert_eq!(f.state().revision, before + 1);
    assert_eq!(f.state().cards[0].status, "review");
}

#[test]
fn repeated_start_report_and_cleared_generator_are_inert() {
    let f = Fixture::new("replay", working());
    let before = f.state().revision;
    f.send("worker", "dikerjakan", "");
    assert_eq!(f.state().revision, before);
    edit(&f.0, "Rev", |p| {
        p.issue_session = "generator".into();
        p.cards[0].status = "selesai".into();
        Ok(())
    }).unwrap();
    cards_clear(&f.0, "Rev").unwrap();
    assert!(f.state().issue_session.is_empty());
    assert!(submit_issues(&f.0, "Rev", "generator", &[json!({"judul": "stale"})]).is_err());
    assert!(f.state().cards.is_empty());
}

#[test]
fn removing_a_test_requires_owner_review_but_adding_coverage_is_allowed() {
    let f = repo("checks");
    let p = f.state();
    let dev = branches::dev_branch(&p);
    git(&f.0, &["branch", &dev], 10).unwrap();
    let test = f.0.join("price.test.ts");
    std::fs::write(&test, "assert(total >= 0);\n").unwrap();
    git(&f.0, &["add", "price.test.ts"], 10).unwrap();
    git(&f.0, &["commit", "-qm", "coverage"], 10).unwrap();
    let (head, tree) = branches::snapshot(&f.0).unwrap();
    let c = Card { review_revision: head.clone(), verification_tree: tree, ..reviewing() };
    let settings = Orchestration::default();
    let dirty = Card { verification_tree: "dirty-local".into(), ..c.clone() };
    assert!(branches::checked_change(&f.0, &settings, &p, &dirty, "").unwrap_err().contains("commit"));
    assert_eq!(branches::checked_change(&f.0, &settings, &p, &c, "").unwrap(), Some(head));
    git(&f.0, &["branch", "-f", &dev], 10).unwrap();
    std::fs::write(&test, "// skipped\n").unwrap();
    git(&f.0, &["commit", "-am", "weaken"], 10).unwrap();
    let (head, tree) = branches::snapshot(&f.0).unwrap();
    let c = Card { review_revision: head, verification_tree: tree, ..reviewing() };
    let reason = branches::checked_change(&f.0, &settings, &p, &c, "").unwrap_err();
    assert!(reason.contains("price.test.ts"));
}

#[test]
fn a_direct_pass_needs_an_observation_and_no_conflicting_failure() {
    for (index, note, status) in [
        (0, "done", "review"),
        (1, "PASS | checkout | 2ms\nFAIL | refund | missing", "terblokir"),
        (2, "PASS | checkout | total = 12", "selesai"),
    ] {
        let f = Fixture::new(&format!("evidence-{index}"), working());
        orchestration_save(&f.0, Orchestration { after_done: "selesai".into(), ..Default::default() }).unwrap();
        f.send("worker", "selesai", note);
        assert_eq!(f.state().cards[0].status, status);
    }
}

#[test]
fn implementation_retry_requires_a_different_action_and_recheck() {
    let f = Fixture::new("implementation", working());
    let mut p = f.state();
    let s = preset("dark", Orchestration::default());
    for reason in ["it broke", "IMPLEMENTATION | error", "ENVIRONMENT | no compiler"] {
        let (next, _) = policy::decide(&f.0, &mut p, &s, ID, Next::Retry, "terblokir", reason);
        assert_eq!(next, Next::Status("terblokir"));
    }
    assert_eq!(p.cards[0].recoveries, 0);
    let reason = "IMPLEMENTATION | E0308 | convert the input to u64 | cargo check";
    assert_eq!(policy::decide(&f.0, &mut p, &s, ID, Next::Retry, "terblokir", reason).0, Next::Retry);
    assert_eq!(p.cards[0].recoveries, 1);
}

#[test]
fn shared_checkout_serializes_writers() {
    let f = Fixture::new("shared", working());
    let mut p = f.state();
    let s = Orchestration { branch_per_issue: false, ..Default::default() };
    assert!(branches::shared_busy(&f.0, &s, &p));
    p.cards[0] = reviewing();
    assert!(branches::shared_busy(&f.0, &s, &p));
    p.cards[0].reviewer.clear();
    assert!(!branches::shared_busy(&f.0, &s, &p));
}

#[test]
fn changed_acceptance_criteria_cannot_inherit_a_verdict() {
    let f = Fixture::new("criteria", reviewing());
    assign_review(&f);
    edit(&f.0, "Rev", |p| {
        p.cards[0].criteria.push("support tax exemptions".into());
        Ok(())
    }).unwrap();
    f.send("rev", "selesai", "PASS | checkout | tax included");
    let c = &f.state().cards[0];
    assert_eq!(c.status, "terblokir");
    assert!(c.notes.last().unwrap().contains("Kriteria"));
}

#[test]
fn managed_merge_uses_the_verified_commit_even_if_the_branch_moves() {
    let f = repo("pin");
    let p = f.state();
    let c = &p.cards[0];
    let dev = branches::dev_branch(&p);
    let issue = branches::issue_branch(c);
    git(&f.0, &["switch", "-c", &dev], 10).unwrap();
    let tree = f.0.join("test-worktree");
    git(&f.0, &["worktree", "add", "-b", &issue, tree.to_str().unwrap()], 10).unwrap();
    let update = |contents: &str| {
        std::fs::write(tree.join("price.txt"), contents).unwrap();
        git(&tree, &["commit", "-am", contents], 10).unwrap();
    };
    update("approved");
    let (head, fingerprint) = branches::snapshot(&tree).unwrap();
    let c = Card { review_revision: head, verification_tree: fingerprint, ..c.clone() };
    let s = Orchestration::default();
    assert!(policy::stale(&f.0, &p, &s, &c, false).is_none());
    let approved = branches::checked_change(&f.0, &s, &p, &c, "").unwrap().unwrap();
    update("unreviewed");
    assert!(policy::stale(&f.0, &p, &s, &c, false).is_some());
    branches::merge(&f.0, &s, &p, &c, Some(&approved)).unwrap();
    assert_eq!(std::fs::read_to_string(f.0.join("price.txt")).unwrap(), "approved");
    assert_eq!(std::fs::read_to_string(tree.join("price.txt")).unwrap(), "unreviewed");
}

#[test]
fn full_waiting_queue_can_identify_only_its_prerequisites() {
    let p = Pipeline { cards: vec![
        card("C", "P1", &["B"], "dikerjakan"),
        card("B", "P1", &["A"], "backlog"),
        card("A", "P1", &[], "backlog"),
        card("D", "P0", &[], "backlog"),
    ], ..Default::default() };
    let candidates: Vec<_> = ready(&p.cards).into_iter().filter(|id| prerequisite(&p, id)).collect();
    assert_eq!(candidates, ["A"]);
}

#[test]
fn security_unavailable_retains_independent_gates_and_never_retries() {
    use crate::domains::security::{Mode, TEST_MODE};
    for (tag, mode, expected) in [("off", Mode::Off, "selesai"), ("advice", Mode::Advisory, "selesai"), ("enforce", Mode::Enforce, "review")] {
        TEST_MODE.set(mode);
        let f = Fixture::new(tag, working());
        orchestration_save(&f.0, Orchestration { after_done: "selesai".into(), ..Default::default() }).unwrap();
        // No applicable source => incomplete. No real scanner needed.
        f.send("worker", "selesai", "PASS | price | EUR");
        let p = f.state();
        let c = &p.cards[0];
        assert_eq!(c.status, expected);
        assert_eq!(c.recoveries, 0);
        assert_eq!(c.notes.iter().any(|n| n.starts_with("Safe Anything ")), mode != Mode::Off);
        f.send("worker", "selesai", "PASS | price | EUR");
        assert_eq!(p.revision, f.state().revision);
        if mode == Mode::Enforce {
            assert!(card_move(&f.0, "Rev", ID, "selesai", "").is_err());
        }
    }
    TEST_MODE.set(Mode::Off);
}

#[test]
#[ignore = "requires the pinned Windows CLI and JARWO_TEST_SAFE_EXE"]
fn security_offline_review_owner_and_independent_qa() {
    use crate::domains::security::{Mode, TEST_MODE};
    TEST_MODE.set(Mode::Enforce);
    let f = Fixture::new("offline-security", working());
    std::fs::write(f.0.join("a.py"), "password = \"synthetic-example-12345678\"").unwrap();
    let mut settings = Orchestration { after_done: "selesai".into(), ..Default::default() };
    settings.qa.enabled = true;
    settings.qa.route = "all".into();
    orchestration_save(&f.0, settings).unwrap();
    f.send("worker", "selesai", "PASS | price | EUR");
    let c = &f.state().cards[0];
    assert_eq!(c.status, "review");
    assert!(c.notes.iter().any(|n| n.contains("secret.hardcoded-password")));
    assert!(!c.notes.join("").contains("synthetic-example"));
    card_move(&f.0, "Rev", ID, "selesai", "").unwrap();
    assert_eq!(f.state().cards[0].status, "qa");
    edit(&f.0, "Rev", |p| { p.cards[0].tester = "qa1".into(); Ok(()) }).unwrap();
    f.send("qa1", "selesai", "PASS | price | EUR");
    let done = &f.state().cards[0];
    assert_eq!(done.status, "selesai");
    assert_eq!(done.recoveries, 0);
    assert_eq!(done.security_revision, c.security_revision);
    TEST_MODE.set(Mode::Off);
}

#[test]
fn owner_can_make_agents_forget_a_note_or_a_card_and_bring_it_back() {
    let f = Fixture::new("memory-forget", reviewing());
    let note = "PASS | test_refund | idempotency key reused";
    f.send("rev", "selesai", note);
    let hits = |p: &Pipeline, q: &str| serde_json::from_str::<Value>(&history::search(p, q)).unwrap()["hits"].clone();
    let listed = memory_list(&f.0, "").unwrap();
    assert_eq!(listed["enabled"], true);
    let card = &listed["cards"][0];
    assert_eq!((card["blueprint"].as_str(), card["id"].as_str()), (Some("Rev"), Some(ID)));
    let entry = card["notes"].as_array().unwrap().iter().find(|n| n["text"] == note).unwrap();
    assert_eq!(entry["evidence"], "review");
    let key = entry["ref"].as_str().unwrap().to_string();

    memory_forget(&f.0, "Rev", ID, &key, true).unwrap();
    let p = f.state();
    assert!(hits(&p, "idempotency key reused")[0]["note_ref"].is_null());
    assert!(hits(&p, ID)[0]["completion_evidence"].is_null());
    assert!(history::note_page(&p.cards[0], "reader", &key, 0, None).is_err());
    let mut prompt = String::new();
    history::review_context(&mut prompt, &p.cards[0], None, true);
    assert!(!prompt.contains(note));
    let found = memory_list(&f.0, "idempotency").unwrap();
    assert!(found["cards"][0]["notes"].as_array().unwrap().iter().any(|n| n["ref"] == key.as_str() && n["forgotten"] == true));

    memory_forget(&f.0, "Rev", ID, "", true).unwrap();
    assert!(hits(&f.state(), ID).as_array().unwrap().is_empty());
    assert_eq!(memory_list(&f.0, "").unwrap()["cards"][0]["forgotten"], true);

    memory_forget(&f.0, "Rev", ID, "", false).unwrap();
    memory_forget(&f.0, "Rev", ID, &key, false).unwrap();
    let p = f.state();
    assert!(p.cards[0].forgotten.is_empty());
    assert_eq!(hits(&p, ID)[0]["completion_evidence"]["source"], "review_report");
    assert!(memory_forget(&f.0, "Rev", ID, "0-stale", true).is_err());

    orchestration_save(&f.0, Orchestration { memory: false, ..Default::default() }).unwrap();
    assert_eq!(memory_list(&f.0, "").unwrap()["enabled"], false);
}

#[test]
fn owner_cannot_send_an_unready_card_to_integration_qa() {
    let f = Fixture::new("deps-qa", card(ID, "P1", &["B"], "backlog"));
    edit(&f.0, "Rev", |p| {
        p.cards.push(card("B", "P1", &[], "qa"));
        Ok(())
    }).unwrap();
    let rev = f.state().revision;
    assert!(card_move(&f.0, "Rev", ID, "qa", "").unwrap_err().contains("Tunggu B"));
    assert_eq!(f.state().revision, rev);
}

#[test]
fn required_worker_report_precedes_ai_review_and_vm_classification() {
    let f = Fixture::new("ai-required", working());
    let mut p = f.state();
    let settings = Orchestration { tests_required: true, ..Default::default() };
    let (next, _) = policy::decide(&f.0, &mut p, &settings, ID, Next::AiReview, "selesai", "done");
    assert_eq!(next, Next::Status("review"));
}

#[test]
fn direct_completion_is_unverified_and_replays_do_not_charge_twice() {
    let f = Fixture::new("claim-only", working());
    orchestration_save(&f.0, Orchestration { after_done: "selesai".into(), ..Default::default() }).unwrap();
    let note = "PASS | cargo test | claimed-secret";
    f.send("worker", "selesai", note);
    let board = f.state();
    f.send("worker", "selesai", note);
    assert_eq!(board.revision, f.state().revision);
    let d = serde_json::to_value(&board.cards[0]).unwrap()["diagnostics"].clone();
    assert_eq!(d["last_report"]["verification"], "agent_reported_unverified");
    assert_eq!(d["last_vm_route"], "skipped");
    assert!(!d.to_string().contains("claimed-secret"));
    assert_eq!(open(&f.0, "Rev").unwrap()["issue_metrics"][0]["first_pass"], true);
}

#[test]
fn failed_desktop_build_blocks_claim_without_automatic_retry() {
    let session = "tester-failed-desktop";
    let vm = "fixture-desktop-build";
    let f = Fixture::new("desktop-claim", Card {
        tester: session.into(), vm: vm.into(), status: "qa".into(), ..working()
    });
    crate::domains::qa::with_failed_job(session, vm, || {
        f.send(session, "selesai", "PASS | desktop | opened");
    });
    let c = &f.state().cards[0];
    assert_eq!(c.status, "terblokir");
    assert_eq!(c.recoveries, 0);
    assert!(c.completion_evidence.is_none());
    let d = serde_json::to_value(c).unwrap();
    let receipt = &d["diagnostics"]["last_desktop_build"];
    assert_eq!(receipt["execution_id"], session);
    assert_eq!(receipt["command_status"], "executed_failed");
    assert_eq!(receipt["issue_id"], ID);
}
