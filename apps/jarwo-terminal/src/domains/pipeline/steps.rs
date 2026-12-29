//! A card's short story for its owner: who did what, when, and why it came
//! back. Kinds, not sentences, so the phone tells it in its own language. The
//! notes stay the agents' full record; nothing here decides anything.

use super::*;

/// Enough for a card that came back many times; the oldest go first.
const KEEP: usize = 24;
const TEXT: usize = 400;

#[derive(Serialize, Deserialize, Clone, Default, Debug, PartialEq)]
pub struct Step {
    /// worker · reviewer · qa · owner · jarwo
    pub who: String,
    /// done · agreed · passed · approved · changes · blocked · conflict · tests_failed · moved
    pub what: String,
    /// What was made, what has to change, or where it was moved to.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub text: String,
    pub at: u64,
}

fn step(who: &str, what: &str, text: &str, at: u64) -> Step {
    Step { who: who.into(), what: what.into(), text: text.trim().chars().take(TEXT).collect(), at }
}

pub(super) fn add(c: &mut Card, who: &str, what: &str, text: &str) {
    c.steps.push(step(who, what, text, crate::helpers::time::now_ms()));
    let over = c.steps.len().saturating_sub(KEEP);
    c.steps.drain(..over);
}

/// What a report means on a card that stands in `status`.
fn meaning(stage: &str, reported: &str) -> (&'static str, &'static str) {
    let who = match stage {
        "review" => "reviewer",
        "qa" => "qa",
        _ => "worker",
    };
    let what = match (who, reported) {
        (_, "revisi") => "changes",
        (_, "terblokir") => "blocked",
        ("reviewer", _) => "agreed",
        ("qa", _) => "passed",
        _ => "done",
    };
    (who, what)
}

/// The report of the agent whose turn it is; asked before the card moves on.
pub(super) fn reported(c: &mut Card, status: &str, note: &str) {
    let (who, what) = meaning(&c.status, status);
    add(c, who, what, note);
}

/// Jarwo stopped the card itself. An agent that just said so is not repeated.
pub(super) fn stopped(c: &mut Card, why: &str) {
    if c.steps.last().is_none_or(|s| s.what != "blocked") {
        add(c, "jarwo", "blocked", why);
    }
}

/// A card from before steps were kept: its last report is the one step known.
fn told(c: &Card) -> Vec<Step> {
    if !c.steps.is_empty() {
        return c.steps.clone();
    }
    diagnostics::last_report(c)
        .map(|(stage, status, at)| {
            let (who, what) = meaning(&stage, &status);
            vec![step(who, what, c.notes.last().map(String::as_str).unwrap_or_default(), at)]
        })
        .unwrap_or_default()
}

/// The board as the phone lists it, for its inbox and its lanes.
pub(super) fn board(p: &Pipeline) -> Vec<Value> {
    let open = |id: &String| p.cards.iter().find(|c| c.id == *id).filter(|c| c.status != "selesai");
    p.cards.iter().map(|c| {
        let steps = told(c);
        json!({
            "id": c.id, "title": c.title, "status": c.status, "priority": c.priority, "updated": c.updated,
            "session": c.session, "reviewer": c.reviewer, "tester": c.tester, "ai_waiting": c.ai_waiting,
            "revisions": c.revisions, "qa_fails": c.qa_fails, "recordings": c.recordings,
            "result": steps.iter().rev().find(|s| s.who == "worker" && s.what == "done").map(|s| s.text.clone()).unwrap_or_default(),
            // Decided on that card, the last of its chain (chain.rs).
            "with": chain::waits_with(p, c).map(|x| x.title.clone()).unwrap_or_default(),
            "after": c.deps.iter().filter_map(open).map(|d| d.title.clone()).collect::<Vec<_>>(),
            "unlocks": p.cards.iter().filter(|x| x.status != "selesai" && x.deps.contains(&c.id)).map(|x| x.title.clone()).collect::<Vec<_>>(),
            "steps": steps,
        })
    }).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn card(id: &str, status: &str) -> Card {
        Card { id: id.into(), title: format!("Title {id}"), status: status.into(), ..Card::default() }
    }

    fn told_as(c: &Card) -> Vec<(&str, &str, &str)> {
        c.steps.iter().map(|s| (s.who.as_str(), s.what.as_str(), s.text.as_str())).collect()
    }

    #[test]
    fn a_report_is_told_by_whose_turn_it_was() {
        let mut c = card("ISS-001", "dikerjakan");
        reported(&mut c, "selesai", "made the report");
        c.status = "review".into();
        reported(&mut c, "revisi", "the total is wrong");
        c.status = "qa".into();
        reported(&mut c, "selesai", "");
        assert_eq!(told_as(&c), [("worker", "done", "made the report"), ("reviewer", "changes", "the total is wrong"), ("qa", "passed", "")]);
        assert!(c.steps.iter().all(|s| s.at > 0));
    }

    #[test]
    fn a_stop_is_told_once() {
        let mut c = card("ISS-001", "dikerjakan");
        reported(&mut c, "terblokir", "no key");
        stopped(&mut c, "no key");
        assert_eq!(told_as(&c), [("worker", "blocked", "no key")]);
        add(&mut c, "owner", "changes", "use the other key");
        stopped(&mut c, "limit reached");
        assert_eq!(c.steps.last().unwrap().who, "jarwo");
    }

    #[test]
    fn the_story_stays_short() {
        let mut c = card("ISS-001", "dikerjakan");
        for i in 0..40 {
            reported(&mut c, "selesai", &format!("{i} {}", "x".repeat(900)));
        }
        assert_eq!(c.steps.len(), KEEP);
        assert!(c.steps[0].text.starts_with("16 ") && c.steps[0].text.chars().count() == TEXT);
    }

    #[test]
    fn the_board_says_what_waits_for_what() {
        let mut first = card("ISS-001", "review");
        reported(&mut first, "selesai", "ok");
        let mut second = card("ISS-002", "backlog");
        second.deps = vec!["ISS-001".into()];
        let rows = board(&Pipeline { cards: vec![first, second], ..Pipeline::default() });
        assert_eq!(rows[0]["unlocks"], json!(["Title ISS-002"]));
        assert_eq!(rows[1]["after"], json!(["Title ISS-001"]));
        assert_eq!(rows[0]["steps"][0]["what"], "agreed");
        assert_eq!(rows[1]["steps"], json!([]));
    }

    #[test]
    fn a_card_in_a_chain_names_the_card_it_is_decided_on() {
        let mut last = card("ISS-002", "review");
        last.chain = vec!["ISS-001".into()];
        let rows = board(&Pipeline { cards: vec![card("ISS-001", "review"), last], ..Pipeline::default() });
        assert_eq!((&rows[0]["with"], &rows[1]["with"]), (&json!("Title ISS-002"), &json!("")));
    }

    #[test]
    fn an_older_card_still_tells_its_last_report() {
        let mut c = card("ISS-001", "dikerjakan");
        diagnostics::report(&mut c, "s1", "terblokir", "no key", None);
        c.notes.push("no key".into());
        c.status = "terblokir".into();
        let rows = board(&Pipeline { cards: vec![c], ..Pipeline::default() });
        let s = &rows[0]["steps"][0];
        assert_eq!((&s["who"], &s["what"], &s["text"]), (&json!("worker"), &json!("blocked"), &json!("no key")));
        assert!(s["at"].as_u64().unwrap() > 0);
    }

    #[test]
    fn a_decision_from_the_phone_is_for_the_card_it_showed() {
        let root = std::env::temp_dir().join(format!("jt-steps-{}-{}", std::process::id(), crate::helpers::time::now_ms()));
        spec::create(&root, "Toko", "Steps test", "").unwrap();
        edit(&root, "Toko", |p| {
            p.cards = vec![Card { updated: 7, ..card("ISS-001", "review") }, card("ISS-002", "terblokir")];
            Ok(())
        }).unwrap();
        let approve = |seen: u64| guarded(Guard { card: Some(("ISS-001".into(), seen)), ..Guard::default() }, || card_move(&root, "Toko", "ISS-001", "selesai", ""));
        assert_eq!(approve(6).unwrap_err(), STALE);
        // Another card moved meanwhile: that does not matter.
        card_move(&root, "Toko", "ISS-002", "backlog", "").unwrap();
        approve(7).unwrap();
        let p = load(&root, "Toko").unwrap();
        assert_eq!(told_as(&p.cards[0]), [("owner", "approved", "")]);
        assert_eq!(told_as(&p.cards[1]), [("owner", "moved", "backlog")]);
        assert_eq!(summary(&root, "Toko")["cards"][0]["steps"][0]["who"], "owner");
        std::fs::remove_dir_all(root).unwrap();
    }
}
