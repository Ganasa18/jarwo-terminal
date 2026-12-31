//! Who works on a card: the agent, model and effort of each session it had
//! (kept on the card, as sessions are forgotten), and who would take it next.

use super::*;

/// Sessions kept per card; the oldest go first.
const KEEP: usize = 12;

#[derive(Serialize, Deserialize, Clone, Default, Debug, PartialEq)]
#[serde(default)]
pub struct Cast {
    /// worker · review · qa
    pub role: String,
    pub session: String,
    pub agent: String,
    /// Empty: the CLI's own.
    #[serde(skip_serializing_if = "String::is_empty")]
    pub model: String,
    #[serde(skip_serializing_if = "String::is_empty")]
    pub effort: String,
    /// When it came to this card.
    pub at: u64,
    /// It took over: what stopped the one before it (stuck.rs), and who that was.
    #[serde(skip_serializing_if = "String::is_empty")]
    pub after: String,
    #[serde(skip_serializing_if = "String::is_empty")]
    pub from: String,
}

/// Asked at every save: a session new to the card is written down.
pub(super) fn note(c: &mut Card, now: u64) {
    let at = if c.updated == 0 { now } else { c.updated.min(now) };
    for (role, session) in [("worker", &c.session), ("review", &c.reviewer), ("qa", &c.tester)] {
        if session.is_empty() || c.cast.iter().any(|x| x.session == *session && x.role == role) {
            continue;
        }
        let Some(info) = sessions::get(session) else { continue };
        c.cast.push(Cast { role: role.into(), session: info.id, agent: info.agent, model: info.model, effort: info.effort, at, ..Default::default() });
    }
    let over = c.cast.len().saturating_sub(KEEP);
    c.cast.drain(..over);
}

/// The card went to another agent after `x`.
pub(super) fn moved(p: &mut Pipeline, x: &stuck::Stuck) {
    let Some(c) = p.cards.iter_mut().find(|c| c.id == x.card) else { return };
    if let Some(last) = c.cast.last_mut().filter(|l| l.session != x.session) {
        last.after = x.cause.clone();
        last.from = if x.model.is_empty() { x.agent.clone() } else { x.model.clone() };
    }
}

/// Who would do, review and test each card not done yet, on the settings and quotas of now.
pub(super) fn plans(p: &Pipeline, s: &Orchestration) -> Value {
    let all = packages(&p.cards, s.package_max);
    let one = |card: &Card, agent: &str, role: levels::Role| {
        if agent.trim().is_empty() {
            return Value::Null;
        }
        levels::concrete(s, card, agent, role, quota_used).map_or(Value::Null, |r| json!({ "agent": r.agent, "model": r.model, "effort": r.effort }))
    };
    p.cards.iter().filter(|c| c.status != "selesai").map(|c| {
        let agent = agent_for(s, p, c, "");
        let mut card = c.clone();
        // One agent does the whole package, on the most capable level it asks for (package::lift).
        if let Some(x) = all.iter().find(|x| x.cards.contains(&c.id)).filter(|_| c.status == "backlog") {
            let with: Vec<&Card> = p.cards.iter().filter(|c| c.status == "backlog" && x.cards.contains(&c.id)).collect();
            if let Some(level) = levels::highest(s, &with, &agent) {
                card.level = level;
            }
        }
        let review = if ai_reviews(s) && !c.decision { one(&card, &s.reviewer, levels::Role::Review) } else { Value::Null };
        let qa = if s.qa.enabled { one(&card, &tester_for(s, p, c), levels::Role::Review) } else { Value::Null };
        (c.id.clone(), json!({ "worker": one(&card, &agent, levels::Role::Work), "review": review, "qa": qa }))
    }).collect::<serde_json::Map<_, _>>().into()
}

#[test]
fn the_plan_names_the_agent_of_the_packages_highest_level() {
    let level = |name: &str, agent: &str, model: &str| levels::Level { name: name.into(), about: String::new(), agents: vec![levels::LevelAgent { agent: agent.into(), model: model.into(), effort: "high".into() }] };
    let mut s = preset("dark", Orchestration { executor: "config:x".into(), reviewer: "claude".into(), ..Default::default() });
    s.models.configs = vec![levels::ModelConfig { name: "x".into(), levels: vec![level("High", "claude", "opus"), level("Low", "codex", "sol")] }];
    let card = |id: &str, level: &str, module: &str| Card { id: id.into(), status: "backlog".into(), level: level.into(), module: module.into(), ..Card::default() };
    let p = Pipeline { cards: vec![card("A", "Low", "Bayar"), card("B", "High", "Bayar"), card("C", "Low", "Promo")], ..Pipeline::default() };
    let out = plans(&p, &s);
    assert_eq!(out["A"]["worker"], json!({ "agent": "claude", "model": "opus", "effort": "high" }));
    assert_eq!(out["C"]["worker"]["model"], "sol");
    assert_eq!((out["C"]["review"]["agent"].as_str(), out["C"]["qa"].is_null()), (Some("claude"), true));
}
