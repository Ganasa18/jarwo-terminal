//! Model per tugas: a model config is picked like an agent ("config:<name>")
//! wherever the orchestration picks one. A config is levels from the highest
//! (strongest) to the lowest (cheapest), each with one or more agents and
//! their model and effort. Jev gives each issue a level when it is written
//! (or when its card starts, if it has none yet); the card then runs on the
//! first agent of that level whose quota is not spent.
//!
//! Decisions here are plain functions over the settings and the card, so
//! they are tested without agents or Jev.

use serde_json::Map;

use super::*;

/// What an agent choice starts with when it names a config.
pub const CONFIG: &str = "config:";
pub const MAX_CONFIGS: usize = 20;
pub const MAX_LEVELS: usize = 8;
pub const MAX_LEVEL_AGENTS: usize = 6;
/// Jev's level counts from this confidence; below it the fallback level is used.
const JEV_SURE: f64 = 0.7;
/// Issues per Jev request.
const JEV_BATCH: usize = 8;

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
#[serde(default)]
pub struct LevelAgent {
    pub agent: String,
    /// Empty: the CLI's own default model.
    pub model: String,
    /// Empty: the model's default effort.
    pub effort: String,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
#[serde(default)]
pub struct Level {
    pub name: String,
    /// What kind of card belongs here, in the owner's words (Jev reads it).
    pub about: String,
    /// Tried in order: the first whose quota is not spent takes the card.
    pub agents: Vec<LevelAgent>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
#[serde(default)]
pub struct ModelConfig {
    pub name: String,
    /// Highest first.
    pub levels: Vec<Level>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(default)]
pub struct Models {
    pub configs: Vec<ModelConfig>,
    /// Jev gives each issue a level; off, the fallback level is used.
    pub jev: bool,
    /// The level when Jev is off or unsure (by name; the middle level when a config has none of that name).
    pub fallback: String,
    /// A card sent back or blocked runs one level higher next time.
    pub escalate: bool,
    /// The level for AI reviewers and QA testers picked as a config.
    pub review_level: String,
}

impl Default for Models {
    fn default() -> Self {
        Models { configs: Vec::new(), jev: true, fallback: String::new(), escalate: true, review_level: String::new() }
    }
}

/// Who a session is for: the worker uses the card's level, a reviewer or tester the review level.
#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Role {
    Work,
    Review,
}

/// What starts: the CLI, its model arguments, and a line for the card's notes.
#[derive(Debug, PartialEq)]
pub struct Run {
    pub agent: String,
    pub args: Vec<String>,
    pub line: String,
    /// The model and the level on their own, for the Kanban card (empty without a config).
    pub model: String,
    pub effort: String,
    pub level: String,
}

/// A model, effort or name piece that may go on a command line as it is.
pub fn safe_word(s: &str) -> bool {
    s.len() <= 120 && s.chars().all(|c| c.is_ascii_alphanumeric() || "._:/@+-[]".contains(c))
}

fn slug(s: &str) -> String {
    s.trim().to_lowercase().split_whitespace().collect::<Vec<_>>().join("-")
}

/// The config an agent choice names, if it names one.
pub fn config_of<'a>(s: &'a Orchestration, agent: &str) -> Option<&'a ModelConfig> {
    let name = agent.trim().strip_prefix(CONFIG)?;
    s.models.configs.iter().find(|c| c.name.eq_ignore_ascii_case(name.trim()))
}

pub fn is_config(agent: &str) -> bool {
    agent.trim().starts_with(CONFIG)
}

fn level_index(cfg: &ModelConfig, name: &str) -> Option<usize> {
    let want = slug(name);
    (!want.is_empty()).then(|| cfg.levels.iter().position(|l| slug(&l.name) == want)).flatten()
}

/// A `model:<level>` label on the card, as that level of `cfg`.
pub fn label_level(cfg: &ModelConfig, card: &Card) -> Option<usize> {
    card.labels.iter().find_map(|l| l.trim().strip_prefix("model:").and_then(|name| level_index(cfg, name)))
}

fn fallback_index(m: &Models, cfg: &ModelConfig) -> usize {
    level_index(cfg, &m.fallback).unwrap_or(cfg.levels.len() / 2)
}

/// A session on level `has` of the agent's config is at least as capable as the card asks for.
pub(super) fn covers(s: &Orchestration, card: &Card, agent: &str, has: &str) -> bool {
    config_of(s, agent).is_some_and(|cfg| level_index(cfg, has).is_some_and(|i| i <= level_for(&s.models, cfg, card, Role::Work)))
}

/// The most capable level these cards ask for, on the agent's config.
pub(super) fn highest(s: &Orchestration, cards: &[&Card], agent: &str) -> Option<String> {
    let cfg = config_of(s, agent)?;
    let at = cards.iter().map(|c| level_for(&s.models, cfg, c, Role::Work)).min()?;
    cfg.levels.get(at).map(|l| l.name.clone())
}

/// The level a session of `role` runs on: a label, the card's level, else the fallback.
pub fn level_for(m: &Models, cfg: &ModelConfig, card: &Card, role: Role) -> usize {
    match role {
        Role::Review if m.review_level == AS_WORKER => level_for(m, cfg, card, Role::Work),
        Role::Review => level_index(cfg, &m.review_level).unwrap_or_else(|| fallback_index(m, cfg)),
        Role::Work => label_level(cfg, card).or_else(|| level_index(cfg, &card.level)).unwrap_or_else(|| fallback_index(m, cfg)),
    }
}

/// The CLI arguments that pick a model and effort, per CLI.
pub fn model_args(agent: &str, model: &str, effort: &str) -> Vec<String> {
    let (model, effort) = (model.trim(), effort.trim());
    if !safe_word(model) || !safe_word(effort) {
        return Vec::new();
    }
    let mut a: Vec<String> = Vec::new();
    let kind = agent.split(['@', '#']).next().unwrap_or(agent);
    match kind {
        "claude" => {
            if !model.is_empty() { a.extend(["--model".into(), model.into()]); }
            if !effort.is_empty() { a.extend(["--effort".into(), effort.into()]); }
        }
        "codex" => {
            if !model.is_empty() { a.extend(["-m".into(), model.into()]); }
            // A -c value that is not TOML is read as a plain string.
            if !effort.is_empty() { a.extend(["-c".into(), format!("model_reasoning_effort={effort}")]); }
        }
        "pi" if !model.is_empty() => a.extend(["--model".into(), if effort.is_empty() { model.into() } else { format!("{model}:{effort}") }]),
        "opencode" | "gemini" if !model.is_empty() => a.extend(["-m".into(), model.into()]),
        "cursor" if !model.is_empty() => a.extend(["--model".into(), model.into()]),
        _ => {}
    }
    a
}

/// The agent's name for the notes.
fn agent_name(agent: &str) -> String {
    crate::domains::session::adapters::find(agent).map(|a| a.name.to_string()).unwrap_or_else(|| agent.to_string())
}

/// The reviewer and the QA tester work on the level of the card, as its worker does.
pub const AS_WORKER: &str = "@worker";

/// No session starts on an agent that used this much.
pub fn spent(s: &Orchestration, used: Option<f64>) -> bool {
    used.is_some_and(|u| u >= OUT || (s.quota_pause > 0 && u >= f64::from(s.quota_pause)))
}

/// The agents of the level `card` runs on; none for a plain agent.
fn agents_of<'a>(s: &'a Orchestration, card: &Card, agent: &str, role: Role) -> Vec<&'a LevelAgent> {
    let Some(cfg) = config_of(s, agent).filter(|c| !c.levels.is_empty()) else { return Vec::new() };
    let i = level_for(&s.models, cfg, card, role).min(cfg.levels.len() - 1);
    cfg.levels[i].agents.iter().filter(|a| !a.agent.trim().is_empty()).collect()
}

/// The agent already failed on this card, as its worker or its reviewer.
fn failed(card: &Card, role: Role, a: &LevelAgent) -> bool {
    if role == Role::Work { &card.tried } else { &card.review_tried }.contains(&key(&a.agent, &a.model))
}

/// The level has an agent that did not fail on the card and has quota left.
pub fn free(s: &Orchestration, card: &Card, agent: &str, role: Role, used: impl Fn(&str, &str) -> Option<f64>) -> bool {
    agents_of(s, card, agent, role).into_iter().any(|a| !failed(card, role, a) && !spent(s, used(&a.agent, &a.model)))
}

/// How long until the level's first agent can be tried again; None for a plain agent.
pub(super) fn wait(s: &Orchestration, card: &Card, agent: &str, role: Role) -> Option<u64> {
    agents_of(s, card, agent, role).into_iter().map(|a| out_ms(&a.agent, &a.model).unwrap_or(HOLD_MS)).min()
}

/// What a session for `card` runs on. An agent that is no config runs as it
/// is; a config gives the first agent of its level that did not fail on the
/// card and whose quota is under the pause (`used` says how much an agent
/// used, when known). None left: one that failed but can run, before one that
/// has to wait, and of those the one that used the least.
pub fn concrete(s: &Orchestration, card: &Card, agent: &str, role: Role, used: impl Fn(&str, &str) -> Option<f64>) -> Result<Run, String> {
    if !is_config(agent) {
        return Ok(Run { agent: agent.to_string(), args: Vec::new(), line: String::new(), model: String::new(), effort: String::new(), level: String::new() });
    }
    let name = agent.trim().trim_start_matches(CONFIG);
    let cfg = config_of(s, agent).ok_or_else(|| format!("Config model {name} tidak ada lagi; pilih agen atau config lain di Orkestrasi."))?;
    if cfg.levels.is_empty() {
        return Err(format!("Config model {} belum punya level.", cfg.name));
    }
    let i = level_for(&s.models, cfg, card, role).min(cfg.levels.len() - 1);
    let level = &cfg.levels[i];
    let agents = agents_of(s, card, agent, role);
    let gone = |a: &LevelAgent| spent(s, used(&a.agent, &a.model));
    let failed = |a: &LevelAgent| failed(card, role, a);
    let much = |a: &LevelAgent| used(&a.agent, &a.model).unwrap_or(0.0);
    let pick = agents
        .iter()
        .find(|a| !gone(a) && !failed(a))
        .or_else(|| agents.iter().find(|a| !gone(a)))
        .or_else(|| agents.iter().min_by(|a, b| much(a).total_cmp(&much(b))))
        .ok_or_else(|| format!("Level {} di config {} belum punya agen.", level.name, cfg.name))?;
    let model = if pick.model.trim().is_empty() { "model bawaan".to_string() } else { pick.model.trim().to_string() };
    let effort = if pick.effort.trim().is_empty() { String::new() } else { format!(" ({})", pick.effort.trim()) };
    let skipped = match agents.first() {
        Some(first) if std::ptr::eq(*first, *pick) => "",
        Some(first) if failed(first) => " · agen sebelumnya gagal",
        Some(_) => " · agen pertama kuotanya habis",
        None => "",
    };
    Ok(Run {
        agent: pick.agent.trim().to_string(),
        args: model_args(pick.agent.trim(), &pick.model, &pick.effort),
        line: format!("{} → {} · {model}{effort}{skipped}", level.name, agent_name(pick.agent.trim())),
        model: pick.model.trim().to_string(),
        effort: pick.effort.trim().to_string(),
        level: level.name.clone(),
    })
}

/// How an agent of a level is told apart in `Card::tried`: "pi · deepseek/x".
pub fn key(agent: &str, model: &str) -> String {
    format!("{} · {}", agent.trim(), model.trim())
}

/// A worker failed on `card`: the level still has an agent it has not tried
/// (`card.tried` already holds the one that failed). Never for a plain agent.
pub fn untried(s: &Orchestration, card: &Card, agent: &str) -> bool {
    agents_of(s, card, agent, Role::Work).into_iter().any(|a| !failed(card, Role::Work, a))
}

/// One level up from the card's, for a card sent back or blocked (none at the top, or when escalation is off).
pub fn higher(s: &Orchestration, card: &Card, agent: &str) -> Option<String> {
    let cfg = config_of(s, agent).filter(|_| s.models.escalate)?;
    let now = level_for(&s.models, cfg, card, Role::Work);
    (now > 0 && label_level(cfg, card).is_none()).then(|| cfg.levels[now - 1].name.clone())
}

/// What Jev is asked for one card: the levels as choices, the card as the question.
fn jev_ask(cfg: &ModelConfig, card: &Card) -> (String, Map<String, Value>) {
    let n = cfg.levels.len();
    let mut choices = Map::new();
    for (i, l) in cfg.levels.iter().enumerate() {
        let place = match i {
            0 => "the most capable and most expensive level".to_string(),
            _ if i + 1 == n => "the cheapest level, for the simplest work".to_string(),
            _ => format!("level {} of {n}, from the most capable", i + 1),
        };
        let about = if l.about.trim().is_empty() { String::new() } else { format!(": {}", l.about.trim()) };
        choices.insert(l.name.clone(), json!(format!("{place}{about}")));
    }
    let question = format!(
        "Which level of coding agent should do this issue? Pick the cheapest level that can do it well.\nIssue {}: {}\nDescription: {}\nAcceptance criteria: {}\nLabels: {}\nPriority: {} · Estimate: {}",
        card.id, card.title, card.body.chars().take(1200).collect::<String>(), card.criteria.join("; "), card.labels.join(", "), card.priority, card.estimate
    );
    (question, choices)
}

/// Gives a level to the cards that run on a config and have none it knows:
/// a `model:` label, else Jev (when on), else, with `settle`, the fallback.
/// Without `settle` a card Jev did not answer for stays without a level, to
/// be graded when it starts. Returns how many cards got one.
pub fn assign(s: &Orchestration, p: &Pipeline, cards: &mut [Card], settle: bool, jev: impl Fn(&[(String, String, Map<String, Value>)]) -> HashMap<String, (String, f64)>) -> usize {
    let mut asks = Vec::new();
    let mut set = 0;
    for (i, card) in cards.iter_mut().enumerate() {
        let agent = agent_for(s, p, card, "");
        let Some(cfg) = config_of(s, &agent).filter(|c| !c.levels.is_empty()) else { continue };
        if level_index(cfg, &card.level).is_some() {
            continue;
        }
        if let Some(l) = label_level(cfg, card) {
            card.level = cfg.levels[l].name.clone();
            card.level_why = format!("label model:{}", slug(&cfg.levels[l].name));
            set += 1;
        } else if cfg.levels.len() == 1 {
            card.level = cfg.levels[0].name.clone();
            card.level_why = "satu-satunya level".into();
            set += 1;
        } else if s.models.jev {
            let (question, choices) = jev_ask(cfg, card);
            asks.push((format!("c{i}"), question, choices));
        } else if settle {
            card.level = cfg.levels[fallback_index(&s.models, cfg)].name.clone();
            card.level_why = "level bawaan (Jev mati)".into();
            set += 1;
        }
    }
    let mut answers = HashMap::new();
    for chunk in asks.chunks(JEV_BATCH) {
        answers.extend(jev(chunk));
    }
    for (key, _, _) in &asks {
        let i: usize = key[1..].parse().unwrap_or(usize::MAX);
        let Some(card) = cards.get_mut(i) else { continue };
        let agent = agent_for(s, p, card, "");
        let Some(cfg) = config_of(s, &agent) else { continue };
        match answers.get(key) {
            Some((choice, sure)) if *sure >= JEV_SURE => {
                card.level = choice.clone();
                card.level_why = format!("Jev ({:.0}% yakin)", sure * 100.0);
            }
            Some((_, sure)) => {
                card.level = cfg.levels[fallback_index(&s.models, cfg)].name.clone();
                card.level_why = format!("Jev ragu ({:.0}%), level bawaan", sure * 100.0);
            }
            None if settle => {
                card.level = cfg.levels[fallback_index(&s.models, cfg)].name.clone();
                card.level_why = "Jev tidak menjawab, level bawaan".into();
            }
            None => continue,
        }
        set += 1;
    }
    set
}

/// Jev as `assign` asks it.
pub fn ask_jev(asks: &[(String, String, Map<String, Value>)]) -> HashMap<String, (String, f64)> {
    crate::domains::jev::decide_many(asks, "Issues of one software project, to be done by AI coding agents. Cheaper levels cost less; pick a higher level only when the work needs it.")
}

/// The settings' configs made sane, or what is wrong.
pub fn clean(m: &mut Models) -> Result<(), String> {
    if m.configs.len() > MAX_CONFIGS {
        return Err(format!("Maksimal {MAX_CONFIGS} config model."));
    }
    let mut names = HashSet::new();
    for cfg in &mut m.configs {
        cfg.name = cfg.name.trim().to_string();
        if cfg.name.is_empty() || cfg.name.chars().count() > 40 || !cfg.name.chars().all(|c| c.is_alphanumeric() || " ._-".contains(c)) {
            return Err(format!("Nama config \"{}\": 1–40 huruf, angka, spasi, titik, - atau _.", cfg.name));
        }
        if !names.insert(cfg.name.to_lowercase()) {
            return Err(format!("Nama config {} dipakai dua kali.", cfg.name));
        }
        if cfg.levels.len() > MAX_LEVELS {
            return Err(format!("{}: maksimal {MAX_LEVELS} level.", cfg.name));
        }
        let mut levels = HashSet::new();
        for l in &mut cfg.levels {
            l.name = l.name.trim().to_string();
            l.about = l.about.trim().chars().take(200).collect();
            if l.name.is_empty() || l.name.chars().count() > 30 {
                return Err(format!("{}: nama level 1–30 karakter.", cfg.name));
            }
            if !levels.insert(slug(&l.name)) {
                return Err(format!("{}: level {} ada dua kali.", cfg.name, l.name));
            }
            if l.agents.len() > MAX_LEVEL_AGENTS {
                return Err(format!("{} · {}: maksimal {MAX_LEVEL_AGENTS} agen.", cfg.name, l.name));
            }
            for a in &mut l.agents {
                a.agent = a.agent.trim().to_string();
                a.model = a.model.trim().to_string();
                a.effort = a.effort.trim().to_string();
                if is_config(&a.agent) || !safe_word(&a.agent) {
                    return Err(format!("{} · {}: agen tidak sah.", cfg.name, l.name));
                }
                if !safe_word(&a.model) || !safe_word(&a.effort) {
                    return Err(format!("{} · {}: nama model atau effort hanya boleh huruf, angka dan ._:/@+-", cfg.name, l.name));
                }
            }
        }
    }
    m.fallback = m.fallback.trim().to_string();
    m.review_level = m.review_level.trim().to_string();
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn agent(a: &str, model: &str, effort: &str) -> LevelAgent {
        LevelAgent { agent: a.into(), model: model.into(), effort: effort.into() }
    }

    fn settings() -> Orchestration {
        let level = |name: &str, about: &str, agents: Vec<LevelAgent>| Level { name: name.into(), about: about.into(), agents };
        let mut s = Orchestration { executor: "config:myconfig2".into(), quota_pause: 85, ..Default::default() };
        s.models.fallback = "Medium".into();
        s.models.configs = vec![ModelConfig {
            name: "myconfig2".into(),
            levels: vec![
                level("High", "arsitektur", vec![agent("claude", "opus", "high"), agent("codex", "gpt-6.1-sol", "high")]),
                level("Medium", "fitur kecil", vec![agent("codex", "gpt-5.6-sol", "medium")]),
                level("Low", "teks", vec![agent("opencode", "deepseek/deepseek-flash", "")]),
            ],
        }];
        s
    }

    fn card(labels: &[&str], level: &str) -> Card {
        Card { id: "ISS-001".into(), title: "x".into(), labels: labels.iter().map(|l| l.to_string()).collect(), level: level.into(), ..Default::default() }
    }

    #[test]
    fn a_worker_that_failed_hands_the_card_to_the_levels_next_agent() {
        let s = settings();
        let none = |_: &str, _: &str| None;
        let mut c = card(&[], "High");
        assert!(untried(&s, &c, "config:myconfig2"));
        c.tried.push(key("claude", "opus"));
        let run = concrete(&s, &c, "config:myconfig2", Role::Work, none).unwrap();
        assert_eq!((run.agent.as_str(), run.model.as_str()), ("codex", "gpt-6.1-sol"));
        assert!(run.line.ends_with("· agen sebelumnya gagal"), "{}", run.line);
        // A reviewer is not the worker: it keeps the level's first agent.
        assert_eq!(concrete(&s, &c, "config:myconfig2", Role::Review, none).unwrap().agent, "codex");
        assert!(untried(&s, &c, "config:myconfig2"));
        // Every agent of the level failed: none left (the card goes back to the backlog),
        // and a start anyway takes the first one again.
        c.tried.push(key("codex", "gpt-6.1-sol"));
        assert!(!untried(&s, &c, "config:myconfig2"));
        assert_eq!(concrete(&s, &c, "config:myconfig2", Role::Work, none).unwrap().agent, "claude");
        // A plain agent has no next one.
        assert!(!untried(&s, &card(&[], ""), "claude"));
    }

    /// What happened to ISS-016 and ISS-019: one account out, the level has another.
    #[test]
    fn a_limit_moves_the_card_to_another_account_and_waits_only_when_all_are_out() {
        let s = settings();
        let codex_out = |a: &str, _: &str| (a == "codex").then_some(OUT);
        for role in [Role::Work, Role::Review] {
            let c = card(&["model:high"], "");
            let s = Orchestration { models: Models { review_level: AS_WORKER.into(), ..s.models.clone() }, ..s.clone() };
            assert_eq!(concrete(&s, &c, "config:myconfig2", role, codex_out).unwrap().agent, "claude");
            assert_eq!(concrete(&s, &c, "config:myconfig2", role, |a: &str, _: &str| (a == "claude").then_some(OUT)).unwrap().agent, "codex");
            assert!(!free(&s, &c, "config:myconfig2", role, |_: &str, _: &str| Some(OUT)));
            // Said by the agent itself: it counts also with the quota pause off.
            let off = Orchestration { quota_pause: 0, ..s.clone() };
            assert!(!spent(&off, Some(99.0)) && spent(&off, Some(OUT)) && spent(&s, Some(99.0)));
        }
        // All spent: the one that used the least, not simply the first.
        let used = |a: &str, _: &str| Some(if a == "claude" { 100.0 } else { 90.0 });
        assert_eq!(concrete(&s, &card(&[], "High"), "config:myconfig2", Role::Work, used).unwrap().agent, "codex");
        // One that failed but can run goes before one that is out.
        let mut c = card(&[], "High");
        c.tried.push(key("claude", "opus"));
        assert!(!free(&s, &c, "config:myconfig2", Role::Work, codex_out));
        assert_eq!(concrete(&s, &c, "config:myconfig2", Role::Work, codex_out).unwrap().agent, "claude");
        // A reviewer that failed hands over as well, without touching the worker's list.
        let s = Orchestration { models: Models { review_level: AS_WORKER.into(), ..s.models.clone() }, ..s };
        let c = Card { review_tried: vec![key("claude", "opus")], ..card(&[], "High") };
        let none = |_: &str, _: &str| None;
        assert_eq!(concrete(&s, &c, "config:myconfig2", Role::Review, none).unwrap().agent, "codex");
        assert_eq!(concrete(&s, &c, "config:myconfig2", Role::Work, none).unwrap().agent, "claude");
    }

    #[test]
    fn each_cli_gets_its_own_model_flags() {
        assert_eq!(model_args("claude", "opus", "high"), ["--model", "opus", "--effort", "high"]);
        assert_eq!(model_args("codex", "gpt-6.2-sol", "xhigh"), ["-m", "gpt-6.2-sol", "-c", "model_reasoning_effort=xhigh"]);
        assert_eq!(model_args("pi", "deepseek/deepseek-flash", "low"), ["--model", "deepseek/deepseek-flash:low"]);
        assert_eq!(model_args("opencode", "opencode/big-pickle", "high"), ["-m", "opencode/big-pickle"]);
        assert!(model_args("claude", "", "").is_empty());
        // Nothing that could be read as another argument or a shell word.
        assert!(model_args("claude", "opus --dangerously-skip-permissions", "").is_empty());
        assert!(model_args("codex", "x\"&calc", "").is_empty());
    }

    #[test]
    fn a_config_runs_its_levels_agent_and_a_plain_agent_runs_as_it_is() {
        let s = settings();
        let none = |_: &str, _: &str| None;
        assert_eq!(concrete(&s, &card(&[], ""), "claude", Role::Work, none).unwrap(), Run { agent: "claude".into(), args: vec![], line: String::new(), model: String::new(), effort: String::new(), level: String::new() });
        // No level yet: the fallback.
        let run = concrete(&s, &card(&[], ""), "config:myconfig2", Role::Work, none).unwrap();
        assert_eq!((run.agent.as_str(), run.args.join(" ")), ("codex", "-m gpt-5.6-sol -c model_reasoning_effort=medium".into()));
        // The card's level, and a label over it.
        assert_eq!(concrete(&s, &card(&[], "High"), "config:myconfig2", Role::Work, none).unwrap().agent, "claude");
        assert_eq!(concrete(&s, &card(&["model:low"], "High"), "config:MyConfig2", Role::Work, none).unwrap().agent, "opencode");
        // The first agent's quota is spent: the next one of the level.
        let spent = |a: &str, _: &str| (a == "claude").then_some(90.0);
        let run = concrete(&s, &card(&[], "High"), "config:myconfig2", Role::Work, spent).unwrap();
        assert!(free(&s, &card(&[], "High"), "config:myconfig2", Role::Work, spent));
        assert_eq!(run.agent, "codex");
        assert!(run.line.starts_with("High → Codex · gpt-6.1-sol (high)"), "{}", run.line);
        assert_eq!((run.model.as_str(), run.level.as_str()), ("gpt-6.1-sol", "High"));
        assert!(concrete(&s, &card(&[], ""), "config:gone", Role::Work, none).is_err());
    }

    #[test]
    fn levels_come_from_labels_jev_or_the_fallback() {
        let s = settings();
        let p = Pipeline::default();
        let mut cards = vec![card(&["model:High"], ""), card(&[], ""), card(&[], ""), card(&[], "")];
        for (i, c) in cards.iter_mut().enumerate() {
            c.id = format!("ISS-{i}");
        }
        let jev = |asks: &[(String, String, Map<String, Value>)]| {
            assert!(asks.iter().all(|(_, q, c)| q.contains("Issue ISS-") && c.len() == 3));
            [("c1", "Low", 0.9), ("c2", "High", 0.4)].into_iter().map(|(k, c, p)| (k.to_string(), (c.to_string(), p))).collect()
        };
        assert_eq!(assign(&s, &p, &mut cards, false, jev), 3);
        assert_eq!(cards.iter().map(|c| c.level.as_str()).collect::<Vec<_>>(), ["High", "Low", "Medium", ""]);
        assert!(cards[1].level_why.starts_with("Jev (90%") && cards[2].level_why.starts_with("Jev ragu"));
        // When the card starts, one Jev did not answer for takes the fallback.
        assert_eq!(assign(&s, &p, &mut cards[3..], true, |_| HashMap::new()), 1);
        assert_eq!(cards[3].level, "Medium");
        // A card that runs on a plain agent gets no level.
        let plain = Orchestration { executor: "claude".into(), ..settings() };
        let mut c = [card(&[], "")];
        assert_eq!(assign(&plain, &p, &mut c, true, |_| panic!("not asked")), 0);
    }

    #[test]
    fn a_card_sent_back_climbs_one_level() {
        let s = settings();
        assert_eq!(higher(&s, &card(&[], "Low"), "config:myconfig2").as_deref(), Some("Medium"));
        assert_eq!(higher(&s, &card(&[], "High"), "config:myconfig2"), None);
        assert_eq!(higher(&s, &card(&["model:low"], "Low"), "config:myconfig2"), None, "a label keeps its level");
        let off = Orchestration { models: Models { escalate: false, ..settings().models }, ..settings() };
        assert_eq!(higher(&off, &card(&[], "Low"), "config:myconfig2"), None);
    }

    #[test]
    fn configs_are_checked_before_saving() {
        let mut m = settings().models;
        assert!(clean(&mut m).is_ok());
        let mut twice = m.clone();
        twice.configs.push(ModelConfig { name: "MYCONFIG2".into(), levels: vec![] });
        assert!(clean(&mut twice).is_err());
        let mut bad = m.clone();
        bad.configs[0].levels[0].agents[0].model = "opus; rm".into();
        assert!(clean(&mut bad).is_err());
        let mut nested = m.clone();
        nested.configs[0].levels[0].agents[0].agent = "config:myconfig2".into();
        assert!(clean(&mut nested).is_err());
    }
}
