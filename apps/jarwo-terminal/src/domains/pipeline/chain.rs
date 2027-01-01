//! Cards that wait for each other, worked like one agent would: without a new
//! session, a new folder and a new build for each.
//!
//! Two ways, both only with a branch per issue (branches.rs):
//!
//! - **Chain.** The worker reports a card done: the same session goes on with
//!   the next card of its package (package.rs), on the same branch. A card of
//!   no package goes on with the one card that waited for it; more than one
//!   waiting ends the chain, and those run side by side after the review. The
//!   finished card stays in Review, waiting; one review at the end reads the
//!   whole chain, and its cards are merged together.
//! - **Warm folder.** A card starts right after another one was merged: it
//!   takes over that folder on a branch of its own, so what was built there
//!   stays built. When it waited for that card, its worker goes on as well.
//!
//! `Card::chain` holds the earlier cards on the last card of a chain. It is
//! emptied once the chain is merged.

use super::*;
use crate::domains::workspace::worktrees;

/// Cards one session works on in a row: its conversation grows with each, and
/// a review of more than this is no longer a careful one. The owner's package
/// size counts when it is larger.
pub(super) const MAX_IN_A_ROW: usize = 4;

/// The last card of the chain `c` waits in, while it waits for that card's review.
pub(super) fn waits_with<'a>(p: &'a Pipeline, c: &Card) -> Option<&'a Card> {
    if c.status == "qa" {
        return package::tested_with(p, c);
    }
    if c.status != "review" {
        return None;
    }
    p.cards.iter().filter(|x| x.chain.contains(&c.id)).max_by_key(|x| x.chain.len())
}

/// In Review, and something will happen to it: not when it waits for a card that is blocked.
pub(super) fn in_review(p: &Pipeline, c: &Card) -> bool {
    c.status == "review" && waits_with(p, c).is_none_or(|last| last.status != "terblokir")
}

/// What the owner reads when they decide on a card that waits in a chain.
pub(super) fn refuse(p: &Pipeline, c: &Card) -> Result<(), String> {
    match waits_with(p, c) {
        Some(last) => Err(format!("{} diperiksa bersama {}: putuskan di kartu {}.", c.id, last.id, last.id)),
        None => Ok(()),
    }
}

/// The earlier cards of the chain `c` ends.
pub(super) fn earlier<'a>(p: &'a Pipeline, c: &'a Card) -> impl Iterator<Item = &'a Card> {
    c.chain.iter().filter_map(|id| p.cards.iter().find(|x| x.id == *id))
}

/// The card the worker of `c` goes on with: the next one of its package that
/// can start; for a card of no package the one that waited for it, and none
/// when several did (they run side by side).
pub(super) fn follower<'a>(p: &'a Pipeline, s: &Orchestration, c: &Card) -> Option<&'a Card> {
    if c.decision || c.last_check {
        return None;
    }
    let now = crate::helpers::time::now_ms();
    let settled = |dep: &String| *dep == c.id || c.chain.contains(dep) || p.cards.iter().any(|x| x.id == *dep && x.status == "selesai");
    let open = |x: &&Card| (x.status == "backlog" || (x.status == "dikerjakan" && x.session.is_empty())) && !x.decision && x.deps.iter().all(settled);
    let free = |x: &&Card| x.chain.is_empty() && x.hold_until <= now;
    if let Some(all) = package::package_of(p, s, &c.id) {
        return p.cards.iter().filter(|x| x.id != c.id && all.cards.contains(&x.id)).filter(open).find(free);
    }
    let mut next = p.cards.iter().filter(open).filter(|x| x.deps.contains(&c.id));
    let one = next.next()?;
    (next.next().is_none() && one.module.is_empty() && free(&one)).then_some(one)
}

/// The session may work on `card` too: the same agent, on a model at least as
/// capable as the card asks for, with quota left and not too much behind it
/// for the `more` cards it would do.
fn suits(s: &Orchestration, p: &Pipeline, card: &Card, worker: &sessions::SessionInfo, more: usize) -> bool {
    let agent = agent_for(s, p, card, "");
    let Ok(run) = levels::concrete(s, card, &agent, levels::Role::Work, quota_used) else { return false };
    let same = run.agent == worker.agent && run.model == worker.model;
    let spent = levels::spent(s, quota_used(&worker.agent, &worker.model));
    worker.managed && !spent && (same || levels::covers(s, card, &agent, &worker.level))
        && p.cards.iter().filter(|c| c.session == worker.id).count() + more <= MAX_IN_A_ROW.max(s.package_max as usize).max(package::package_of(p, s, &card.id).map_or(0, |x| x.cards.len()))
}

/// Nothing happened to the card but the work itself: no findings to check again first.
fn clean_run(c: &Card) -> bool {
    c.revisions + c.qa_fails + c.merge_conflicts == 0 && c.findings.trim().is_empty()
}

/// The session works on from one card to the next: the lists show the new one.
fn rename(worker: &str, card: &Card, branch: Option<String>) {
    sessions::update(worker, |x| {
        x.title = format!("{} · {}", card.id, sessions::short(&card.title, 40));
        if let Some(branch) = branch {
            x.branch = branch;
        }
    });
}

/// Types a task (second) into a session (first).
pub(super) type Deliver = fn(&str, &str) -> Result<(), String>;

/// The card the worker goes on with when it reports `id` done with `note`,
/// and the folder; None when `id` goes to its tests and review now.
fn ahead(root: &Path, p: &mut Pipeline, s: &Orchestration, id: &str, note: &str, worker: &sessions::SessionInfo) -> Option<(Card, PathBuf)> {
    let card = p.cards.iter().find(|c| c.id == id)?.clone();
    if !p.orch.running || !branches::active(root, s) || !clean_run(&card) || gate(root, p, "issues").is_err() {
        return None;
    }
    if convergence::failed_check(note) || (s.tests_required && !convergence::passed_check(note)) {
        return None;
    }
    let next = follower(p, s, &card)?.id.clone();
    ensure_level(s, p, &next);
    let then = p.cards.iter().find(|c| c.id == next)?.clone();
    if !suits(s, p, &then, worker, 1) || worktrees::has_branch(root, &branches::issue_branch(&then)) {
        return None;
    }
    let here = branches::work_dir(root, s, &card).ok()?;
    // The next card's commits would take what this one left uncommitted with them.
    let (_, tree) = branches::snapshot(&here).ok()?;
    (!tree.starts_with("dirty-")).then_some((then, here))
}

/// Its worker goes on after `id`: the whole test suite and the conflicts with
/// the dev branch wait for the end of the chain.
pub(super) fn goes_on(root: &Path, p: &mut Pipeline, s: &Orchestration, id: &str, note: &str, worker: Option<&sessions::SessionInfo>) -> bool {
    worker.is_some_and(|w| ahead(root, p, s, id, note, w).is_some())
}

/// `id` was reported done and would go to its review: its worker goes on
/// with the next card. Returns what the worker is told, or
/// None when the card goes to its review now. `deliver`: the worker's turn is
/// over (Jarwo ran the tests), so the task is typed into its session.
pub(super) fn carry_on(root: &Path, p: &mut Pipeline, s: &Orchestration, id: &str, note: &str, worker: Option<sessions::SessionInfo>, deliver: Option<Deliver>) -> Option<String> {
    let worker = worker?;
    let (mut then, here) = ahead(root, p, s, id, note, &worker)?;
    let card = p.cards.iter().find(|c| c.id == id)?.clone();
    let next = then.id.clone();
    then.chain = card.chain.iter().cloned().chain([card.id.clone()]).collect();
    then.session = worker.id.clone();
    let file = task_file(&here, &then, "", &worker.id, &card_prompt(root, &here, p, &then, &worker.id, "")).ok()?;
    let task = task_prompt(&file);
    if let Some(deliver) = deliver {
        deliver(&worker.id, &task).ok()?;
    }
    let now = crate::helpers::time::now_ms();
    for c in p.cards.iter_mut() {
        if c.id == id {
            c.status = "review".into();
            c.reviewer.clear();
            c.ai_waiting = true;
            c.review_tries = 0;
            c.chain.clear();
            c.updated = now;
            c.notes.push(note.into());
            c.notes.push(format!("Diperiksa bersama {next}, yang dikerjakan di sesi yang sama."));
        } else if c.id == next {
            c.status = "dikerjakan".into();
            c.session = then.session.clone();
            c.chain = then.chain.clone();
            c.work_attempts = c.work_attempts.saturating_add(1);
            c.updated = now;
            c.notes.push(format!("Dijalankan di sesi {}, melanjutkan {id}.", worker.id));
        }
    }
    share(p, id, &next, &worker.id);
    rename(&worker.id, &then, None);
    p.event(id, "done", &["chain"], format!("{id} selesai dikerjakan → {next} dilanjutkan di sesi yang sama"));
    p.event(&next, "takes_over", &[id], "");
    Some(say(
        format!("Tercatat. {id} diperiksa bersama issue berikutnya. Jangan berhenti: lanjutkan dengan {next} di sesi dan folder ini. {task}"),
        format!("Recorded. {id} is reviewed together with the next issue. Do not stop: go on with {next} in this session and folder. {task}"),
    ))
}

/// The tokens and tool calls of a shared session are counted on each card from where it took over.
fn share(p: &mut Pipeline, from: &str, to: &str, session: &str) {
    let used = crate::domains::usage::sessions::kept(session).unwrap_or_default();
    for c in p.cards.iter_mut() {
        if c.id == from {
            diagnostics::left(c, session, &used);
        } else if c.id == to {
            diagnostics::joined(c, session, &used);
        }
    }
}

/// Where each earlier card of the chain goes once it is merged, asked before
/// the merge like `passed` itself.
pub(super) type Route = (String, &'static str, String, &'static str);

pub(super) fn routes(root: &Path, s: &Orchestration, p: &Pipeline, last: &Card) -> Vec<Route> {
    earlier(p, last).map(|c| {
        // The files are the chain's: they are on its last card's branch.
        let on = Card { chain: last.chain.clone(), ..c.clone() };
        let (status, why, disposition) = passed(root, s, p, &on);
        (c.id.clone(), status, why, disposition)
    }).collect()
}

/// The chain was merged with its last card: its earlier cards go on too.
/// `review`: the AI reviewer's report; None when the owner decided.
pub(super) fn land(p: &mut Pipeline, last: &str, routes: Vec<Route>, review: Option<&str>) {
    let now = crate::helpers::time::now_ms();
    let ids: Vec<String> = routes.iter().map(|r| r.0.clone()).chain([last.to_string()]).collect();
    let Some(end) = p.cards.iter_mut().find(|c| c.id == last) else { return };
    let branch = end.chain.first().cloned().unwrap_or_default();
    end.chain.clear();
    end.on_branch.clone_from(&branch);
    let (revision, tree) = (end.review_revision.clone(), end.verification_tree.clone());
    for (id, status, why, disposition) in routes {
        let Some(c) = p.cards.iter_mut().find(|c| c.id == id) else { continue };
        let first = c.notes.len();
        c.status = status.into();
        c.on_branch.clone_from(&branch);
        c.ai_waiting = false;
        c.reviewer.clear();
        c.tester.clear();
        c.vm.clear();
        c.updated = now;
        c.last_failure.clear();
        c.diagnostics.get_or_insert_with(Default::default).last_vm_route = Some(disposition.into());
        c.notes.push(if review.is_some() { format!("Lulus review bersama {last}.") } else { format!("Pemilik menyetujui bersama {last}.") });
        let (who, what) = if review.is_some() { ("reviewer", "agreed") } else { ("owner", "approved") };
        steps::add(c, who, what, "");
        if let Some(report) = review {
            (c.review_revision, c.verification_tree) = (revision.clone(), tree.clone());
            c.notes.push(report.into());
            history::record(c, false, report, first);
        }
        if !why.is_empty() {
            c.notes.push(why);
        }
        p.event(&id, "passed_with", &[last, status], format!("{id} lulus bersama {last} → {status}"));
    }
    package::bundle_qa(p, &ids);
}

/// The worker's session is still with this card: no other card has it, and
/// its folder is on the card's branch.
pub(super) fn with_card(root: &Path, s: &Orchestration, p: &Pipeline, c: &Card) -> bool {
    let taken = p.cards.iter().any(|x| x.id != c.id && x.session == c.session && x.status != "selesai" && !c.chain.contains(&x.id) && !c.qa_with.contains(&x.id));
    let Some(worker) = sessions::get(&c.session).filter(|_| !taken) else { return false };
    !branches::active(root, s) || branches::work_dir(root, s, c).is_ok_and(|dir| inside(&worker.cwd, &dir))
}

/// Another card's work still runs in this session.
pub(super) fn in_use(p: &Pipeline, session: &str) -> bool {
    p.cards.iter().any(|c| c.session == session && c.status != "selesai")
}

fn inside(cwd: &str, dir: &Path) -> bool {
    worktrees::norm(cwd) == worktrees::norm(&dir.display().to_string())
}

/// The folder of a card just done that `card` can take over: ours, nothing
/// left uncommitted, and the card has no branch yet. One it waited for first.
fn warm(root: &Path, s: &Orchestration, p: &Pipeline, card: &Card) -> Option<usize> {
    if !branches::active(root, s) || !card.chain.is_empty() || worktrees::has_branch(root, &branches::issue_branch(card)) {
        return None;
    }
    let mut found: Vec<usize> = (0..p.cards.len()).filter(|i| {
        let c = &p.cards[*i];
        c.status == "selesai" && !c.folder.is_empty() && worktrees::is_ours(&c.folder)
            && worktrees::git_ok(Path::new(&c.folder), &["status", "--porcelain"]).is_some_and(|s| s.is_empty())
    }).collect();
    found.sort_by_key(|i| !card.deps.contains(&p.cards[*i].id));
    found.first().copied()
}

/// A session on a card that starts: in the folder of a card just done when
/// there is one, with its worker when the card waited for it; else in a new
/// folder (`start_card`).
pub(super) fn begin(root: &Path, p: &mut Pipeline, s: &Orchestration, card: &Card, agent: &str) -> Result<sessions::SessionInfo, String> {
    let Some(at) = warm(root, s, p, card) else {
        // Stopped before its report: what was done is still in its folder.
        let again = card.work_attempts > 0 && branches::active(root, s) && worktrees::has_branch(root, &branches::issue_branch(card));
        let extra = if again { recovery::brief(card, ui_language::agent_language().english()) } else { String::new() };
        return start_card(root, p, card, agent, &extra);
    };
    let (from, folder) = (p.cards[at].clone(), PathBuf::from(&p.cards[at].folder));
    let branch = branches::issue_branch(card);
    let worker = sessions::get(&from.session).filter(|w| {
        w.alive && matches!(w.state.as_str(), "idle" | "done") && !sessions::stopped_by_owner(&w.id) && card.deps.contains(&from.id)
            && inside(&w.cwd, &folder) && !in_use(p, &w.id) && suits(s, p, card, w, package::left_in(p, s, &card.id))
    });
    // As when the folder goes (branches::tidy): who else is in it has nothing left to do there.
    for other in branches::sessions_in(&folder) {
        if worker.as_ref().is_none_or(|w| w.id != other) {
            sessions::stop(&other);
        }
    }
    if let Err(e) = worktrees::rebranch(&folder, &branch, &branches::dev_branch(p)) {
        tracing::warn!(%e, card = %card.id, "pipeline: folder not taken over");
        return start_card(root, p, card, agent, "");
    }
    p.cards[at].folder.clear();
    if let Some(worker) = worker {
        let told = task_file(&folder, card, "", &worker.id, &card_prompt(root, &folder, p, card, &worker.id, ""))
            .and_then(|file| launch::send_prompt(&worker.id, &task_prompt(&file), "orchestration"));
        if told.is_ok() {
            share(p, &from.id, &card.id, &worker.id);
            rename(&worker.id, card, Some(branch));
            p.event(&card.id, "takes_over", &[&from.id], format!("{} memakai folder dan sesi {}", card.id, from.id));
            return Ok(worker);
        }
        sessions::stop(&worker.id);
    }
    p.event(&card.id, "takes_folder", &[&from.id], format!("{} memakai folder {}", card.id, from.id));
    start_card(root, p, card, agent, "")
}

/// What the worker of a later card is told about the branch it is on.
pub(super) fn work_rule(c: &Card, english: bool) -> String {
    if c.chain.is_empty() {
        return String::new();
    }
    let before = c.chain.join(", ");
    if english {
        format!(" This branch already holds {before}, done just before and not reviewed yet: one review at the end reads them together with this issue. Its findings may be about any of them; they are yours to fix.")
    } else {
        format!(" Branch ini sudah berisi {before}, yang baru selesai dan belum direview: satu review di akhir memeriksanya bersama issue ini. Temuannya bisa tentang issue yang mana saja; kamu yang memperbaikinya.")
    }
}

/// What the reviewer of a chain is told about its earlier cards.
pub(super) fn review_rule(p: &Pipeline, c: &Card, english: bool) -> String {
    if c.chain.is_empty() {
        return String::new();
    }
    let list = earlier(p, c).map(|x| format!("{}: {} — {}", x.id, x.title, x.criteria.join("; "))).collect::<Vec<_>>().join("\n");
    if english {
        format!(" The branch also holds the issues done just before this one, not reviewed yet. Check their criteria too; your one verdict (kode {}) counts for all of them:\n{list}\n", c.id)
    } else {
        format!(" Branch ini juga berisi issue yang dikerjakan tepat sebelumnya dan belum direview. Periksa juga kriterianya; satu keputusanmu (kode {}) berlaku untuk semuanya:\n{list}\n", c.id)
    }
}
