//! The security part of a card's AI review.
use super::*;
use super::super::security_review as rule;
use super::chain::{commit, Shop};
use super::convergence::working;

const HOLE: &str = "BLOCKING | src/login.js:12 | security: SQL injection HIGH 9/10: the name goes into the query as it is | name = ' OR 1=1 -- logs in as anyone | input never becomes SQL | a bound parameter | send that name again";

fn shop(tag: &str, file: &str) -> Shop {
    let b = Shop::new(tag, vec![Card { session: "worker".into(), ..working() }]);
    let dir = b.folder("ISS-001");
    commit(&dir, file, "query(`… '${name}'`)");
    b.under_review("ISS-001");
    b
}

#[test]
fn only_a_hole_that_can_be_used_holds_a_card() {
    for (place, what, holds) in [
        ("src/login.js:12", "security: SQL injection HIGH 9/10: a name ends the query", true),
        ("src/login.js:12", "keamanan: path traversal HIGH 8/10: ../ reads any file", true),
        ("src/login.js:12", "security: auth bypass HIGH 8.5/10: no rate limit is needed to guess, dos or not", true),
        ("src/key.c:4", "security: buffer overflow HIGH 9/10: 64 bytes into 32", true),
        ("src/login.js:12", "security: auth bypass: anyone is admin", true),
        ("src/login.js:12", "security: SQL injection HIGH 7/10: maybe", false),
        ("src/login.js:12", "security: XSS MEDIUM 9/10: needs a click", false),
        ("src/login.js:12", "security: denial of service HIGH 10/10: a large body", false),
        ("src/login.js:12", "security: missing rate-limiting HIGH 9/10: many tries", false),
        ("src/main.rs:12", "security: memory safety HIGH 9/10: unsafe block", false),
        ("docs/guide.md:3", "security: secrets HIGH 9/10: a key in an example", false),
        ("tests/login.rs:3", "security: secrets HIGH 9/10: a key in a test", false),
        // Not a security finding: never touched here.
        ("src/login.js:12", "the criterion asks for a rate limit, there is none", true),
    ] {
        let note = format!("Checked.\nBLOCKING | {place} | {what} | evidence | requirement | expected | recheck");
        let now = rule::settle(&note);
        assert_eq!(now == note, holds, "{now}");
        assert_eq!(now.lines().any(super::super::convergence::blocking), holds, "{now}");
        assert!(now.contains(what), "nothing is lost: {now}");
    }
}

#[test]
fn the_reviewer_is_asked_about_security_when_code_changed() {
    let b = shop("secure-task", "src/login.js");
    let prompt = || review_prompt(&b.0, &b.folder("ISS-001"), &b.state(), &b.card("ISS-001"), "rev");
    assert!(prompt().contains("PASS | security review"), "{}", prompt());
    edit(&b.0, "Rev", |p| { p.cards[0].findings = HOLE.into(); Ok(()) }).unwrap();
    let again = prompt();
    assert!(!again.contains("PASS | security review") && again.contains("security: <"), "only the fixes: {again}");

    let b = shop("secure-docs", "guide.md");
    let prompt = review_prompt(&b.0, &b.folder("ISS-001"), &b.state(), &b.card("ISS-001"), "rev");
    assert!(!prompt.contains("security: <"), "nothing there can hold a hole: {prompt}");
    for english in [true, false] {
        let text = rule::review_rule(&None, false, english);
        assert!(text.contains("security: <") && !text.contains('\t') && !text.contains("  "), "{text}");
    }
}

#[test]
fn a_hole_goes_back_to_the_worker_and_a_clean_change_is_done() {
    let b = shop("secure-hole", "src/login.js");
    b.send("rev", "ISS-001", "revisi", HOLE);
    let c = b.card("ISS-001");
    assert_eq!((c.rejections.len(), c.notes.first().map(String::as_str)), (1, Some(HOLE)), "{:?}", c.notes);

    let b = shop("secure-clean", "src/login.js");
    // A pass that says nothing about it is asked once, never twice.
    let reply = b.send("rev", "ISS-001", "selesai", "PASS | npm test | 4 passed");
    assert!(reply.contains("PASS | security review"), "{reply}");
    assert_eq!(b.card("ISS-001").status, "review");
    b.send("rev", "ISS-001", "selesai", "PASS | npm test | 4 passed");
    assert_eq!(b.card("ISS-001").status, "selesai");

    let b = shop("secure-pass", "src/login.js");
    b.send("rev", "ISS-001", "selesai", "PASS | npm test | 4 passed\nPASS | security review | the name is a bound parameter");
    assert_eq!(b.card("ISS-001").status, "selesai");
}

/// What made reviews go round: a finding nobody can settle.
#[test]
fn a_doubtful_finding_never_sends_a_card_round() {
    let b = shop("secure-doubt", "src/login.js");
    let doubt = HOLE.replace("HIGH 9/10", "MEDIUM 6/10");
    let reply = b.send("rev", "ISS-001", "revisi", &doubt);
    assert!(reply.contains("kurang"), "{reply}");
    let c = b.card("ISS-001");
    assert_eq!((c.status.as_str(), c.revisions), ("review", 0));
    b.send("rev", "ISS-001", "selesai", &format!("PASS | npm test | 4 passed\n{doubt}"));
    let c = b.card("ISS-001");
    assert_eq!((c.status.as_str(), c.revisions), ("selesai", 0), "{:?}", c.notes);
    assert!(c.notes.iter().any(|n| n.contains("NON_BLOCKING | src/login.js:12")), "{:?}", c.notes);
}
