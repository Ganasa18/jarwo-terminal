//! Usage limits: how an agent says it met one, when that passes, and which
//! accounts are out right now. A card goes to the next agent of its level
//! that is not out (levels.rs); only when all of them are does it wait.

use super::*;
use crate::helpers::time::now_ms;

/// How long a card waits for an agent's usage limit to pass.
pub const LIMIT_HOLD_MS: u64 = 30 * 60 * 1000;
/// A session quiet this long that says its limit is reached waits no longer.
pub const LIMIT_QUIET_MS: u64 = 60 * 1000;
/// Why, in the card's activity.
pub const LIMIT_WHY: &str = "batas pemakaian agen tercapai";

/// The last part of a screen, plain lower-case text: an old error scrolled
/// away is not the reason now.
fn tail(screen: &str) -> String {
    let text = plain(screen).to_lowercase();
    text.chars().rev().take(1500).collect::<Vec<_>>().into_iter().rev().collect()
}

/// The words of a raw screen. A CLI places each part of a line with cursor
/// moves and carriage returns, so those count as a space; dropping them (or
/// all but the last part, as `strip_ansi` does for a log) would lose the words.
fn plain(screen: &str) -> String {
    let mut out = String::with_capacity(screen.len());
    let mut chars = screen.chars().peekable();
    let space = |out: &mut String| if !out.ends_with([' ', '\n']) { out.push(' ') };
    while let Some(c) = chars.next() {
        match c {
            '\x1b' => match chars.next() {
                Some('[') => {
                    let end = chars.by_ref().find(|d| ('@'..='~').contains(d));
                    // Colours stand inside a word; everything else moves.
                    if end != Some('m') { space(&mut out) }
                }
                Some(']') => while let Some(d) = chars.next() {
                    if d == '\x07' { break }
                    if d == '\x1b' { chars.next(); break }
                },
                _ => {}
            },
            '\n' => out.push('\n'),
            c if c == ' ' || c.is_control() => space(&mut out),
            '\u{a0}' => space(&mut out),
            c => out.push(c),
        }
    }
    out
}

/// The end of an agent's screen says its usage limit is reached
/// (Codex, Claude, pi and the providers behind them).
pub fn limit_hit(screen: &str) -> bool {
    const SAYS: [&str; 7] = ["usage limit", "rate limit", "limit has been reached", "limit reached", "quota exceeded", "insufficient_quota", "too many requests"];
    let tail = tail(screen);
    SAYS.iter().any(|s| tail.contains(s)) || hit_your(&tail)
}

/// "You've hit your limit", "… your 5-hour limit", "… your weekly limit".
fn hit_your(tail: &str) -> bool {
    tail.match_indices("hit your ").any(|(i, k)| tail[i + k.len()..].split_whitespace().take(3).any(|w| w.starts_with("limit")))
}

/// When the limit the screen talks about passes (ms since the epoch), as the
/// agent says it: "try again in 4h 12m", "in 3 hours 5 minutes", "resets 3pm",
/// "resets at 15:30", "try again at 3:05 PM". `offset_min`: the local time
/// zone, for a clock time. None when it says no time.
pub fn limit_reset_ms(screen: &str, now: u64, offset_min: i64) -> Option<u64> {
    let tail = tail(screen);
    let at = ["try again", "resets", "reset at", "available again", "retry after"].iter().filter_map(|k| tail.rfind(k).map(|i| i + k.len())).max()?;
    let words: Vec<&str> = tail[at..].split(|c: char| c.is_whitespace() || c == ',').filter(|w| !w.is_empty()).take(8).collect();
    let wait = match words.first() {
        Some(&"in") => after_in(&words[1..]),
        Some(&"at") => clock(&words[1..], now, offset_min),
        _ => clock(&words, now, offset_min),
    }?;
    // Past a week it is not a window we know: wait the usual time instead.
    (wait > 0 && wait <= 8 * 24 * 3600).then(|| now + wait * 1000)
}

/// "4h 12m", "3 hours 5 minutes", "37 min." → seconds.
fn after_in(words: &[&str]) -> Option<u64> {
    let mut total = 0;
    let mut pending: Option<u64> = None;
    for w in words {
        let w = w.trim_end_matches(['.', ';', ')']);
        let digits: String = w.chars().take_while(char::is_ascii_digit).collect();
        let rest = &w[digits.len()..];
        if !digits.is_empty() {
            pending = digits.parse().ok();
            if rest.is_empty() {
                continue;
            }
        }
        let (Some(n), Some(unit)) = (pending, unit_secs(rest)) else { break };
        total += n * unit;
        pending = None;
    }
    (total > 0).then_some(total)
}

fn unit_secs(unit: &str) -> Option<u64> {
    match unit {
        "d" | "day" | "days" => Some(86_400),
        "h" | "hr" | "hrs" | "hour" | "hours" => Some(3_600),
        "m" | "min" | "mins" | "minute" | "minutes" => Some(60),
        "s" | "sec" | "secs" | "second" | "seconds" => Some(1),
        _ => None,
    }
}

/// "3pm", "3:05 pm", "15:30" → seconds from now to the next such local time.
fn clock(words: &[&str], now: u64, offset_min: i64) -> Option<u64> {
    let first = words.first()?.trim_end_matches(['.', ';', ')']);
    let next = words.get(1).map(|w| w.trim_end_matches(['.', ';', ')'])).unwrap_or("");
    let (time, half) = if let Some(t) = first.strip_suffix("am").or_else(|| first.strip_suffix("a.m")) { (t, Some(false)) }
        else if let Some(t) = first.strip_suffix("pm").or_else(|| first.strip_suffix("p.m")) { (t, Some(true)) }
        else if next == "am" { (first, Some(false)) }
        else if next == "pm" { (first, Some(true)) }
        else { (first, None) };
    let (h, m) = match time.split_once(':') {
        Some((h, m)) => (h.parse::<u64>().ok()?, m.parse::<u64>().ok()?),
        // A bare number is a clock time only with am/pm ("resets 3pm").
        None if half.is_some() => (time.parse::<u64>().ok()?, 0),
        None => return None,
    };
    let h = match half {
        Some(pm) if (1..=12).contains(&h) => h % 12 + if pm { 12 } else { 0 },
        Some(_) => return None,
        None => h,
    };
    if h > 23 || m > 59 {
        return None;
    }
    let local = (now / 1000) as i64 + offset_min * 60;
    let wait = (h * 3600 + m * 60) as i64 - local.rem_euclid(86_400);
    Some(if wait > 0 { wait } else { wait + 86_400 } as u64)
}

/// The session's screen, live or kept after it ended.
fn screen(session: &str) -> Option<String> {
    if session.is_empty() {
        return None;
    }
    match sessions::snapshot(session) {
        Some((_, screen)) => Some(screen),
        None => std::fs::read(sessions::screen_log(session)).ok().map(|b| String::from_utf8_lossy(&b).into_owned()),
    }
}

/// The session's agent is out of its usage limit: its own log says so, else
/// its screen, live or kept after it ended.
pub(super) fn limited(session: &str) -> bool {
    match sessions::rest(session) {
        Some((rest, _)) if rest.open => false,
        Some((rest, _)) => match rest.stopped {
            Some(stopped) => stopped.limit || limit_hit(&stopped.text),
            // It ended its turn itself. Its words may be about limits; only the
            // CLI's own notice below them counts.
            None => screen(session).is_some_and(|s| tail(&s).contains("usage limit reached") || hit_your(&tail(&s))),
        },
        None => screen(session).is_some_and(|s| limit_hit(&s)),
    }
}

/// How long to wait for the session's usage limit: until the time it says,
/// a minute after, or the usual wait when it says none.
pub(super) fn limit_hold(session: &str) -> u64 {
    let now = now_ms();
    let zone = crate::domains::usage::live::local_offset_minutes();
    let stopped = sessions::rest(session).and_then(|(rest, _)| rest.stopped);
    let said = stopped.as_ref().map(|s| s.resets_ms).filter(|at| *at > now)
        .or_else(|| stopped.as_ref().and_then(|s| limit_reset_ms(&s.text, now, zone)))
        .or_else(|| screen(session).and_then(|s| limit_reset_ms(&s, now, zone)))
        .or_else(|| sessions::get(session).and_then(|s| window_reset(&s.agent, now)));
    said.map_or(LIMIT_HOLD_MS, |at| at - now + 60_000)
}

/// When the status bar says the agent's spent window resets.
fn window_reset(agent: &str, now: u64) -> Option<u64> {
    let p = provider(agent)?;
    [p.session, p.week].into_iter().flatten().filter(|w| w.used_percent >= 100.0).filter_map(|w| w.resets_at_ms).filter(|at| *at > now).max()
}

/// The account behind an agent, as the status bar reads it.
pub(super) fn provider(agent: &str) -> Option<crate::domains::usage::Provider> {
    let usage = crate::domains::usage::read(now_ms());
    if agent.starts_with("claude") { usage.claude } else if agent.starts_with("codex") { usage.codex } else { None }
}

/// More than any percentage: the agent itself said its limit is reached.
pub(super) const OUT: f64 = 1000.0;

/// The accounts that said their limit is reached, and until when. Not kept
/// over a restart: the first session that meets the limit again says it again.
static ACCOUNTS: Mutex<Vec<(String, u64)>> = Mutex::new(Vec::new());

/// Claude Code and Codex: one limit for all models of an account. The others
/// stand in front of several providers, each with its own.
fn account(agent: &str, model: &str) -> String {
    let agent = agent.trim();
    if agent.starts_with("claude") || agent.starts_with("codex") {
        return agent.to_string();
    }
    format!("{agent} {}", model.trim().split('/').next().unwrap_or_default())
}

/// The session's agent met its limit: nobody starts on that account until it
/// passes. False when the session is not known any more.
pub(super) fn note_limit(session: &str) -> bool {
    let Some(info) = sessions::get(session) else { return false };
    out_for(&info.agent, &info.model, limit_hold(session));
    true
}

pub(super) fn out_for(agent: &str, model: &str, ms: u64) {
    let (key, until) = (account(agent, model), now_ms() + ms);
    let mut list = ACCOUNTS.lock().unwrap();
    list.retain(|(k, _)| *k != key);
    list.push((key, until));
}

/// How long the account still waits; None when it can be used.
pub(super) fn out_ms(agent: &str, model: &str) -> Option<u64> {
    let (key, now) = (account(agent, model), now_ms());
    ACCOUNTS.lock().unwrap().iter().find(|(k, _)| *k == key).and_then(|(_, until)| until.checked_sub(now)).filter(|ms| *ms > 0)
}
