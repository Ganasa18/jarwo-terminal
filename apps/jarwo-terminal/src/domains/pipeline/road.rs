//! How far each card of the board is, for the phone: the stations from the
//! queue to done, and the steps inside each. Cards worked as one package are
//! one road.
//!
//! Read from what the board already holds, and only when a phone asks: no agent
//! is asked anything for it, nothing is saved, and nothing here decides. Kinds,
//! not sentences, so the phone tells them in its own language.

use super::*;

const DONE: &str = "done";
const NOW: &str = "now";
const STOP: &str = "stop";
const LATER: &str = "later";

/// The stations, in order.
const QUEUE: usize = 0;
const WORK: usize = 1;
const REVIEW: usize = 2;
const QA: usize = 3;
const END: usize = 4;

pub(super) fn roads(root: &Path, p: &Pipeline, s: &Orchestration) -> Vec<Value> {
    let gate = test_gate::on(root);
    let tests = |id: &str| test_gate::since(root, &p.name, id);
    let units = units(p, s);
    units.iter().map(|u| road(p, s, u, &units, gate, &tests)).collect()
}

struct Unit<'a> {
    name: String,
    cards: Vec<&'a Card>,
}

/// As the board shows them: a package at the place of its first card.
fn units<'a>(p: &'a Pipeline, s: &Orchestration) -> Vec<Unit<'a>> {
    let all = packages(&p.cards, s.package_max);
    let mut seen: HashSet<&str> = HashSet::new();
    let mut out = Vec::new();
    for c in &p.cards {
        if seen.contains(c.id.as_str()) { continue; }
        let pack = all.iter().find(|x| x.cards.contains(&c.id));
        let cards: Vec<&Card> = pack.map_or(vec![c], |x| p.cards.iter().filter(|o| x.cards.contains(&o.id)).collect());
        seen.extend(cards.iter().map(|o| o.id.as_str()));
        let name = pack.filter(|_| cards.len() > 1).map_or(c.title.clone(), |x| x.name.clone());
        out.push(Unit { name, cards });
    }
    out
}

/// The card that says how the unit stands: what stopped first, then who works on it.
fn lead<'a>(p: &Pipeline, cards: &[&'a Card]) -> &'a Card {
    for status in ["terblokir", "dikerjakan", "review", "qa", "backlog"] {
        let here: Vec<&Card> = cards.iter().copied().filter(|c| c.status == status).collect();
        if here.is_empty() { continue; }
        let found = match status {
            "dikerjakan" => here.iter().find(|c| !c.session.is_empty()),
            "backlog" => here.iter().find(|c| waiting_on(p, c).is_empty()),
            "review" => here.iter().rev().find(|c| chain::waits_with(p, c).is_none()),
            "qa" => here.iter().rev().find(|c| package::tested_with(p, c).is_none()),
            _ => None,
        };
        return found.unwrap_or(&here[0]);
    }
    cards.iter().rev().find(|c| c.used.is_some()).unwrap_or(&cards[cards.len() - 1])
}

/// Where a blocked card stood, by the last thing an agent said about it.
fn stopped_at(c: &Card) -> usize {
    let last = c.steps.iter().rev().find(|x| matches!(x.who.as_str(), "worker" | "reviewer" | "qa"));
    match last.map(|x| (x.who.as_str(), x.what.as_str())) {
        Some(("worker", "done") | ("reviewer", "blocked" | "agreed")) => REVIEW,
        Some(("qa", "blocked" | "passed")) => QA,
        _ => WORK,
    }
}

/// When the session now on it began, or it was last sent back.
fn since(c: &Card, role: &str, session: &str) -> u64 {
    if session.is_empty() { return 0; }
    let began = c.cast.iter().rev().find(|x| x.role == role && x.session == session).map_or(0, |x| x.at);
    let back = c.steps.iter().rev().find(|x| x.what == "changes").filter(|_| role == "worker").map_or(0, |x| x.at);
    began.max(back)
}

/// From its first worker to its first result.
fn took(c: &Card) -> u64 {
    let from = c.cast.iter().find(|x| x.role == "worker").map_or(0, |x| x.at);
    let to = c.steps.iter().find(|x| x.who == "worker" && x.what == "done").map_or(0, |x| x.at);
    if from == 0 { 0 } else { to.saturating_sub(from) }
}

/// The step `at` is the one now; the ones before it are done.
fn placed(steps: &mut [Value], at: usize, now: &str) {
    for (i, step) in steps.iter_mut().enumerate() {
        step["state"] = json!(if i < at { DONE } else if i == at { now } else { LATER });
    }
}

fn all(steps: &mut [Value], state: &str) {
    for step in steps { step["state"] = json!(state); }
}

/// What the worker does in this round: the issues the first time, later what was asked for.
fn work(u: &Unit, c: &Card, round: usize, at: usize, now: &str) -> Vec<Value> {
    let begun = since(c, "worker", &c.session);
    let asked: Vec<&asks::Ask> = c.asked.iter().filter(|a| a.round == round).collect();
    let mut out: Vec<Value> = if asked.is_empty() {
        u.cards.iter().map(|x| {
            let worked = matches!(x.status.as_str(), "review" | "qa" | "selesai") || (at > WORK && x.id == c.id);
            let state = if worked { DONE } else if x.id == c.id && at == WORK { now } else { LATER };
            let mut step = json!({ "kind": "issue", "id": x.id, "text": x.title, "state": state });
            if state == DONE { step["ms"] = json!(took(x)); }
            if state == NOW { step["since"] = json!(begun); }
            step
        }).collect()
    } else {
        // Nobody says which of them is done already, so none is called done before the report.
        asked.iter().map(|a| {
            let state = if at > WORK { DONE } else if at == WORK { now } else { LATER };
            let mut step = json!({ "kind": "ask", "by": a.by, "text": a.text, "state": state });
            if state == NOW { step["since"] = json!(begun); }
            step
        }).collect()
    };
    out.push(json!({ "kind": "report", "state": if at > WORK { DONE } else { LATER } }));
    out
}

fn road(p: &Pipeline, s: &Orchestration, u: &Unit, units: &[Unit], gate: bool, tests: &dyn Fn(&str) -> Option<u64>) -> Value {
    let c = lead(p, &u.cards);
    let testing = (c.status == "dikerjakan").then(|| tests(&c.id)).flatten();
    // The choice is made; only the merge is left (approval.rs, versions.rs).
    let merging = c.status == "dikerjakan" && (c.approved || c.settled);
    let stopped = c.status == "terblokir";
    let at = match c.status.as_str() {
        "dikerjakan" if merging || testing.is_some() => REVIEW,
        "dikerjakan" => WORK,
        "review" => REVIEW,
        "qa" => QA,
        "selesai" => END,
        "terblokir" => stopped_at(c),
        _ => QUEUE,
    };
    let now = if stopped { STOP } else { NOW };
    let next = asks::next_round(c);
    let round = match c.versions.len() {
        0 => c.asked.last().map_or(0, |a| a.round),
        // Sent back: the version it makes now is not there yet.
        _ if at == WORK && c.asked.iter().any(|a| a.round == next) => next,
        n => n - 1,
    };

    let ai = ai_reviews(s) || !c.reviewer.is_empty() || c.ai_waiting;
    let checks = ai || s.after_done != "selesai" || c.status == "review";
    let mut review = Vec::new();
    if gate || s.tests_required { review.push(json!({ "kind": "tests" })); }
    let check = review.len();
    if checks { review.push(json!({ "kind": "check", "by": if ai { "ai" } else { "owner" }, "of": c.versions.len() })); }
    if checks && ai && (c.versions.len() > 1 || round > 0) { review.push(json!({ "kind": "pick" })); }
    review.push(json!({ "kind": "merge" }));
    let step = if testing.is_some() { 0 } else if merging || (stopped && c.steps.iter().rev().any(|x| x.who != "jarwo" && x.what == "agreed")) { review.len() - 1 } else { check };
    match at {
        REVIEW => {
            placed(&mut review, step, now);
            let began = testing.unwrap_or_else(|| if merging { since(c, "worker", &c.session) } else { since(c, "review", &c.reviewer) });
            if !stopped { review[step]["since"] = json!(began); }
        }
        at => all(&mut review, if at > REVIEW { DONE } else { LATER }),
    }

    let tested = u.cards.iter().any(|x| x.status == "qa" || x.qa_fails > 0 || !x.recordings.is_empty());
    let mut qa = vec![json!({ "kind": "ready" }), json!({ "kind": "try" })];
    match at {
        QA => {
            let step = usize::from(!c.tester.is_empty() || stopped);
            placed(&mut qa, step, now);
            if !stopped { qa[step]["since"] = json!(since(c, "qa", &c.tester)); }
        }
        at => all(&mut qa, if at > QA { DONE } else { LATER }),
    }

    let state = |stop: usize| match stop {
        _ if stop < at || at == END => DONE,
        _ if stop == at => now,
        _ => LATER,
    };
    let mut stops = vec![
        json!({ "key": "queue", "state": state(QUEUE) }),
        json!({ "key": "work", "state": state(WORK), "steps": work(u, c, round, at, now) }),
        json!({ "key": "review", "state": state(REVIEW), "steps": review }),
    ];
    if tested || (s.qa.enabled && at < END) {
        let mut stop = json!({ "key": "qa", "state": state(QA), "steps": qa });
        // Only a card that changes what people see goes there.
        if !tested && s.qa.route != "all" { stop["maybe"] = json!(true); }
        stops.push(stop);
    }
    stops.push(json!({ "key": "done", "state": state(END) }));

    let before: Vec<Value> = (0..round).map(|r| {
        let v = c.versions.get(r);
        json!({ "round": r, "met": v.and_then(|v| v.met), "of": v.map_or(0, |v| v.of), "steps": work(u, c, r, END, now) })
    }).collect();
    let after: Vec<&str> = units.iter().filter(|x| {
        x.cards.iter().any(|o| o.status != "selesai" && !u.cards.iter().any(|mine| mine.id == o.id)
            && u.cards.iter().any(|mine| mine.status == "backlog" && mine.deps.contains(&o.id)))
    }).map(|x| x.name.as_str()).collect();
    json!({
        "name": u.name, "lead": c.id, "cards": u.cards.iter().map(|x| &x.id).collect::<Vec<_>>(),
        "round": round, "used": c.used, "after": after, "stops": stops, "before": before,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn card(id: &str, status: &str) -> Card {
        Card { id: id.into(), title: format!("Title {id}"), status: status.into(), module: "pay".into(), ..Card::default() }
    }

    fn version(met: u32) -> Version {
        Version { commit: met.to_string(), met: Some(met), of: 5, tests: "passed".into(), ..Default::default() }
    }

    fn dark() -> Orchestration {
        preset("dark", Orchestration { executor: "test".into(), reviewer: "test".into(), ..Default::default() })
    }

    fn of(cards: Vec<Card>, s: &Orchestration, testing: Option<u64>) -> Vec<Value> {
        let p = Pipeline { cards, ..Default::default() };
        let units = units(&p, s);
        units.iter().map(|u| road(&p, s, u, &units, true, &|_| testing)).collect()
    }

    /// "work now: done, now, later".
    fn told(road: &Value) -> Vec<String> {
        road["stops"].as_array().unwrap().iter().map(|x| {
            let steps: Vec<&str> = x["steps"].as_array().into_iter().flatten().map(|s| s["state"].as_str().unwrap()).collect();
            format!("{} {}: {}", x["key"].as_str().unwrap(), x["state"].as_str().unwrap(), steps.join(" "))
        }).collect()
    }

    #[test]
    fn a_package_is_one_road_and_its_issues_are_the_steps() {
        let mut two = card("ISS-002", "dikerjakan");
        two.session = "w".into();
        two.cast = vec![cast::Cast { role: "worker".into(), session: "w".into(), at: 70, ..Default::default() }];
        let all = of(vec![card("ISS-001", "review"), two, card("ISS-003", "backlog"), Card { module: "shop".into(), deps: vec!["ISS-003".into()], ..card("ISS-004", "backlog") }], &dark(), None);
        assert_eq!(all.len(), 2);
        assert_eq!((&all[0]["name"], &all[0]["lead"], &all[0]["cards"]), (&json!("pay"), &json!("ISS-002"), &json!(["ISS-001", "ISS-002", "ISS-003"])));
        assert_eq!(told(&all[0])[..3], ["queue done: ", "work now: done now later later", "review later: later later later"]);
        assert_eq!(all[0]["stops"][1]["steps"][1]["since"], 70);
        assert_eq!(told(&all[1])[0], "queue now: ");
        assert_eq!(all[1]["after"], json!(["pay"]));
    }

    #[test]
    fn a_revision_has_the_steps_that_were_asked_for() {
        let mut c = Card { session: "w".into(), versions: vec![version(2), version(4)], ..card("ISS-001", "dikerjakan") };
        c.asked = vec![asks::Ask { round: 1, by: "reviewer".into(), text: "Refuse less".into(), ..Default::default() }, asks::Ask { round: 2, by: "owner".into(), text: "5 minutes".into(), ..Default::default() }];
        let r = &of(vec![c.clone()], &dark(), None)[0];
        assert_eq!((&r["round"], told(r)[1].as_str()), (&json!(2), "work now: now later"));
        assert_eq!((&r["stops"][1]["steps"][0]["text"], &r["stops"][1]["steps"][0]["by"]), (&json!("5 minutes"), &json!("owner")));
        assert_eq!(r["before"].as_array().unwrap().len(), 2);
        assert_eq!((&r["before"][0]["met"], &r["before"][0]["steps"][0]["kind"], &r["before"][1]["steps"][0]["text"]), (&json!(2), &json!("issue"), &json!("Refuse less")));
        // Reported: the version is there, and the reviewer has three to compare.
        c.versions.push(version(5));
        c.status = "review".into();
        c.reviewer = "r".into();
        let r = &of(vec![c], &dark(), None)[0];
        assert_eq!((&r["round"], told(r)[1].as_str(), told(r)[2].as_str()), (&json!(2), "work done: done done", "review now: done now later later"));
        assert_eq!(r["stops"][2]["steps"][1]["of"], 3);
    }

    #[test]
    fn tests_and_a_late_merge_are_steps_of_the_review() {
        let c = Card { session: "w".into(), ..card("ISS-001", "dikerjakan") };
        let r = &of(vec![c.clone()], &dark(), Some(9))[0];
        assert_eq!(told(r)[1..3], ["work done: done done", "review now: now later later"]);
        assert_eq!(r["stops"][2]["steps"][0]["since"], 9);
        let r = &of(vec![Card { settled: true, versions: vec![version(5)], ..c }], &dark(), None)[0];
        assert_eq!(told(r)[2], "review now: done done now");
    }

    #[test]
    fn a_stop_is_shown_where_it_happened() {
        let said = |who: &str, what: &str| steps::Step { who: who.into(), what: what.into(), ..Default::default() };
        let at = |list: Vec<steps::Step>| told(&of(vec![Card { steps: list, ..card("ISS-001", "terblokir") }], &dark(), None)[0]);
        assert_eq!(at(vec![said("worker", "blocked")])[1], "work stop: stop later");
        assert_eq!(at(vec![said("worker", "done"), said("jarwo", "blocked")])[2], "review stop: done stop later");
        assert_eq!(at(vec![said("worker", "done"), said("reviewer", "changes"), said("jarwo", "blocked")])[1], "work stop: stop later");
        let mut s = dark();
        s.qa.enabled = true;
        let c = Card { steps: vec![said("qa", "blocked")], qa_fails: 1, ..card("ISS-001", "terblokir") };
        assert_eq!(told(&of(vec![c], &s, None)[0])[3], "qa stop: done stop");
    }

    #[test]
    fn qa_is_on_the_road_while_it_may_still_come() {
        let mut s = dark();
        s.qa.enabled = true;
        let r = &of(vec![card("ISS-001", "backlog")], &s, None)[0];
        assert_eq!((&r["stops"][3]["key"], &r["stops"][3]["maybe"]), (&json!("qa"), &json!(true)));
        let r = &of(vec![card("ISS-001", "selesai")], &s, None)[0];
        assert_eq!(told(r), ["queue done: ", "work done: done done", "review done: done done done", "done done: "]);
        let r = &of(vec![Card { tester: "t".into(), ..card("ISS-001", "qa") }], &s, None)[0];
        assert_eq!(told(r)[3], "qa now: done now");
    }
}
