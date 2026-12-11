//! Waiting instead of blocking. An agent that hit its usage limit, a QA
//! tester that ended or went quiet without a verdict, or one that could not
//! run the app: none of these is the card's fault, so the card waits and is
//! tried again in a new session. Only after too many tries does the owner
//! decide (Terblokir). A QA verdict of "revisi" is not handled here: that
//! goes back to the worker (qa_fails).

use super::*;
use crate::domains::session::transcript::strip_ansi;
use crate::helpers::time::now_ms;

/// QA runs that ended without a verdict, tried again before the owner decides.
pub const MAX_QA_TRIES: u32 = 2;
/// The same, when the tester's usage limit was the reason: it passes by itself.
pub const MAX_LIMIT_TRIES: u32 = 12;
/// How long a card waits for an agent's usage limit to pass.
pub const LIMIT_HOLD_MS: u64 = 30 * 60 * 1000;
/// A session quiet this long that says its limit is reached waits no longer.
pub const LIMIT_QUIET_MS: u64 = 60 * 1000;
/// Why, in the card's activity.
pub const LIMIT_WHY: &str = "batas pemakaian agen tercapai";

/// The end of an agent's screen says its usage limit is reached
/// (Codex, Claude, pi and the providers behind them).
pub fn limit_hit(screen: &str) -> bool {
    const SAYS: [&str; 8] = ["usage limit", "rate limit", "limit has been reached", "limit reached", "hit your limit", "quota exceeded", "insufficient_quota", "too many requests"];
    let text = strip_ansi(screen).to_lowercase();
    // The last part only: an old error scrolled away is not the reason now.
    let tail: String = text.chars().rev().take(1500).collect::<Vec<_>>().into_iter().rev().collect();
    SAYS.iter().any(|s| tail.contains(s))
}

/// The session's screen, live or kept after it ended, says its limit is reached.
pub(super) fn limited(session: &str) -> bool {
    if session.is_empty() {
        return false;
    }
    match sessions::snapshot(session) {
        Some((_, screen)) => limit_hit(&screen),
        None => std::fs::read(sessions::screen_log(session)).is_ok_and(|b| limit_hit(&String::from_utf8_lossy(&b))),
    }
}

/// A running session is stuck: quiet for `stall` ms while not asking the
/// owner, or quiet a minute with its limit reached. `Some(limited)` when stuck.
pub(super) fn stuck(session: &str, stall: u64) -> Option<bool> {
    let alive = sessions::get(session).is_some_and(|x| x.alive && x.state != "ask");
    let quiet = sessions::quiet_ms(session).filter(|_| alive)?;
    if quiet < LIMIT_QUIET_MS {
        return None;
    }
    let hit = limited(session);
    (hit || quiet >= stall).then_some(hit)
}

/// A QA run ended without a verdict (`why`): its VM stops and keeps the
/// recording, and the card waits in the QA queue to be tested again in a new
/// session; after too many tries it goes to the owner. `stop`: end the
/// tester's session too (not when it is the one reporting). What the owner
/// should hear, if anything.
pub(super) fn qa_again(root: &Path, p: &mut Pipeline, s: &Orchestration, id: &str, why: &str, limit: bool, stop: bool) -> Option<String> {
    let card = p.cards.iter().find(|c| c.id == id)?.clone();
    end_run(root, p, id);
    if stop && !card.tester.is_empty() {
        sessions::stop(&card.tester);
    }
    let tries = card.qa_tries + 1;
    let max = if limit { MAX_LIMIT_TRIES } else { MAX_QA_TRIES };
    if tries > max {
        return advance(root, p, s, id, Next::Status("terblokir"), &format!("{why}; QA sudah dicoba {max} kali."));
    }
    let hold = if limit { LIMIT_HOLD_MS } else { HOLD_MS };
    let c = p.cards.iter_mut().find(|c| c.id == id)?;
    c.qa_tries = tries;
    c.hold_until = now_ms() + hold;
    c.updated = now_ms();
    c.notes.push(format!("{why} → QA dicoba lagi di sesi baru setelah {} menit ({tries}/{max}).", hold / 60_000));
    p.log(format!("{id}: {why} → QA dicoba lagi dalam {} menit ({tries}/{max})", hold / 60_000));
    None
}

/// Testers that went quiet or ended without a verdict: QA again, later.
/// True when a card changed.
pub(super) fn recover_testers(root: &Path, p: &mut Pipeline, s: &Orchestration, tell: &mut Vec<String>) -> bool {
    let mut gone: Vec<(String, String, bool, bool)> = Vec::new();
    for c in p.cards.iter().filter(|c| c.status == "qa" && !c.tester.is_empty()) {
        if !sessions::get(&c.tester).is_some_and(|x| x.alive) {
            let limit = limited(&c.tester);
            let why = if limit { LIMIT_WHY.to_string() } else { "Sesi QA berakhir tanpa laporan".into() };
            gone.push((c.id.clone(), why, limit, false));
        } else if let Some(limit) = stuck(&c.tester, STALL_MS) {
            let why = if limit { LIMIT_WHY.to_string() } else { format!("Sesi QA {} menit tanpa output", STALL_MS / 60_000) };
            gone.push((c.id.clone(), why, limit, true));
        }
    }
    let moved = !gone.is_empty();
    for (id, why, limit, stop) in gone {
        tell.extend(qa_again(root, p, s, &id, &why, limit, stop));
    }
    moved
}

/// A card in the QA queue waits out its hold.
pub(super) fn qa_held(c: &Card) -> bool {
    c.hold_until > now_ms()
}

/// Why a new card cannot start for the agent's quota: the line for the log,
/// with when its window resets when the status bar knows it.
pub(super) fn quota_line(agent: &str, used: f64, limit: u32) -> String {
    let usage = crate::domains::usage::read(now_ms());
    let provider = if agent.starts_with("claude") { usage.claude } else if agent.starts_with("codex") { usage.codex } else { None };
    let at = provider.and_then(|p| p.session).and_then(|w| w.resets_at_ms).filter(|ms| *ms > now_ms())
        .map(|ms| format!(", pulih dalam ±{} menit", (ms - now_ms()).div_ceil(60_000)))
        .unwrap_or_default();
    format!("Menunggu kuota {agent} pulih ({used:.0}%, batas {limit}%{at}). Lanjut otomatis.")
}
