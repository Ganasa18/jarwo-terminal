//! The owner approved a card, but its branch conflicted with the dev branch:
//! a worker resolves the conflict, and then the card is done. What the owner
//! decided is not judged again, neither by the worker nor by a reviewer.
//! `Card::approved` holds the decision until the merge is in.

use super::*;

/// Merges tried by themselves for one approval: each needs another card that
/// went into the dev branch meanwhile.
pub(super) const MAX_MERGES: u32 = 4;

/// What the worker is told besides the conflict.
pub(super) fn rule(c: &Card, english: bool) -> &'static str {
    if c.settled && english {
        " The review is over: this version was chosen as it is, also where a criterion is not met. Only bring its branch and the dev branch together: do not judge the criteria again and do not work on what is still open. Report selesai when the merge is committed and the tests of the merged files pass. Report terblokir only when the merge itself cannot be finished."
    } else if c.settled {
        " Review-nya sudah selesai: versi ini sudah dipilih apa adanya, juga bila ada kriteria yang belum terpenuhi. Cukup satukan branch-nya dengan branch dev: jangan menilai ulang kriterianya dan jangan mengerjakan yang masih kurang. Lapor selesai bila hasil gabungan sudah di-commit dan tes untuk file yang digabung lulus. Lapor terblokir hanya bila penggabungannya sendiri tidak bisa diselesaikan."
    } else if !c.approved {
        ""
    } else if english {
        " The owner has approved this issue as it is, also where a criterion is not met. Only bring its branch and the dev branch together: do not judge the criteria again and do not work on what is still open. Report selesai when the merge is committed and the tests of the merged files pass, and name what is still open in the note. Report terblokir only when the merge itself cannot be finished."
    } else {
        " Pemilik sudah menyetujui issue ini apa adanya, juga bila ada kriteria yang belum terpenuhi. Cukup satukan branch-nya dengan branch dev: jangan menilai ulang kriterianya dan jangan mengerjakan yang masih kurang. Lapor selesai bila hasil gabungan sudah di-commit dan tes untuk file yang digabung lulus, lalu sebut yang masih kurang di catatan. Lapor terblokir hanya bila penggabungannya sendiri tidak bisa diselesaikan."
    }
}

/// Its branch goes into the dev branch without a conflict, with nothing left uncommitted.
fn settled(root: &Path, s: &Orchestration, p: &Pipeline, c: &Card) -> bool {
    branches::conflicts(root, s, p, c).is_none()
        && branches::current(root, s, p, c, false).is_ok_and(|(_, tree)| !tree.is_empty() && !tree.starts_with("dirty-"))
}

/// The worker reports an approved card blocked although the merge is in: said
/// once what the report is about. The line for the card, and the answer.
pub(super) fn hold_worker(root: &Path, s: &Orchestration, p: &Pipeline, c: &Card) -> Option<(String, String)> {
    const LINE: &str = "Laporan terblokir dikembalikan: pemilik sudah menyetujui kartu ini dan gabungannya sudah bersih.";
    if !(c.approved || c.settled) || c.notes.iter().any(|n| n == LINE) || !settled(root, s, p, c) {
        return None;
    }
    let english = ui_language::agent_language().english();
    let ask = say("Belum dicatat: gabungannya sudah bersih.".into(), "Not recorded yet: the merge is clean.".into());
    Some((LINE.into(), format!("{ask}{}", rule(c, english))))
}

/// The merge is done: the card waits for `land`, which needs the board's lock.
pub(super) fn merged(root: &Path, s: &Orchestration, p: &mut Pipeline, id: &str, note: &str) -> bool {
    let c = p.cards.iter().find(|c| c.id == id).unwrap();
    if !c.approved || c.merge_conflicts > MAX_MERGES || convergence::failed_check(note) || !settled(root, s, p, c) {
        return false;
    }
    let c = p.cards.iter_mut().find(|c| c.id == id).unwrap();
    c.status = "review".into();
    c.ai_waiting = false;
    c.updated = crate::helpers::time::now_ms();
    c.notes.push(note.into());
    p.log(format!("{id}: bentrok selesai digabung → keputusan pemilik dilanjutkan"));
    true
}

/// The owner's decision carried out. When it cannot be, the card stays in Review for the owner.
pub(super) fn land(root: &Path, name: &str, id: &str) {
    if let Err(e) = card_move(root, name, id, "selesai", "") {
        attention(root, name, &format!("{id} sudah kamu setujui tapi belum bisa digabung: {e}"));
    }
}
