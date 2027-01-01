//! Cards one worker does in a row (chain.rs) and existing tests a card edits
//! (test_edits.rs), on real repos and without agents.
use super::*;
use super::super::chain as line;
use super::super::test_gate as tg;
use crate::domains::workspace::worktrees::{self, git};

/// A repo with a board in dark factory, and the first card's folder.
pub(super) struct Shop(pub(super) PathBuf);

fn run(dir: &Path, args: &[&str]) -> String {
    git(dir, args, 30).unwrap()
}

fn write(dir: &Path, file: &str, text: &str) {
    let path = dir.join(file);
    std::fs::create_dir_all(path.parent().unwrap()).unwrap();
    std::fs::write(path, text).unwrap();
}

pub(super) fn commit(dir: &Path, file: &str, text: &str) {
    write(dir, file, text);
    run(dir, &["add", "-A"]);
    run(dir, &["commit", "-qm", file]);
}

const TESTS: &str = "#[test]\nfn pays() { assert_eq!(1, 1); }\n#[test]\nfn refunds() { assert_eq!(2, 2); }\n";

impl Shop {
    pub(super) fn new(tag: &str, cards: Vec<Card>) -> Shop {
        std::env::set_var("JARWO_WORKTREES", std::env::temp_dir().join(format!("jarwo-test-home-{}", std::process::id())));
        let root = blueprint_with_prd(tag);
        std::fs::write(spec::folder(&root, "Rev").unwrap().join("USER_FLOW.md"), "# Alur").unwrap();
        orchestration_save(&root, preset("dark", Orchestration { executor: "test".into(), reviewer: "test".into(), branch_per_issue: true, ..Default::default() })).unwrap();
        edit(&root, "Rev", |p| {
            for r in [&mut p.prd, &mut p.alur] { r.status = "disetujui".into(); }
            p.ui.status = "dilewati".into();
            p.orch.running = true;
            p.cards = cards;
            Ok(())
        }).unwrap();
        run(&root, &["init", "-q", "-b", "main"]);
        run(&root, &["config", "user.email", "test@example.org"]);
        run(&root, &["config", "user.name", "Test"]);
        write(&root, ".gitignore", "build/\ndocs/\n.jarwo/\n");
        write(&root, "src/pay/tests.rs", TESTS);
        run(&root, &["add", "-A"]);
        run(&root, &["commit", "-qm", "start"]);
        Shop(root)
    }

    pub(super) fn state(&self) -> Pipeline { load(&self.0, "Rev").unwrap() }

    pub(super) fn card(&self, id: &str) -> Card { self.state().cards.into_iter().find(|c| c.id == id).unwrap() }

    pub(super) fn folder(&self, id: &str) -> PathBuf { branches::card_dir(&self.0, &orchestration(&self.0), &self.state(), &self.card(id)).unwrap() }

    /// The worker reports `id` done, as `tool.rs` hands it on.
    pub(super) fn carry_on(&self, id: &str) -> Option<String> {
        let s = orchestration(&self.0);
        edit(&self.0, "Rev", |p| Ok(line::carry_on(&self.0, p, &s, id, "PASS | cargo test | 9 passed", Some(worker()), None))).unwrap()
    }

    pub(super) fn send(&self, session: &str, id: &str, status: &str, note: &str) -> String {
        report(&self.0, "Rev", session, id, status, note, ("", "")).unwrap()
    }

    /// An AI reviewer on the card, as `start_reviewer` leaves it.
    pub(super) fn under_review(&self, id: &str) {
        let c = self.card(id);
        let (head, tree) = branches::snapshot(&self.folder(id)).unwrap();
        edit(&self.0, "Rev", |p| {
            let context = super::super::convergence::context(&self.0, p, &c)?;
            let c = p.cards.iter_mut().find(|c| c.id == id).unwrap();
            c.status = "review".into();
            c.reviewer = "rev".into();
            (c.review_revision, c.verification_tree, c.verification_context) = (head, tree, context);
            Ok(())
        }).unwrap();
    }
}

impl Drop for Shop {
    fn drop(&mut self) {
        RUNNING.lock().unwrap().retain(|(r, _)| r != &self.0);
        for id in ["ISS-001", "ISS-002", "ISS-003", "ISS-004", "ISS-005"] {
            if let Some(dir) = worktrees::checked_out(&self.0, &format!("issue/{id}")) { let _ = worktrees::release(&dir); }
        }
        if let Some(dir) = worktrees::checked_out(&self.0, "dev/rev") { let _ = worktrees::release(&dir); }
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

fn worker() -> sessions::SessionInfo {
    serde_json::from_value(json!({
        "id": "worker", "title": "ISS-001", "agent": "test", "workspace": "x", "cwd": "x", "branch": "", "state": "busy", "detail": "",
        "started_ms": 1, "last_ms": 1, "chain": [], "turns": 1, "alive": true, "managed": true,
    })).unwrap()
}

fn first() -> Card {
    Card { session: "worker".into(), work_attempts: 1, ..card("ISS-001", "P1", &[], "dikerjakan") }
}

#[test]
fn the_worker_goes_on_only_when_one_card_waited() {
    let board = |cards: Vec<Card>| Pipeline { cards, ..Default::default() };
    let s = Orchestration::default();
    let next = |p: &Pipeline| line::follower(p, &s, &p.cards[0]).map(|c| c.id.clone());
    assert_eq!(next(&board(vec![first(), card("B", "P1", &["ISS-001"], "backlog"), card("C", "P0", &[], "backlog")])).as_deref(), Some("B"));
    // Two that waited run side by side; one that waits for more is not ready.
    assert_eq!(next(&board(vec![first(), card("B", "P1", &["ISS-001"], "backlog"), card("C", "P1", &["ISS-001"], "backlog")])), None);
    assert_eq!(next(&board(vec![first(), card("B", "P1", &["ISS-001", "C"], "backlog"), card("C", "P1", &[], "dikerjakan")])), None);
    assert_eq!(next(&board(vec![first(), card("B", "P1", &["ISS-001", "C"], "backlog"), card("C", "P1", &[], "selesai")])).as_deref(), Some("B"));
    let held = Card { hold_until: u64::MAX, ..card("B", "P1", &["ISS-001"], "backlog") };
    assert_eq!(next(&board(vec![first(), held])), None);
}

#[test]
fn a_chain_is_worked_on_one_branch_and_reviewed_once() {
    let b = Shop::new("chain", vec![first(), Card { criteria: vec!["refund works".into()], ..card("ISS-002", "P1", &["ISS-001"], "backlog") }, card("ISS-003", "P1", &["ISS-002"], "backlog")]);
    let dir = b.folder("ISS-001");
    commit(&dir, "one.txt", "one");
    let told = b.carry_on("ISS-001").unwrap();
    assert!(told.contains("ISS-002") && told.contains(".jarwo/tasks/ISS-002-kerja-worker.md"), "{told}");
    let task = std::fs::read_to_string(dir.join(".jarwo/tasks/ISS-002-kerja-worker.md")).unwrap();
    assert!(task.contains("ISS-001") && task.contains("issue/ISS-001"), "{task}");

    let (one, two) = (b.card("ISS-001"), b.card("ISS-002"));
    assert_eq!((one.status.as_str(), one.ai_waiting, one.reviewer.as_str()), ("review", true, ""));
    assert_eq!((two.status.as_str(), two.session.as_str(), two.chain.as_slice(), two.work_attempts), ("dikerjakan", "worker", &["ISS-001".to_string()][..], 1));
    assert_eq!(b.folder("ISS-002"), dir, "the same folder and branch");
    assert!(!worktrees::has_branch(&b.0, "issue/ISS-002"));

    // The first card waits for the end of the chain: no reviewer of its own, no decision on it alone.
    let s = orchestration(&b.0);
    let mut p = b.state();
    let notes = p.cards[0].notes.len();
    qa_tick(&b.0, &mut p, &s, &mut Vec::new());
    assert_eq!((p.cards[0].notes.len(), p.cards[0].ai_waiting), (notes, true));
    assert!(card_move(&b.0, "Rev", "ISS-001", "selesai", "").unwrap_err().contains("ISS-002"));
    assert!(card_revise(&b.0, "Rev", "ISS-001", "change it").unwrap_err().contains("ISS-002"));
    // Stopped and back in the backlog, the second card can start again.
    p.cards[1].status = "backlog".into();
    assert_eq!(ready(&p.cards), ["ISS-002"]);
    assert!(waiting_on(&p, &p.cards[1]).is_empty());

    // The last card of the chain: both criteria in one review, both merged with it.
    commit(&dir, "two.txt", "two");
    let prompt = review_prompt(&b.0, &dir, &b.state(), &b.card("ISS-002"), "rev");
    assert!(prompt.contains("ISS-001: ISS-001") && prompt.contains("refund works"), "{prompt}");
    b.under_review("ISS-002");
    let reply = b.send("rev", "ISS-002", "selesai", "PASS | both issues | seen working");
    let (one, two) = (b.card("ISS-001"), b.card("ISS-002"));
    assert_eq!((one.status.as_str(), two.status.as_str()), ("selesai", "selesai"), "{reply} {:?}", two.notes);
    assert!(one.completion_evidence.is_some() && !one.ai_waiting && two.chain.is_empty());
    let dev = worktrees::checked_out(&b.0, "dev/rev").unwrap();
    assert!(dev.join("one.txt").is_file() && dev.join("two.txt").is_file());
    // The third card waited for the second: it is ready now.
    assert_eq!(ready(&b.state().cards), ["ISS-003"]);
}

#[test]
fn a_changed_criterion_of_an_earlier_card_voids_the_review() {
    let b = Shop::new("chain-context", vec![first(), card("ISS-002", "P1", &["ISS-001"], "backlog")]);
    commit(&b.folder("ISS-001"), "one.txt", "one");
    b.carry_on("ISS-001").unwrap();
    b.under_review("ISS-002");
    edit(&b.0, "Rev", |p| { p.cards[0].criteria.push("with tax".into()); Ok(()) }).unwrap();
    b.send("rev", "ISS-002", "selesai", "PASS | both issues | seen working");
    assert_eq!((b.card("ISS-002").status.as_str(), b.card("ISS-001").status.as_str()), ("review", "review"));
    let c = b.card("ISS-002");
    assert!(c.ai_waiting && c.reviewer.is_empty(), "looked at again by a new reviewer");
}

#[test]
fn work_that_is_not_ready_to_be_built_on_goes_to_its_review() {
    let cards = || vec![first(), card("ISS-002", "P1", &["ISS-001"], "backlog")];
    // Something left uncommitted.
    let b = Shop::new("chain-dirty", cards());
    write(&b.folder("ISS-001"), "one.txt", "one");
    assert!(b.carry_on("ISS-001").is_none());
    // Sent back before: its findings are checked first.
    commit(&b.folder("ISS-001"), "one.txt", "one");
    edit(&b.0, "Rev", |p| { p.cards[0].revisions = 1; Ok(()) }).unwrap();
    assert!(b.carry_on("ISS-001").is_none());
    // The orchestrator was stopped: no new card starts.
    edit(&b.0, "Rev", |p| { p.cards[0].revisions = 0; p.orch.running = false; Ok(()) }).unwrap();
    assert!(b.carry_on("ISS-001").is_none());
    edit(&b.0, "Rev", |p| { p.orch.running = true; Ok(()) }).unwrap();
    assert!(b.carry_on("ISS-001").is_some());
}

#[test]
fn a_card_takes_over_the_folder_of_the_one_just_done() {
    let b = Shop::new("warm", vec![first(), card("ISS-002", "P1", &["ISS-001"], "backlog")]);
    let dir = b.folder("ISS-001");
    commit(&dir, "one.txt", "one");
    write(&dir, "build/out.bin", "built");
    let s = orchestration(&b.0);
    let begin = || edit(&b.0, "Rev", |p| {
        let card = p.cards[1].clone();
        // No such agent here: the folder is what counts.
        assert!(line::begin(&b.0, p, &s, &card, "no-such-agent").is_err());
        Ok(())
    }).unwrap();
    edit(&b.0, "Rev", |p| {
        let c = p.cards[0].clone();
        branches::merge(&b.0, &s, p, &c, None).map_err(|e| format!("{e:?}"))?;
        p.cards[0].status = "selesai".into();
        p.cards[0].folder = branches::folder(&b.0, &c);
        Ok(())
    }).unwrap();
    begin();
    assert_eq!(worktrees::checked_out(&b.0, "issue/ISS-002").map(|d| worktrees::norm(&d.display().to_string())), Some(worktrees::norm(&dir.display().to_string())));
    assert!(dir.join("build/out.bin").is_file(), "what was built stays");
    assert!(dir.join("one.txt").is_file(), "from the dev branch, with the first card in it");
    assert!(b.card("ISS-001").folder.is_empty(), "no longer the first card's to remove");
    assert!(worktrees::has_branch(&b.0, "issue/ISS-001"));
    // The first card is needed again (QA sent it back): a folder of its own.
    let again = b.folder("ISS-001");
    assert_ne!(worktrees::norm(&again.display().to_string()), worktrees::norm(&dir.display().to_string()));
}

#[test]
fn a_session_is_not_closed_while_its_next_card_uses_it() {
    let mut p = Pipeline { cards: vec![Card { status: "selesai".into(), ..first() }, Card { session: "worker".into(), ..card("ISS-002", "P1", &["ISS-001"], "dikerjakan") }], ..Default::default() };
    assert!(line::in_use(&p, "worker"));
    p.cards[1].status = "selesai".into();
    assert!(!line::in_use(&p, "worker"));
}

pub(super) const PASS: &str = "PASS | cargo test | 9 passed";

fn reviewed(tag: &str, tests: &str) -> Shop {
    let b = Shop::new(tag, vec![first()]);
    commit(&b.folder("ISS-001"), "src/pay/tests.rs", tests);
    b.under_review("ISS-001");
    b
}

#[test]
fn an_edited_test_passes_with_the_reviewers_reason() {
    let b = reviewed("edited-test", &TESTS.replace("2, 2", "3, 3"));
    let prompt = review_prompt(&b.0, &b.folder("ISS-001"), &b.state(), &b.card("ISS-001"), "rev");
    assert!(prompt.contains("src/pay/tests.rs") && prompt.contains("TEST_CHANGE"), "{prompt}");
    // Asked once, then it is the owner's.
    let reply = b.send("rev", "ISS-001", "selesai", PASS);
    assert!(reply.contains("src/pay/tests.rs"), "{reply}");
    assert_eq!(b.card("ISS-001").reviewer, "rev");
    b.send("rev", "ISS-001", "selesai", &format!("{PASS}\nTEST_CHANGE | src/pay/tests.rs | refunds now add the shipping cost"));
    assert_eq!(b.card("ISS-001").status, "selesai", "{:?}", b.card("ISS-001").notes);

    let b = reviewed("unexplained-test", &TESTS.replace("2, 2", "3, 3"));
    b.send("rev", "ISS-001", "selesai", PASS);
    b.send("rev", "ISS-001", "selesai", PASS);
    let c = b.card("ISS-001");
    // Back to the worker to put it back; there is no agent here, so the card stops. Never merged.
    assert_eq!((c.status.as_str(), c.reviewer.as_str()), ("terblokir", ""));
    assert!(!in_dev(&b));
}

fn in_dev(b: &Shop) -> bool {
    run(&b.0, &["show", "dev/rev:src/pay/tests.rs"]).replace("\r\n", "\n") != TESTS
}

/// With the owner in Review it is theirs. In dark factory the reviewer's reason
/// counts, and the owner reads on the done card that a test went.
#[test]
fn a_test_that_is_gone_or_switched_off_is_never_passed_in_silence() {
    let gone = "#[test]\nfn pays() { assert_eq!(1, 1); }\n#[test]\nfn something_new() {}\n".to_string();
    let off = TESTS.replace("#[test]\nfn refunds", "#[test]\n#[ignore]\nfn refunds");
    for (tag, tests) in [("gone-test", gone), ("off-test", off.replace("1, 1", "1, 1 "))] {
        let why = format!("{PASS}\nTEST_CHANGE | src/pay/tests.rs | it was not needed any more");
        let b = reviewed(tag, &tests);
        let s = orchestration(&b.0);
        orchestration_save(&b.0, Orchestration { after_done: "review".into(), ..s }).unwrap();
        b.send("rev", "ISS-001", "selesai", &why);
        assert_eq!((b.card("ISS-001").status.as_str(), b.card("ISS-001").reviewer.as_str()), ("review", ""), "{tag}");
        let b = reviewed(&format!("{tag}-dark"), &tests);
        edit(&b.0, "Rev", |p| { p.cards[0].notes.push("TEST_CHANGE | src/pay/tests.rs | the worker says so itself".into()); Ok(()) }).unwrap();
        b.send("rev", "ISS-001", "selesai", PASS);
        assert_eq!(b.card("ISS-001").status, "review", "asked for the reason");
        b.send("rev", "ISS-001", "selesai", &why);
        assert_eq!(b.card("ISS-001").status, "selesai", "{tag}");
    }
    // Moved to another file it still runs.
    let b = Shop::new("moved-test", vec![first()]);
    let dir = b.folder("ISS-001");
    write(&dir, "src/refund/tests.rs", "#[test]\nfn refunds() { assert_eq!(2, 2); }\n");
    commit(&dir, "src/pay/tests.rs", "#[test]\nfn pays() { assert_eq!(1, 1); }\n");
    b.under_review("ISS-001");
    b.send("rev", "ISS-001", "selesai", &format!("{PASS}\nTEST_CHANGE | src/pay/tests.rs | the refund test moved to its own file"));
    assert_eq!(b.card("ISS-001").status, "selesai");
}

#[test]
fn a_worker_is_asked_once_to_put_the_projects_rules_back() {
    let b = Shop::new("rules", vec![first()]);
    orchestration_save(&b.0, Orchestration { after_done: "review".into(), branch_per_issue: true, ..Default::default() }).unwrap();
    commit(&b.folder("ISS-001"), ".github/workflows/ci.yml", "on: push");
    let reply = b.send("worker", "ISS-001", "selesai", PASS);
    assert!(reply.contains(".github/workflows/ci.yml"), "{reply}");
    assert_eq!(b.card("ISS-001").status, "dikerjakan");
    // It says again that the issue needs it: the owner decides.
    b.send("worker", "ISS-001", "selesai", PASS);
    assert_eq!(b.card("ISS-001").status, "review");
}

#[test]
fn a_reviewer_does_not_repeat_tests_that_are_known() {
    let b = Shop::new("known-tests", vec![first()]);
    let s = orchestration(&b.0);
    let proof = |c: &Card| tg::proof(&b.0, &b.state(), &s, c, true);
    assert!(proof(&first()).contains("Run the project's tests"));
    assert!(proof(&Card { notes: vec![PASS.into()], ..first() }).contains("Do not repeat it"));
    // A command is set, but it has not run on this work yet.
    gate_save(&b.0, true, "echo ok").unwrap();
    assert!(!proof(&first()).contains("Jarwo itself ran"));
}
