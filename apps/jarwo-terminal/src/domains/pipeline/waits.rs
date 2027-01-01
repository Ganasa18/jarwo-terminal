//! Waiting instead of blocking. An agent that hit its usage limit, an AI
//! reviewer or QA tester that ended or went quiet without a verdict, or one that could not
//! run the app: none of these is the card's fault, so the card waits and is
//! tried again in a new session. Only after too many tries does the owner
//! decide (Terblokir). A QA verdict of "revisi" is not handled here: that
//! goes back to the worker (qa_fails).

use super::*;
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

/// A running session is stuck: quiet for `stall` ms while not asking the
/// owner nor waiting for a command it left in the background, or quiet a
/// minute with its limit reached. `Some(limited)` when stuck.
pub(super) fn stuck(session: &str, stall: u64) -> Option<bool> {
    if !sessions::get(session).is_some_and(|x| x.alive && x.state != "ask") {
        return None;
    }
    // A limit its log speaks of counts from the end of that turn: the screen may go on (a countdown, a cursor).
    let rest = sessions::rest(session);
    if rest.as_ref().is_some_and(|(r, quiet)| r.stopped.is_some() && *quiet >= LIMIT_QUIET_MS) && limited(session) {
        return Some(true);
    }
    let quiet = sessions::quiet_ms(session)?;
    if quiet < LIMIT_QUIET_MS {
        return None;
    }
    let hit = limited(session);
    (hit || (quiet >= stall && !rest.is_some_and(|(r, _)| r.waits))).then_some(hit)
}

/// Why a session is given up on, for the log of what got stuck (stuck.rs).
fn cause(session: &str, limit: bool, silent: bool) -> &'static str {
    match (limit, silent) {
        (true, _) => stuck::LIMIT,
        (_, true) if sessions::rest(session).is_some_and(|(r, _)| r.left_open) => stuck::SILENT_OPEN,
        (_, true) => stuck::SILENT,
        _ => stuck::ENDED,
    }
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
    let hold = if limit { limit_wait(s, &card, &tester_for(s, p, &card), &card.tester) } else { HOLD_MS };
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
    let hold = if limit { limit_wait(s, &card, &s.reviewer, &card.reviewer) } else { 0 };
    // Like a worker's: the level's next agent takes over from one that failed.
    let failed = sessions::get(&card.reviewer).filter(|_| !limit).map(|x| levels::key(&x.agent, &x.model));
    let mut tried = card.review_tried.clone();
    tried.extend(failed.filter(|k| !tried.contains(k)));
    let next = levels::is_config(&s.reviewer) && levels::free(s, &Card { review_tried: tried.clone(), ..card.clone() }, &s.reviewer, levels::Role::Review, quota_used);
    let tries = card.review_tries.saturating_add(1);
    let max = if limit { MAX_LIMIT_TRIES } else { MAX_REVIEW_TRIES };
    if tries > max && !next {
        return advance(root, p, s, id, Next::Status("terblokir"), &format!("{why}; AI review sudah diulang {max} kali."));
    }
    if !reserve_recovery(p, id) {
        return advance(root, p, s, id, Next::Status("terblokir"), &format!("{why}. Batas pemulihan kartu tercapai."));
    }
    let c = p.cards.iter_mut().find(|c| c.id == id)?;
    c.review_tried = tried;
    c.reviewer.clear();
    c.ai_waiting = true;
    c.review_tries = tries;
    c.hold_until = if hold == 0 { 0 } else { now_ms() + hold };
    c.updated = now_ms();
    let max = max.max(tries);
    let later = if hold == 0 { String::new() } else { format!(" setelah {} menit", hold.div_ceil(60_000)) };
    c.notes.push(format!("{why} → AI review diulang di sesi baru{later} ({tries}/{max})."));
    p.event(id, "review_again", &[why, &tries.to_string(), &max.to_string()], format!("{id}: {why} → AI review diulang ({tries}/{max})"));
    None
}

/// A session met its limit: 0 when another agent of the level can take over
/// now, else how long until the first of them can.
fn limit_wait(s: &Orchestration, card: &Card, agent: &str, session: &str) -> u64 {
    if !note_limit(session) || !levels::is_config(agent) {
        return limit_hold(session);
    }
    if levels::free(s, card, agent, levels::Role::Review, quota_used) { 0 } else { levels::wait(s, card, agent, levels::Role::Review).unwrap_or(LIMIT_HOLD_MS) }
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
        let tester = p.cards.iter().find(|c| c.id == id).map(|c| c.tester.clone()).unwrap_or_default();
        p.stuck_quiet(&id, cause(&tester, limit, stop), &why, &tester);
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
    let at = provider(agent).and_then(|p| p.session).and_then(|w| w.resets_at_ms).filter(|ms| *ms > now_ms())
        .map(|ms| format!(", pulih dalam ±{} menit", (ms - now_ms()).div_ceil(60_000)))
        .unwrap_or_default();
    format!("Menunggu kuota {agent} pulih ({:.0}%, batas {limit}%{at}). Lanjut otomatis.", used.min(100.0))
}

/// The worker itself reported trouble with its service. The level's next agent
/// goes on at once; a provider timeout must not immediately launch the same
/// CLI. Respect the owner's stop: a held backlog card runs only while
/// orchestration runs.
pub(super) fn retry_later(root: &Path, p: &mut Pipeline, s: &Orchestration, id: &str, why: &str) -> Option<String> {
    let limit = limit_hit(why.lines().next().unwrap_or_default());
    let card = p.cards.iter().find(|c| c.id == id)?.clone();
    p.stuck(id, if limit { stuck::LIMIT } else { stuck::SERVICE }, why, &card.session, now_ms());
    let agent = agent_for(s, p, &card, "");
    let mut left = card.clone();
    left.tried.extend(sessions::get(&card.session).filter(|_| !limit).map(|x| levels::key(&x.agent, &x.model)));
    if levels::is_config(&agent) && ((limit && note_limit(&card.session)) || levels::free(s, &left, &agent, levels::Role::Work, quota_used)) {
        // Its report is what the next agent starts from.
        p.cards.iter_mut().find(|c| c.id == id)?.notes.push(why.into());
        return worker_failed(root, p, s, id, if limit { LIMIT_WHY } else { "layanan agen terganggu" });
    }
    if !reserve_recovery(p, id) {
        return advance(root, p, s, id, Next::Status("terblokir"), &format!("Batas pemulihan kartu tercapai. {why}"));
    }
    let c = p.cards.iter_mut().find(|c| c.id == id)?;
    c.retries += 1;
    let hold = if limit { limit_hold(&c.session) } else { HOLD_MS };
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
        tell.extend(advance(root, p, s, id, Next::Halt, "Sesi dihentikan pemilik. Pindahkan ke backlog untuk melanjutkan."));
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
            tell.extend(advance(root, p, s, &id, Next::Halt, "Sesi dihentikan pemilik. Pindahkan ke backlog untuk melanjutkan."));
        } else if reviewer {
            let limit = stall.unwrap_or_else(|| limited(&session));
            let why = if limit { LIMIT_WHY } else if stall.is_some() { "AI reviewer tidak merespons" } else { "AI reviewer berakhir tanpa laporan" };
            p.stuck_quiet(&id, cause(&session, limit, stall.is_some()), why, &session);
            if stall.is_some() { sessions::stop(&session); }
            tell.extend(review_again(root, p, s, &id, why, limit));
        } else if let Some(limit) = stall {
            let why = if limit { LIMIT_WHY.to_string() } else { format!("{} menit tanpa output", STALL_MS / 60_000) };
            p.stuck_quiet(&id, cause(&session, limit, true), &why, &session);
            sessions::stop(&session);
            tell.extend(worker_failed(root, p, s, &id, &why));
        } else if from_before_start(&session) {
            let at = sessions::get(&session).map(|x| x.last_ms);
            tell.extend(worker_resumed(root, p, s, &id));
            if let Some(at) = at {
                p.stuck(&id, stuck::CLOSED, "Jarwo ditutup saat dikerjakan", &session, at);
            }
        } else {
            let limit = limited(&session);
            let why = if limit { LIMIT_WHY } else { "sesi agen berakhir sebelum melapor selesai" };
            p.stuck_quiet(&id, cause(&session, limit, false), why, &session);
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

/// "Hentikan semua": the orchestrator stops and so does every session on a
/// card. Nothing is lost: a worker's changes stay in its folder and its card
/// goes back to the backlog, a review or QA run starts again from its queue
/// when the owner starts the orchestrator.
pub fn stop_all(root: &Path, name: &str) -> Result<Value, String> {
    let ended = edit(root, name, |p| {
        p.orch.running = false;
        (p.orch.paused, p.orch.halted) = (true, true);
        let mut ended = Vec::new();
        for id in p.cards.iter().map(|c| c.id.clone()).collect::<Vec<_>>() {
            let c = p.cards.iter_mut().find(|c| c.id == id).unwrap();
            match c.status.as_str() {
                "dikerjakan" => {
                    ended.push(c.session.clone());
                    to_backlog(p, &id, 0, "Dihentikan pemilik; pekerjaannya tetap di foldernya");
                }
                "review" if !c.reviewer.is_empty() => {
                    ended.push(std::mem::take(&mut c.reviewer));
                    c.ai_waiting = true;
                    c.notes.push("AI review dihentikan pemilik; diulang saat eksekusi dimulai lagi.".into());
                }
                "qa" if !c.tester.is_empty() => {
                    ended.push(c.tester.clone());
                    c.notes.push("QA dihentikan pemilik; diulang saat eksekusi dimulai lagi.".into());
                    end_run(root, p, &id);
                }
                _ => {}
            }
        }
        p.event("", "stopped", &[], format!("Semua proses dihentikan pemilik ({} sesi)", ended.iter().filter(|x| !x.is_empty()).count()));
        Ok(ended)
    })?;
    // Their cards no longer name them: a last report is refused, and nobody takes over.
    for session in ended.iter().filter(|x| !x.is_empty()) {
        sessions::stop_by_owner(session);
    }
    open(root, name)
}
