//! Waiting instead of blocking. An agent that hit its usage limit, an AI
//! reviewer or QA tester that ended or went quiet without a verdict, or one that could not
//! run the app: none of these is the card's fault, so the card waits and is
//! tried again in a new session. Only after too many tries does the owner
//! decide (Terblokir). A QA verdict of "revisi" is not handled here: that
//! goes back to the worker (qa_fails).

use super::*;
use crate::domains::session::transcript::strip_ansi;
use crate::domains::qa;
use crate::helpers::time::now_ms;

/// QA runs that ended without a verdict, tried again before the owner decides.
pub const MAX_QA_TRIES: u32 = 2;
/// AI reviews that ended without a verdict, tried again before the owner decides.
pub const MAX_REVIEW_TRIES: u32 = 2;
/// The same, when the tester's usage limit was the reason: it passes by itself.
pub const MAX_LIMIT_TRIES: u32 = 12;

/// Replacement and restart consume the same allowance, regardless of CLI.
pub(super) fn reserve_recovery(p: &mut Pipeline, id: &str) -> bool {
    let Some(c) = p.cards.iter_mut().find(|c| c.id == id) else { return false };
    if c.recoveries >= MAX_LIMIT_TRIES { return false; }
    c.recoveries += 1;
    true
}

/// How long a card waits for an agent's usage limit to pass.
pub const LIMIT_HOLD_MS: u64 = 30 * 60 * 1000;
/// A session quiet this long that says its limit is reached waits no longer.
pub const LIMIT_QUIET_MS: u64 = 60 * 1000;
/// Why, in the card's activity.
pub const LIMIT_WHY: &str = "batas pemakaian agen tercapai";

/// The last part of a screen, plain lower-case text: an old error scrolled
/// away is not the reason now.
fn tail(screen: &str) -> String {
    let text = strip_ansi(screen).to_lowercase();
    text.chars().rev().take(1500).collect::<Vec<_>>().into_iter().rev().collect()
}

/// The end of an agent's screen says its usage limit is reached
/// (Codex, Claude, pi and the providers behind them).
pub fn limit_hit(screen: &str) -> bool {
    const SAYS: [&str; 8] = ["usage limit", "rate limit", "limit has been reached", "limit reached", "hit your limit", "quota exceeded", "insufficient_quota", "too many requests"];
    let tail = tail(screen);
    SAYS.iter().any(|s| tail.contains(s))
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

/// The session's screen, live or kept after it ended, says its limit is reached.
pub(super) fn limited(session: &str) -> bool {
    screen(session).is_some_and(|s| limit_hit(&s))
}

/// How long to wait for the session's usage limit: until the time it says,
/// a minute after, or the usual wait when it says none.
pub(super) fn limit_hold(session: &str) -> u64 {
    let now = now_ms();
    screen(session)
        .and_then(|s| limit_reset_ms(&s, now, crate::domains::usage::live::local_offset_minutes()))
        .map_or(LIMIT_HOLD_MS, |at| at - now + 60_000)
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
    let tries = card.qa_tries.saturating_add(1);
    let max = if limit { MAX_LIMIT_TRIES } else { MAX_QA_TRIES };
    if tries > max {
        return advance(root, p, s, id, Next::Status("terblokir"), &format!("{why}; QA sudah dicoba {max} kali."));
    }
    if !reserve_recovery(p, id) {
        return advance(root, p, s, id, Next::Status("terblokir"), &format!("{why}. Batas pemulihan kartu tercapai."));
    }
    let hold = if limit { limit_hold(&card.tester) } else { HOLD_MS };
    let c = p.cards.iter_mut().find(|c| c.id == id)?;
    c.qa_tries = tries;
    c.hold_until = now_ms() + hold;
    c.updated = now_ms();
    c.notes.push(format!("{why} → QA dicoba lagi di sesi baru setelah {} menit ({tries}/{max}).", hold.div_ceil(60_000)));
    p.event(id, "qa_again", &[why, &hold.div_ceil(60_000).to_string(), &tries.to_string(), &max.to_string()], format!("{id}: {why} → QA dicoba lagi dalam {} menit ({tries}/{max})", hold.div_ceil(60_000)));
    None
}

/// An AI reviewer ended without a verdict (`why`): the work is not at fault, so
/// the card goes back in the review queue for a new reviewer. After too many
/// tries it goes to the owner. What the owner should hear, if anything.
pub(super) fn review_again(root: &Path, p: &mut Pipeline, s: &Orchestration, id: &str, why: &str, limit: bool) -> Option<String> {
    let card = p.cards.iter().find(|c| c.id == id)?.clone();
    if !ai_reviews(s) {
        return advance(root, p, s, id, Next::Status("review"), &format!("{why}."));
    }
    let tries = card.review_tries.saturating_add(1);
    let max = if limit { MAX_LIMIT_TRIES } else { MAX_REVIEW_TRIES };
    if tries > max {
        return advance(root, p, s, id, Next::Status("terblokir"), &format!("{why}; AI review sudah diulang {max} kali."));
    }
    if !reserve_recovery(p, id) {
        return advance(root, p, s, id, Next::Status("terblokir"), &format!("{why}. Batas pemulihan kartu tercapai."));
    }
    let hold = if limit { limit_hold(&card.reviewer) } else { 0 };
    let c = p.cards.iter_mut().find(|c| c.id == id)?;
    c.reviewer.clear();
    c.ai_waiting = true;
    c.review_tries = tries;
    c.hold_until = if hold == 0 { 0 } else { now_ms() + hold };
    c.updated = now_ms();
    c.notes.push(format!("{why} → AI review diulang di sesi baru ({tries}/{max})."));
    p.event(id, "review_again", &[why, &tries.to_string(), &max.to_string()], format!("{id}: {why} → AI review diulang ({tries}/{max})"));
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
        } else if let Some(why) = qa::stalled(&c.vm, &c.tester) {
            gone.push((c.id.clone(), why, false, true));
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

/// A card in the QA or AI review queue waits out its hold.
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

/// A provider timeout must not immediately launch the same CLI. Respect the
/// owner's stop: a held backlog card runs only while orchestration runs.
pub(super) fn retry_later(root: &Path, p: &mut Pipeline, s: &Orchestration, id: &str, why: &str) -> Option<String> {
    if !reserve_recovery(p, id) {
        return advance(root, p, s, id, Next::Status("terblokir"), &format!("Batas pemulihan kartu tercapai. {why}"));
    }
    let c = p.cards.iter_mut().find(|c| c.id == id)?;
    c.retries += 1;
    let hold = if limit_hit(why) { limit_hold(&c.session) } else { HOLD_MS };
    to_backlog(p, id, hold, why);
    Some(format!("{id} menunggu pemulihan layanan. {why}"))
}

/// When this run of Jarwo began (resume_all): a session started before it
/// ended because Jarwo closed, not because its agent failed.
pub(super) static STARTED: std::sync::OnceLock<u64> = std::sync::OnceLock::new();

pub(super) fn from_before_start(session: &str) -> bool {
    STARTED.get().is_some_and(|at| sessions::get(session).is_some_and(|x| x.started_ms < *at))
}

/// Explicit cancellation takes priority over recovery for every queue.
pub(super) fn cancel_stopped(root: &Path, p: &mut Pipeline, s: &Orchestration, tell: &mut Vec<String>, stopped: impl Fn(&str) -> bool) -> bool {
    let ids: Vec<_> = p.cards.iter().filter_map(|c| {
        let session = match c.status.as_str() {
            "dikerjakan" => &c.session,
            "review" => &c.reviewer,
            "qa" => &c.tester,
            _ => return None,
        };
        (!session.is_empty() && stopped(session)).then(|| c.id.clone())
    }).collect();
    for id in &ids {
        end_run(root, p, id);
        tell.extend(advance(root, p, s, id, Next::Status("terblokir"), "Sesi dihentikan pemilik. Pindahkan ke backlog untuk melanjutkan."));
    }
    !ids.is_empty()
}

/// Inspect each assignment once. A session can exit while its quiet time is
/// being read. It must not count as both a stall and a second failed worker.
pub(super) fn recover_ended(root: &Path, p: &mut Pipeline, s: &Orchestration, tell: &mut Vec<String>) -> bool {
    test_gate::resume(root, p);
    let cancelled = cancel_stopped(root, p, s, tell, sessions::stopped_by_owner);
    let uncertain = STARTED.get().is_some_and(|&boot|
        recovery::reconcile(root, p, s, tell, boot, sessions::stop_history_unreadable()));
    let mut pending = Vec::new();
    for c in &p.cards {
        let session = match c.status.as_str() {
            // Reported done: its session may end while Jarwo runs the tests.
            "dikerjakan" if test_gate::busy(root, &p.name, &c.id) => continue,
            "dikerjakan" => &c.session,
            "review" => &c.reviewer,
            _ => continue,
        };
        if session.is_empty() { continue; }
        let dead = !sessions::get(session).is_some_and(|x| x.alive);
        let stall = if dead { None } else { stuck(session, STALL_MS) };
        if dead || stall.is_some() {
            pending.push((c.id.clone(), session.clone(), c.status == "review", stall));
        }
    }
    let moved = cancelled || uncertain || !pending.is_empty();
    for (id, session, reviewer, stall) in pending {
        if sessions::stopped_by_owner(&session) {
            tell.extend(advance(root, p, s, &id, Next::Status("terblokir"), "Sesi dihentikan pemilik. Pindahkan ke backlog untuk melanjutkan."));
        } else if reviewer {
            let limit = stall.unwrap_or_else(|| limited(&session));
            let why = if limit { LIMIT_WHY } else if stall.is_some() { "AI reviewer tidak merespons" } else { "AI reviewer berakhir tanpa laporan" };
            if stall.is_some() { sessions::stop(&session); }
            tell.extend(review_again(root, p, s, &id, why, limit));
        } else if let Some(limit) = stall {
            let why = if limit { LIMIT_WHY.to_string() } else { format!("{} menit tanpa output", STALL_MS / 60_000) };
            sessions::stop(&session);
            tell.extend(worker_failed(root, p, s, &id, &why));
        } else if from_before_start(&session) {
            tell.extend(worker_resumed(root, p, s, &id));
        } else {
            let why = if limited(&session) { LIMIT_WHY } else { "sesi agen berakhir sebelum melapor selesai" };
            tell.extend(worker_failed(root, p, s, &id, why));
        }
    }
    moved
}

/// A session whose part on its card is over is closed after this long without
/// output: long enough to read its report's answer and end its turn.
pub(super) const SPENT_MS: u64 = 2 * 60 * 1000;

/// Sessions the orchestrator started for a card that have no part in it any
/// more: a reviewer that gave its verdict, a worker another one replaced.
/// They only sat there, one CLI process and one row in the lists of the PC
/// and the phone each. The worker of a card still going stays (a send-back
/// goes to it), and so does a session the owner opened again themself.
pub(super) fn spent(c: &Card, get: impl Fn(&str) -> Option<sessions::SessionInfo>) -> Vec<String> {
    diagnostics::card_sessions(c)
        .into_iter()
        .filter(|id| *id != c.reviewer && *id != c.tester && (*id != c.session || c.status == "selesai"))
        .filter(|id| get(id).is_some_and(|x| x.alive && x.managed))
        .collect()
}

/// Closes the spent sessions that went quiet. They stay in the list as ended,
/// to read or to continue.
pub(super) fn close_spent(p: &Pipeline) {
    for id in p.cards.iter().flat_map(|c| spent(c, sessions::get)).filter(|id| !chain::in_use(p, id)) {
        if sessions::quiet_ms(&id).is_some_and(|quiet| quiet >= SPENT_MS) {
            tracing::info!(session = %id, blueprint = %p.name, "pipeline: session done with its card, closed");
            sessions::stop(&id);
        }
    }
}
