//! What revisions asked of a card after the issue generator wrote it: the
//! owner's changes, and what a reviewer or QA found. The generator's own text
//! is never changed. What the owner asked for counts as a criterion; what a
//! reviewer found does not, it is checked as a finding. A worker never adds or
//! drops anything here, as its work is judged by it.

use super::*;

const TEXT: usize = 400;

#[derive(Serialize, Deserialize, Clone, Default, Debug, PartialEq)]
#[serde(default)]
pub struct Ask {
    /// The revision that answers it: 1 is the first after the first result.
    pub round: usize,
    /// owner · reviewer · qa
    pub by: String,
    pub text: String,
    pub at: u64,
    /// The generator's criteria it takes the place of, by their position.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub replaces: Vec<usize>,
}

/// The revision asked for now, as a version of its own (versions.rs); in a
/// shared folder, which keeps no versions, the asks are counted.
pub(super) fn next_round(c: &Card) -> usize {
    if c.versions.is_empty() { c.asked.last().map_or(0, |a| a.round) + 1 } else { c.versions.len() }
}

pub(super) fn add(c: &mut Card, by: &str, texts: &[String]) {
    let (round, at) = (next_round(c), crate::helpers::time::now_ms());
    for text in texts {
        let text: String = text.split_whitespace().collect::<Vec<_>>().join(" ").chars().take(TEXT).collect();
        if !text.is_empty() && !c.asked.iter().any(|a| a.round == round && a.text == text) {
            c.asked.push(Ask { round, by: by.into(), text, at, replaces: Vec::new() });
        }
    }
}

/// A reviewer or QA sent the card back, and a worker goes on with it.
pub(super) fn returned(p: &mut Pipeline, id: &str, by: &str, note: &str) {
    let Some(c) = p.cards.iter_mut().find(|c| c.id == id) else { return };
    if !matches!(c.status.as_str(), "dikerjakan" | "backlog" | "terblokir") || c.settled || c.approved { return; }
    let mut found = versions::defects(note);
    if found.is_empty() {
        found.extend(note.lines().map(str::trim).find(|l| !l.is_empty()).map(str::to_string));
    }
    add(c, by, &found);
}

/// The reviewer names the criteria the owner's last change takes the place of.
pub(super) fn replaced(c: &mut Card, old: &[String]) {
    let plain = |t: &str| t.trim().trim_end_matches('.').to_lowercase();
    let at: Vec<usize> = c.criteria.iter().enumerate().filter(|(_, k)| old.iter().any(|o| plain(o) == plain(k))).map(|(i, _)| i).collect();
    let Some(ask) = c.asked.iter_mut().rev().find(|a| a.by == OWNER_ASK) else { return };
    for i in at {
        if !ask.replaces.contains(&i) { ask.replaces.push(i); }
    }
}

const OWNER_ASK: &str = "owner";

impl Card {
    /// What the work is judged by now.
    pub(super) fn wanted(&self) -> Vec<String> {
        let gone = |i: usize| self.asked.iter().any(|a| a.replaces.contains(&i));
        let mut out: Vec<String> = self.criteria.iter().enumerate().filter(|(i, _)| !gone(*i)).map(|(_, k)| k.clone()).collect();
        out.extend(self.asked.iter().filter(|a| a.by == OWNER_ASK).map(|a| {
            say(format!("{} (diminta pemilik di revisi {}; ini yang berlaku bila bertentangan dengan kriteria lain)", a.text, a.round),
                format!("{} (asked by the owner in revision {}; this one holds where it contradicts another criterion)", a.text, a.round))
        }));
        out
    }
}

/// Only for a card the owner changed: a reviewer then has one more thing to fill in.
pub(super) fn review_rule(c: &Card, english: bool) -> &'static str {
    match (c.criteria.is_empty() || !c.asked.iter().any(|a| a.by == OWNER_ASK), english) {
        (true, _) => "",
        (_, true) => "\nWhen the owner's change takes the place of a criterion, copy that old criterion into diganti.",
        (_, false) => "\nBila perubahan dari pemilik menggantikan sebuah kriteria, salin kriteria lama itu ke diganti.",
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn version() -> Version { Version { commit: "a".into(), ..Default::default() } }

    fn card() -> Card {
        Card { id: "ISS-001".into(), status: "dikerjakan".into(), criteria: vec!["Shows in 2 seconds.".into(), "Codes last 15 minutes.".into()], versions: vec![version()], ..Default::default() }
    }

    #[test]
    fn the_owners_change_is_a_criterion_and_the_generators_text_stays() {
        let mut c = card();
        add(&mut c, "owner", &["Codes last\n 5 minutes".into()]);
        assert_eq!((c.asked[0].round, c.asked[0].text.as_str()), (1, "Codes last 5 minutes"));
        assert_eq!(c.wanted().len(), 3);
        replaced(&mut c, &["codes last 15 minutes".into(), "no such criterion".into()]);
        let wanted = c.wanted();
        assert_eq!(wanted.len(), 2);
        assert!(wanted[1].starts_with("Codes last 5 minutes ("));
        assert_eq!(c.criteria.len(), 2);
        assert!(!review_rule(&c, true).is_empty());
    }

    #[test]
    fn what_a_reviewer_found_is_told_and_is_no_criterion() {
        let mut p = Pipeline { cards: vec![card()], ..Default::default() };
        returned(&mut p, "ISS-001", "reviewer", "some words\nBLOCKING | src/pay.ts | An underpayment is accepted | seen | c2 | refuse | try it");
        p.cards[0].versions.push(version());
        returned(&mut p, "ISS-001", "qa", "The button does nothing\nmore");
        let c = &p.cards[0];
        assert_eq!(c.asked.iter().map(|a| (a.round, a.by.as_str(), a.text.as_str())).collect::<Vec<_>>(),
            [(1, "reviewer", "An underpayment is accepted"), (2, "qa", "The button does nothing")]);
        assert_eq!(c.wanted(), c.criteria);
        assert!(review_rule(c, true).is_empty());
        // Nobody works on it: its best version was used instead, or only a conflict is left.
        for (status, settled) in [("selesai", false), ("dikerjakan", true)] {
            let mut p = Pipeline { cards: vec![Card { status: status.into(), settled, ..card() }], ..Default::default() };
            returned(&mut p, "ISS-001", "reviewer", "late");
            assert!(p.cards[0].asked.is_empty());
        }
    }

    #[test]
    fn without_versions_the_asks_are_counted() {
        let mut c = Card { versions: Vec::new(), ..card() };
        add(&mut c, "owner", &["one".into()]);
        add(&mut c, "owner", &["two".into()]);
        assert_eq!(c.asked.iter().map(|a| a.round).collect::<Vec<_>>(), [1, 2]);
    }
}
