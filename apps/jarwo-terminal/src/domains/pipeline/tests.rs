use super::*;

mod approval;
mod versions;
mod chain;
mod convergence;
mod factory_speed;
mod package;
mod review_stuck;
mod security_review;
mod test_gate;

#[test]
fn user_flows_give_each_flow_and_its_steps() {
    let text = "# Alur pengguna\n\n## Alur 1 · Tambah tugas\n\n| # | Langkah | Layar |\n|---|---|---|\n| 1 | Ketik judul | Daftar |\n| 2 | Simpan | Daftar |\n\n```mermaid\nflowchart TD\n  A -->|ya| B\n```\n\n## Alur 2: Hapus tugas\n| # | Langkah |\n| --- | --- |\n| 1 | Konfirmasi |\n\n## Catatan\nbukan alur\n| a | b |\n|---|---|\n| x | y |\n";
    let flows = user_flows(text);
    assert_eq!(flows.len(), 2);
    assert_eq!((flows[0]["code"].as_str(), flows[0]["name"].as_str(), flows[0]["steps"].as_u64()), (Some("A1"), Some("Tambah tugas"), Some(2)));
    assert_eq!((flows[1]["code"].as_str(), flows[1]["name"].as_str(), flows[1]["steps"].as_u64()), (Some("A2"), Some("Hapus tugas"), Some(1)));
}

fn v(who: &str, verdict: &str) -> Vote {
    Vote { reviewer: who.into(), verdict: verdict.into(), ..Default::default() }
}

fn card(id: &str, prio: &str, deps: &[&str], status: &str) -> Card {
    Card { id: id.into(), title: id.into(), priority: prio.into(), deps: deps.iter().map(|d| d.to_string()).collect(), status: status.into(), ..Default::default() }
}

#[test]
fn ai_voting_waits_for_every_reviewer_then_takes_the_majority() {
    assert_eq!(tally("ai", 2, &[v("a", "setuju")]), "berjalan");
    assert_eq!(tally("ai", 2, &[v("a", "setuju"), v("b", "setuju")]), "disetujui");
    assert_eq!(tally("ai", 2, &[v("a", "setuju"), v("b", "revisi")]), "seri");
    assert_eq!(tally("ai", 3, &[v("a", "setuju"), v("b", "revisi"), v("c", "tolak")]), "revisi");
    assert_eq!(tally("ai", 3, &[v("a", "tolak"), v("b", "tolak"), v("c", "setuju")]), "ditolak");
    assert_eq!(tally("ai", 3, &[v("a", "setuju"), v("b", "setuju"), v("c", "tolak")]), "disetujui");
}

#[test]
fn a_reviewer_who_votes_again_counts_once() {
    assert_eq!(tally("ai", 2, &[v("a", "revisi"), v("a", "setuju")]), "berjalan");
    assert_eq!(tally("ai", 2, &[v("a", "revisi"), v("a", "setuju"), v("b", "setuju")]), "disetujui");
}

#[test]
fn the_owner_decides_and_breaks_ties() {
    assert_eq!(tally("manusia", 0, &[]), "berjalan");
    assert_eq!(tally("manusia", 0, &[v(OWNER, "setuju")]), "disetujui");
    assert_eq!(tally("ai", 2, &[v("a", "setuju"), v("b", "revisi"), v(OWNER, "revisi")]), "revisi");
    assert_eq!(tally("ai", 2, &[v("a", "tolak"), v("b", "tolak"), v(OWNER, "setuju")]), "disetujui");
}

#[test]
fn prd_can_be_reviewed_manually_before_the_rest_of_the_blueprint_is_written() {
    let root = std::env::temp_dir().join(format!("jt-prd-{}-{}", std::process::id(), crate::helpers::time::now_ms()));
    let name = "OfficeHub";
    spec::create(&root, name, "Internal office workspace", "").unwrap();
    assert!(review_decide(&root, name, "prd", "setuju", "").is_err());
    std::fs::write(spec::folder(&root, name).unwrap().join("PRD.md"), "# OfficeHub").unwrap();
    assert!(review_start(&root, name, "prd", "unknown", &[], "").is_err());
    let approval = review_decide(&root, name, "prd", "setuju", "Siap lanjut").unwrap();
    assert_eq!(approval["pipeline"]["prd"]["status"], "disetujui");
    assert!(approval["gates"]["alur"].as_str().unwrap().contains("USER_FLOW.md"));
    std::fs::write(spec::folder(&root, name).unwrap().join("USER_FLOW.md"), "# Alur OfficeHub").unwrap();
    assert!(open(&root, name).unwrap()["gates"]["alur"].is_null());
    assert_eq!(open(&root, name).unwrap()["pipeline"]["prd"]["votes"][0]["notes"], "Siap lanjut");
    assert!(open(&root, name).unwrap()["pipeline"]["prd"]["reviewers"].as_array().unwrap().is_empty());
    assert!(root.starts_with(std::env::temp_dir()));
    std::fs::remove_dir_all(root).unwrap();
}

#[test]
fn assigned_reviewers_can_vote_without_session_environment_or_hooks() {
    let root = std::env::temp_dir().join(format!("jt-voting-{}-{}", std::process::id(), crate::helpers::time::now_ms()));
    let name = "OfficeHub";
    spec::create(&root, name, "Internal office workspace", "").unwrap();
    edit(&root, name, |p| {
        p.prd = Review { mode: "ai".into(), status: "berjalan".into(), reviewers: vec!["first".into(), "second".into()], ..Default::default() };
        Ok(())
    }).unwrap();
    let first = json!({ "reviewer": "first", "tahap": "prd", "keputusan": "setuju" });
    let second = json!({ "reviewer": "second", "tahap": "prd", "keputusan": "setuju" });
    assert!(assigned_session(&json!({"jarwo_terminal": "first"}), &second, "reviewer").is_err());
    assert!(assigned_session(&Value::Null, &Value::Null, "reviewer").is_err());
    let request = Value::Null;
    vote(&root, name, assigned_session(&request, &first, "reviewer").unwrap(), &first).unwrap();
    assert_eq!(load(&root, name).unwrap().prd.status, "berjalan");
    vote(&root, name, assigned_session(&request, &second, "reviewer").unwrap(), &second).unwrap();
    assert_eq!(load(&root, name).unwrap().prd.status, "disetujui");
    assert!(root.starts_with(std::env::temp_dir()));
    std::fs::remove_dir_all(root).unwrap();
}

#[test]
fn dependencies_must_exist_and_not_loop() {
    assert!(check_deps(&[card("A", "P0", &[], "backlog"), card("B", "P1", &["A"], "backlog")]).is_ok());
    assert!(check_deps(&[card("A", "P0", &["X"], "backlog")]).unwrap_err().contains("X"));
    assert!(check_deps(&[card("A", "P0", &["B"], "backlog"), card("B", "P0", &["A"], "backlog")]).unwrap_err().contains("melingkar"));
    assert!(check_deps(&[card("A", "P0", &["A"], "backlog")]).is_err());
    assert!(check_deps(&[card("A", "P0", &[], "backlog"), card("A", "P1", &[], "backlog")]).is_err());
}

#[test]
fn empty_revision_is_rejected_before_trying_to_send_to_an_agent() {
    let root = std::env::temp_dir().join(format!("jt-empty-revision-{}-{}", std::process::id(), crate::helpers::time::now_ms()));
    spec::create(&root, "Review", "Test", "author").unwrap();
    std::fs::write(spec::folder(&root, "Review").unwrap().join("PRD.md"), "# Review").unwrap();
    assert!(revise(&root, "Review", "prd", "missing-session", "").unwrap_err().contains("catatan revisi"));
    assert!(root.starts_with(std::env::temp_dir()));
    std::fs::remove_dir_all(root).unwrap();
}

#[test]
fn ready_cards_follow_dependencies_then_priority_then_order() {
    let cards = vec![
        card("ISS-001", "P1", &[], "selesai"),
        card("ISS-002", "P2", &["ISS-001"], "backlog"),
        card("ISS-003", "P0", &["ISS-001"], "backlog"),
        card("ISS-004", "P0", &["ISS-005"], "backlog"),
        card("ISS-005", "P1", &[], "dikerjakan"),
        card("ISS-006", "P2", &[], "backlog"),
    ];
    assert_eq!(ready(&cards), vec!["ISS-003", "ISS-002", "ISS-006"]);
}

/// A worker that failed with no other agent of its level left: the card is
/// back in the backlog, unlocked, and waits out its hold before it is taken again.
#[test]
fn a_card_every_agent_failed_on_waits_in_the_backlog() {
    let root = std::env::temp_dir().join(format!("jt-fail-{}-{}", std::process::id(), crate::helpers::time::now_ms()));
    let s = Orchestration { executor: "claude".into(), ..Default::default() };
    let mut p = Pipeline { name: "Toko".into(), ..Default::default() };
    p.cards = vec![Card { session: "s-gone".into(), ..card("ISS-001", "P0", &[], "dikerjakan") }, card("ISS-002", "P1", &[], "backlog")];
    let tell = worker_failed(&root, &mut p, &s, "ISS-001", "10 menit tanpa output").unwrap();
    assert!(tell.contains("kembali ke Backlog"), "{tell}");
    let c = &p.cards[0];
    assert_eq!((c.status.as_str(), c.session.as_str()), ("backlog", ""));
    assert!(c.hold_until > crate::helpers::time::now_ms());
    assert_eq!(ready(&p.cards), vec!["ISS-002"], "held: not taken again yet");
    assert!(held(&p), "the orchestrator keeps going for it");
    p.cards[0].hold_until = 1;
    assert_eq!(ready(&p.cards), vec!["ISS-001", "ISS-002"]);
    assert!(!held(&p));
}

/// The owner stopped everything: a worker that ends is not replaced, now or
/// after a restart of Jarwo; the card waits until they start it again.
#[test]
fn no_agent_takes_over_while_the_owner_paused_it() {
    let root = std::env::temp_dir().join(format!("jt-paused-{}-{}", std::process::id(), crate::helpers::time::now_ms()));
    let s = Orchestration { executor: "claude".into(), ..Default::default() };
    for resumed in [false, true] {
        let mut p = Pipeline { name: "Toko".into(), ..Default::default() };
        p.orch.paused = true;
        p.cards = vec![Card { session: "s-gone".into(), ..card("ISS-001", "P0", &[], "dikerjakan") }];
        let tell = if resumed { worker_resumed(&root, &mut p, &s, "ISS-001") } else { worker_failed(&root, &mut p, &s, "ISS-001", "10 menit tanpa output") };
        assert!(tell.unwrap().contains("eksekusi dijeda"));
        let c = &p.cards[0];
        assert_eq!((c.status.as_str(), c.session.as_str(), c.hold_until, c.recoveries, c.work_attempts), ("backlog", "", 0, 0, 0));
        assert!(!watched(&p));
    }
}

#[test]
fn issues_from_the_generator() {
    let list = serde_json::json!([
        { "kode": "iss-001", "judul": "Skema database", "prioritas": "p0", "kriteria": ["migrasi jalan"], "label": "db, backend" },
        { "judul": "API cuti", "tergantung": ["ISS-001"] },
    ]);
    let cards = parse_issues(list.as_array().unwrap()).unwrap();
    assert_eq!(cards[0].id, "ISS-001");
    assert_eq!(cards[0].priority, "P0");
    assert_eq!(cards[0].labels, vec!["db", "backend"]);
    assert_eq!(cards[1].id, "ISS-002");
    assert_eq!(cards[1].priority, "P2");
    assert_eq!(cards[1].status, "backlog");
    assert!(parse_issues(serde_json::json!([{ "judul": "x", "prioritas": "P9" }]).as_array().unwrap()).is_err());
    assert!(parse_issues(serde_json::json!([{ "judul": "x", "tergantung": ["ISS-404"] }]).as_array().unwrap()).is_err());
}

#[test]
fn a_late_worker_cannot_replace_a_reviewer_or_refill_recoveries() {
    let root = std::env::temp_dir().join(format!("jt-late-{}-{}", std::process::id(), crate::helpers::time::now_ms()));
    let name = "Late report";
    spec::create(&root, name, "Review ownership", "").unwrap();
    edit(&root, name, |p| {
        p.cards = vec![Card { session: "worker".into(), reviewer: "reviewer".into(),
            recoveries: MAX_LIMIT_TRIES - 1, ..card("ISS-001", "P0", &[], "review") }];
        assert!(reserve_recovery(p, "ISS-001"));
        Ok(())
    }).unwrap();
    assert!(report(&root, name, "worker", "ISS-001", "selesai", "", ("vm", "late")).is_ok());
    assert!(report(&root, name, "worker", "ISS-001", "dikerjakan", "", ("", "")).is_err());
    let mut saved = load(&root, name).unwrap();
    assert!(!reserve_recovery(&mut saved, "ISS-001"));
    let c = &saved.cards[0];
    assert_eq!((c.status.as_str(), c.reviewer.as_str(), c.qa_hint.as_str()), ("review", "reviewer", ""));
    std::fs::remove_dir_all(root).unwrap();
}

#[test]
fn a_card_moved_into_progress_needs_an_agent_to_run_it() {
    let root = std::env::temp_dir().join(format!("jt-move-run-{}-{}", std::process::id(), crate::helpers::time::now_ms()));
    let name = "Move runs";
    spec::create(&root, name, "Moving starts work", "").unwrap();
    edit(&root, name, |p| {
        p.cards = vec![card("ISS-001", "P0", &[], "backlog")];
        Ok(())
    }).unwrap();
    // No executor chosen: refused, nothing changed (moving starts an agent, it never just parks the card).
    let err = card_move(&root, name, "ISS-001", "dikerjakan", "").unwrap_err();
    assert!(err.contains("agen eksekutor"), "{err}");
    let p = load(&root, name).unwrap();
    assert_eq!((p.cards[0].status.as_str(), p.cards[0].session.as_str()), ("backlog", ""));
    // Other moves need no agent.
    card_move(&root, name, "ISS-001", "review", "").unwrap();
    assert_eq!(load(&root, name).unwrap().cards[0].status, "review");
    // Moving a card must not replenish execution budgets.
    edit(&root, name, |p| {
        p.cards[0].qa_fails = 1;
        p.cards[0].qa_tries = 2;
        p.cards[0].revisions = 1;
        p.cards[0].retries = 1;
        Ok(())
    }).unwrap();
    card_move(&root, name, "ISS-001", "backlog", "").unwrap();
    let saved = load(&root, name).unwrap();
    let c = &saved.cards[0];
    assert_eq!((c.qa_fails, c.qa_tries, c.revisions, c.retries), (1, 2, 1, 1));
    assert!(root.starts_with(std::env::temp_dir()));
    std::fs::remove_dir_all(root).unwrap();
}

#[test]
fn assigned_work_stays_locked_until_the_worker_reports_even_without_live_session() {
    let root = std::env::temp_dir().join(format!("jt-locked-{}-{}", std::process::id(), crate::helpers::time::now_ms()));
    let name = "Locked queue";
    spec::create(&root, name, "Queue locking", "").unwrap();
    edit(&root, name, |p| {
        let mut task = card("ISS-001", "P0", &[], "dikerjakan");
        task.session = "worker-awaiting-registration".into();
        p.cards = vec![task, card("ISS-002", "P1", &["ISS-001"], "backlog")];
        Ok(())
    }).unwrap();
    for status in ["backlog", "review", "selesai", "terblokir"] {
        assert!(card_move(&root, name, "ISS-001", status, "").is_err(), "assigned work moved to {status}");
    }
    assert_eq!(load(&root, name).unwrap().cards[0].status, "dikerjakan");
    assert!(ready(&load(&root, name).unwrap().cards).is_empty());
    assert!(root.starts_with(std::env::temp_dir()));
    std::fs::remove_dir_all(root).unwrap();
}

#[test]
fn accepted_blueprint_issues_enter_kanban_in_dependency_order() {
    let base = std::env::temp_dir().canonicalize().unwrap();
    let root = base.join(format!("jt-full-flow-{}-{}", std::process::id(), crate::helpers::time::now_ms()));
    let name = "OfficeHub";
    spec::create(&root, name, "Internal office workspace", "").unwrap();
    let docs = spec::folder(&root, name).unwrap();
    for file in ["PRD.md", "USER_FLOW.md"] { std::fs::write(docs.join(file), "# OfficeHub").unwrap(); }
    assert!(review_decide(&root, name, "alur", "setuju", "").is_err());
    review_decide(&root, name, "prd", "setuju", "").unwrap();
    review_decide(&root, name, "alur", "setuju", "").unwrap();
    assert!(review_decide(&root, name, "ui", "setuju", "").is_err());
    project_docs::save(&root, &project_docs::DESIGN, "Alternate UI", &json!({"screens": [{"name":"Dashboard"}]})).unwrap();
    link_design(&root, name, "Alternate UI").unwrap();
    review_decide(&root, name, "ui", "setuju", "").unwrap();
    edit(&root, name, |p| { p.issue_session = "generator".into(); Ok(()) }).unwrap();
    let list = json!([
        {"kode":"ISS-001","judul":"Fondasi","prioritas":"P2","modul":"Dasar","berkas":["src/db.rs"],"ukuran":"sedang"},
        {"kode":"ISS-002","judul":"API","prioritas":"P0","tergantung":["ISS-001"],"modul":"API","berkas":["src/api.rs"],"ukuran":"sedang"},
    ]);
    let list = list.as_array().unwrap();
    assert!(submit_issues(&root, name, "other", list).is_err());
    submit_issues(&root, name, "generator", list).unwrap();
    assert_eq!(open(&root, name).unwrap()["ready"], json!(["ISS-001"]));
    assert!(card_move(&root, name, "ISS-002", "selesai", "").is_err());
    assert_eq!(card_move(&root, name, "ISS-001", "selesai", "").unwrap()["ready"], json!(["ISS-002"]));
    assert!(submit_issues(&root, name, "generator", list).is_err());
    assert!(root.canonicalize().unwrap().starts_with(&base));
    std::fs::remove_dir_all(root).unwrap();
}

fn blueprint_with_prd(tag: &str) -> PathBuf {
    let root = std::env::temp_dir().join(format!("jt-{tag}-{}-{}", std::process::id(), crate::helpers::time::now_ms()));
    spec::create(&root, "Rev", "Revision test", "").unwrap();
    std::fs::write(spec::folder(&root, "Rev").unwrap().join("PRD.md"), "# PRD").unwrap();
    root
}

#[test]
fn a_layout_waits_for_the_owner_except_in_a_dark_factory_or_a_design_stage() {
    let root = blueprint_with_prd("alone");
    assert!(!design_alone(&root, "Kedai"), "a design of its own: the owner is in the chat");
    edit(&root, "Rev", |p| { p.ui.target = "Kedai".into(); Ok(()) }).unwrap();
    assert!(design_alone(&root, "Kedai"));
    assert!(!design_alone(&root, "Lain"));
    edit(&root, "Rev", |p| { p.ui.status = "disetujui".into(); Ok(()) }).unwrap();
    assert!(!design_alone(&root, "Kedai"), "approved: a change after it is asked for by the owner");
    orchestration_save(&root, preset("dark", Orchestration { executor: "test".into(), reviewer: "test".into(), ..Default::default() })).unwrap();
    assert!(design_alone(&root, "Lain"));
    let _ = std::fs::remove_dir_all(root);
}

#[test]
fn every_change_raises_the_revision_and_stale_decisions_are_refused() {
    let root = blueprint_with_prd("revision");
    assert_eq!(open(&root, "Rev").unwrap()["revision"], 1, "a pipeline without a file starts at 1");
    assert_eq!(review_start(&root, "Rev", "prd", "manusia", &[], "").unwrap()["revision"], 2);
    // A phone that read revision 1 decides: refused, and nothing is written.
    let stale = guarded(Guard { revision: Some(1), ..Guard::default() }, || review_decide(&root, "Rev", "prd", "setuju", ""));
    assert_eq!(stale.unwrap_err(), STALE);
    // A decision on another round than the one running.
    let other_round = guarded(Guard { revision: Some(2), round: Some(("prd".into(), 0)), ..Guard::default() }, || review_decide(&root, "Rev", "prd", "setuju", ""));
    assert_eq!(other_round.unwrap_err(), STALE);
    assert_eq!(open(&root, "Rev").unwrap()["revision"], 2);
    let guard = Guard { revision: Some(2), round: Some(("prd".into(), 1)), note: "dari HP: setujui PRD".into(), ..Guard::default() };
    let done = guarded(guard, || review_decide(&root, "Rev", "prd", "setuju", "")).unwrap();
    assert_eq!(done["revision"], 3);
    assert_eq!(done["pipeline"]["prd"]["status"], "disetujui");
    assert!(done["pipeline"]["orch"]["log"].as_array().unwrap().last().unwrap().as_str().unwrap().ends_with("dari HP: setujui PRD"));
    // The guard held for that call only.
    assert_eq!(review_decide(&root, "Rev", "prd", "setuju", "").unwrap()["revision"], 4);
    std::fs::remove_dir_all(root).unwrap();
}

#[test]
fn two_devices_deciding_at_once_one_wins() {
    let root = blueprint_with_prd("race");
    let seen = review_start(&root, "Rev", "prd", "manusia", &[], "").unwrap()["revision"].as_u64().unwrap();
    let decide = |root: PathBuf| std::thread::spawn(move || guarded(Guard { revision: Some(seen), ..Guard::default() }, || review_decide(&root, "Rev", "prd", "setuju", "")));
    let results = [decide(root.clone()), decide(root.clone())].map(|t| t.join().unwrap());
    assert_eq!(results.iter().filter(|r| r.is_ok()).count(), 1);
    assert!(results.iter().any(|r| r.as_ref().err().map(String::as_str) == Some(STALE)));
    std::fs::remove_dir_all(root).unwrap();
}

#[test]
fn a_blueprint_without_pipeline_has_an_empty_summary() {
    let root = blueprint_with_prd("summary");
    let s = summary(&root, "Rev");
    assert_eq!((s["prd"].as_str(), s["cards_total"].as_u64(), s["orchestrator_running"].as_bool()), (Some(""), Some(0), Some(false)));
    assert!(!spec::folder(&root, "Rev").unwrap().join(FILE).exists(), "reading writes nothing");
    assert!(ui_screens(&root, "Rev").unwrap().2.is_empty());
    std::fs::remove_dir_all(root).unwrap();
}

#[test]
fn each_mode_fills_what_happens_after_a_report() {
    let semi = Orchestration::default();
    assert_eq!((semi.mode.as_str(), semi.auto_start, semi.after_done.as_str(), semi.on_blocked.as_str()), ("semi", true, "review", "stop"));
    let manual = preset("manual", semi.clone());
    assert!(!manual.auto_start);
    let dark = preset("dark", Orchestration { reviewer: "codex".into(), ..semi.clone() });
    assert_eq!((dark.after_done.as_str(), dark.on_blocked.as_str(), dark.reviewer.as_str()), ("ai", "retry", "codex"));
    let c = card("ISS-001", "P0", &[], "dikerjakan");
    assert_eq!(after_worker(&semi, &c, "selesai"), Next::Status("review"));
    assert_eq!(after_worker(&dark, &c, "selesai"), Next::AiReview);
    // Dark factory without a reviewer chosen falls back to the owner's Review.
    assert_eq!(after_worker(&Orchestration { reviewer: String::new(), ..dark.clone() }, &c, "selesai"), Next::Status("review"));
    assert_eq!(after_worker(&Orchestration { after_done: "selesai".into(), ..semi.clone() }, &c, "selesai"), Next::Passed);
    assert_eq!(after_worker(&semi, &c, "terblokir"), Next::Status("terblokir"));
    assert_eq!(after_worker(&dark, &c, "terblokir"), Next::Retry);
    assert_eq!(after_worker(&dark, &Card { retries: MAX_RETRIES, ..c.clone() }, "terblokir"), Next::Status("terblokir"));
}

#[test]
fn the_ai_reviewer_sends_back_twice_then_the_owner_decides() {
    let c = card("ISS-001", "P0", &[], "review");
    assert_eq!(after_reviewer(&c, "selesai"), Next::Passed);
    assert_eq!(after_reviewer(&c, "revisi"), Next::Revise);
    assert_eq!(after_reviewer(&Card { revisions: 1, ..c.clone() }, "revisi"), Next::Revise);
    assert_eq!(after_reviewer(&Card { revisions: MAX_REVISIONS, ..c.clone() }, "revisi"), Next::Status("terblokir"));
    assert_eq!(after_reviewer(&c, "terblokir"), Next::Status("terblokir"));
}

#[test]
fn a_card_goes_to_the_agent_its_label_names_then_the_executor() {
    let s = Orchestration { executor: "claude".into(), labels: vec![LabelRule { label: "frontend".into(), agent: "codex".into() }], ..Orchestration::default() };
    let p = Pipeline::default();
    let mut ui = card("ISS-002", "P1", &[], "backlog");
    ui.labels = vec!["Frontend".into()];
    assert_eq!(agent_for(&s, &p, &ui, ""), "codex");
    assert_eq!(agent_for(&s, &p, &card("ISS-003", "P1", &[], "backlog"), ""), "claude");
    // The one the owner picked wins; with nothing set, what the blueprint ran before.
    assert_eq!(agent_for(&s, &p, &ui, "opencode"), "opencode");
    let mut old = Pipeline::default();
    old.settings.worker = "codex".into();
    assert_eq!(agent_for(&Orchestration::default(), &old, &card("ISS-004", "P1", &[], "backlog"), ""), "codex");
    assert_eq!(agent_for(&Orchestration::default(), &p, &ui, ""), "");
}

#[test]
fn workspace_orchestration_is_saved_checked_and_read_back() {
    let root = std::env::temp_dir().join(format!("jt-orch-{}-{}", std::process::id(), crate::helpers::time::now_ms()));
    std::fs::create_dir_all(&root).unwrap();
    assert_eq!(orchestration(&root), Orchestration::default());
    let dark = preset("dark", Orchestration::default());
    assert!(orchestration_save(&root, dark.clone()).unwrap_err().contains("AI reviewer"));
    let mut ok = Orchestration { reviewer: "codex".into(), parallel: 9, ..dark };
    ok.labels = vec![LabelRule { label: " Backend ".into(), agent: "claude".into() }, LabelRule { label: "".into(), agent: "x".into() }];
    orchestration_save(&root, ok).unwrap();
    let back = orchestration(&root);
    assert_eq!((back.mode.as_str(), back.parallel, back.labels.len(), back.labels[0].label.as_str()), ("dark", MAX_PARALLEL, 1, "backend"));
    assert!(root.starts_with(std::env::temp_dir()));
    std::fs::remove_dir_all(root).unwrap();
}

#[test]
fn queues_run_three_at_once_and_qa_one_until_raised() {
    let s = Orchestration::default();
    assert_eq!((s.parallel, s.review_parallel, s.qa.parallel, s.max_sessions), (3, 3, 1, 8));
    assert!(!s.qa.enabled, "QA needs Docker: the owner turns it on");
}

/// Whether the rules alone send a card to QA (undecided: tested, to be safe).
fn needs_qa(q: &Qa, labels: &[String], files: Option<&[String]>) -> bool {
    rule(q, labels, files).is_none_or(|(vm, _)| vm)
}

#[test]
fn what_people_see_is_tested_docs_and_tests_are_not() {
    for path in ["src/pages/cuti.tsx", "web/components/Card.vue", "app/routes/leave.ts", "styles/site.css", "lib/screens/home.dart", "api/leave.rs"] {
        assert!(shows_in_app(path), "{path}");
    }
    for path in ["README.md", "docs/spec/x/PRD.md", "src/pages/cuti.test.tsx", "tests/api.rs", "scripts/build.mjs", "Cargo.toml", "src/db/schema.rs", ""] {
        assert!(!shows_in_app(path), "{path}");
    }
    let on = Qa { enabled: true, ..Qa::default() };
    let docs = ["docs/guide.md".to_string()];
    let ui = ["README.md".to_string(), "src/components/Form.tsx".to_string()];
    assert!(!needs_qa(&on, &[], Some(&docs)));
    assert!(needs_qa(&on, &[], Some(&ui)));
    // Files git cannot tell: tested, to be safe.
    assert!(needs_qa(&on, &[], None));
    // Labels win over the files; every card with route "all".
    assert!(needs_qa(&on, &["Perlu-QA".to_string()], Some(&docs)));
    assert!(!needs_qa(&on, &["tanpa-qa".to_string()], Some(&ui)));
    assert!(needs_qa(&Qa { route: "all".into(), ..on.clone() }, &[], Some(&docs)));
    // QA off: done at once, whatever the label.
    assert!(!needs_qa(&Qa::default(), &["perlu-qa".to_string()], Some(&ui)));
}

#[test]
fn a_card_the_rules_leave_open_follows_the_agent_that_passed_it() {
    let on = Qa { enabled: true, ..Qa::default() };
    let ui = ["src/components/ShopLink.astro".to_string()];
    // Screens changed, or files unknown on a shared branch: judged (Jev, then the agent).
    assert!(rule(&on, &[], Some(&ui)).is_none());
    assert!(rule(&on, &[], None).is_none());
    assert_eq!(rule(&on, &[], Some(&["docs/guide.md".to_string()])).map(|r| r.0), Some(false));
    let mut c = Card { qa_hint: "tanpa_vm".into(), qa_why: "18 browser tests cover it".into(), ..Card::default() };
    assert_eq!(agent_call(&c), Some((false, "menurut agen: 18 browser tests cover it".to_string())));
    c.qa_hint = "vm".into();
    c.qa_why.clear();
    assert!(agent_call(&c).is_some_and(|(vm, why)| vm && !why.is_empty()));
    c.qa_hint.clear();
    assert!(agent_call(&c).is_none(), "nobody said: tested to be safe");
}

#[test]
fn qa_sends_back_as_often_as_allowed_then_the_owner_decides() {
    let s = Orchestration { qa: Qa { enabled: true, max_fails: 2, ..Qa::default() }, ..Orchestration::default() };
    let c = card("ISS-001", "P0", &[], "qa");
    assert_eq!(after_tester(&s, &c, "selesai"), Next::Status("selesai"));
    assert_eq!(after_tester(&s, &c, "revisi"), Next::QaFail);
    assert_eq!(after_tester(&s, &Card { qa_fails: 2, ..c.clone() }, "revisi"), Next::Status("terblokir"));
    assert_eq!(after_tester(&s, &c, "terblokir"), Next::Status("terblokir"));
    // The tester: its own, then the card reviewer, then the executor.
    let p = Pipeline::default();
    assert_eq!(tester_for(&Orchestration { executor: "codex".into(), ..s.clone() }, &p, &c), "codex");
    assert_eq!(tester_for(&Orchestration { executor: "codex".into(), reviewer: "claude".into(), ..s.clone() }, &p, &c), "claude");
    assert_eq!(tester_for(&Orchestration { qa: Qa { agent: "opencode".into(), ..s.qa.clone() }, reviewer: "claude".into(), ..s.clone() }, &p, &c), "opencode");
}

#[test]
fn a_passed_card_waits_in_qa_or_is_done_and_a_full_review_queue_waits() {
    let root = std::env::temp_dir().join(format!("jt-qa-flow-{}-{}", std::process::id(), crate::helpers::time::now_ms()));
    std::fs::create_dir_all(&root).unwrap();
    let mut p = Pipeline { name: "QA uji".into(), ..Pipeline::default() };
    let mut ui = card("ISS-001", "P0", &[], "review");
    ui.labels = vec!["perlu-qa".into()];
    let docs = Card { labels: vec!["tanpa-qa".into()], ..card("ISS-002", "P1", &[], "review") };
    let reviewing = Card { reviewer: "s-rev".into(), ..card("ISS-003", "P1", &[], "review") };
    p.cards = vec![ui, docs, reviewing, Card { session: "s-work".into(), ..card("ISS-004", "P2", &[], "dikerjakan") }];
    let s = Orchestration { review_parallel: 1, qa: Qa { enabled: true, ..Qa::default() }, ..Orchestration::default() };
    assert_eq!(busy(&p), 2);
    advance(&root, &mut p, &s, "ISS-001", Next::Passed, "");
    advance(&root, &mut p, &s, "ISS-002", Next::Passed, "");
    let status = |p: &Pipeline, id: &str| p.cards.iter().find(|c| c.id == id).unwrap().status.clone();
    assert_eq!(status(&p, "ISS-001"), "qa");
    assert_eq!(status(&p, "ISS-002"), "selesai");
    assert!(qa_active(&p));
    // One reviewer at a time: the next card waits in Review instead of starting one.
    assert!(!review_slot(&p, &s));
    advance(&root, &mut p, &s, "ISS-004", Next::AiReview, "");
    let c = p.cards.iter().find(|c| c.id == "ISS-004").unwrap();
    assert_eq!((c.status.as_str(), c.ai_waiting, c.reviewer.as_str()), ("review", true, ""));
    assert!(p.orch.log.iter().any(|l| l.contains("ISS-001 lulus review → antrean QA")));
    assert!(p.orch.log.iter().any(|l| l.contains("ISS-002 lulus review → selesai tanpa QA")));
    RUNNING.lock().unwrap().retain(|(r, _)| r != &root);
    std::fs::remove_dir_all(root).unwrap();
}

#[test]
fn qa_settings_are_checked_and_kept_in_bounds() {
    let root = std::env::temp_dir().join(format!("jt-qa-set-{}-{}", std::process::id(), crate::helpers::time::now_ms()));
    std::fs::create_dir_all(&root).unwrap();
    let base = Orchestration::default();
    let bad = |qa: Qa| orchestration_save(&root, Orchestration { qa, ..base.clone() }).unwrap_err();
    assert!(bad(Qa { route: "kadang".into(), ..Qa::default() }).starts_with("QA:"));
    assert!(bad(Qa { screen: "800x600".into(), ..Qa::default() }).starts_with("layar VM"));
    assert!(bad(Qa { app_url: "localhost:3000".into(), ..Qa::default() }).contains("http"));
    let big = Qa { enabled: true, parallel: 50, ram_gb: 512, cpus: 0, disk_gb: 1, ..Qa::default() };
    orchestration_save(&root, Orchestration { parallel: 6, review_parallel: 0, qa: big, ..base.clone() }).unwrap();
    let back = orchestration(&root);
    assert_eq!((back.parallel, back.review_parallel), (6, 1));
    assert_eq!((back.qa.parallel, back.qa.ram_gb, back.qa.cpus, back.qa.disk_gb), (MAX_PARALLEL, 32, 1, 5));
    std::fs::remove_dir_all(root).unwrap();
}

#[test]
fn a_card_prompt_goes_through_a_file_and_a_short_safe_first_message() {
    let root = std::env::temp_dir().join(format!("jt-task-{}-{}", std::process::id(), crate::helpers::time::now_ms()));
    let c = card("ISS-002", "P0", &[], "backlog");
    let long = "Kerjakan issue ISS-002 dari Kanban blueprint \"Landing Page\" & lapor; ".repeat(20);
    let rel = task_file(&root, &c, "", "t1a2506fc08f1", &long).unwrap();
    assert_eq!(rel, ".jarwo/tasks/ISS-002-kerja-t1a2506fc08f1.md");
    assert_eq!(std::fs::read_to_string(root.join(&rel)).unwrap(), long);
    assert_eq!(task_file(&root, &c, "QA ", "s/../x", "t").unwrap(), ".jarwo/tasks/ISS-002-qa-sx.md");
    // What goes on the command line is plain words and the path: never typed into a dialog.
    assert!(crate::domains::session::adapters::safe_for_argv(&task_prompt(&rel)));
    assert!(!crate::domains::session::adapters::safe_for_argv(&long));
    std::fs::remove_dir_all(root).unwrap();
}

#[test]
fn a_card_locked_on_an_ended_session_is_freed_with_the_orchestrator_stopped() {
    let root = std::env::temp_dir().join(format!("jt-recover-{}-{}", std::process::id(), crate::helpers::time::now_ms()));
    let name = "Recover queue";
    spec::create(&root, name, "Recover", "").unwrap();
    edit(&root, name, |p| {
        let mut task = card("ISS-002", "P0", &[], "dikerjakan");
        task.session = "ended-before-reporting".into();
        p.cards = vec![task];
        Ok(())
    }).unwrap();
    let p = load(&root, name).unwrap();
    assert!(!p.orch.running && watched(&p));
    tick(&root, name).unwrap();
    let p = load(&root, name).unwrap();
    // No other agent to hand it to: back in the backlog, unlocked, held a while.
    assert_eq!((p.cards[0].status.as_str(), p.cards[0].session.as_str()), ("backlog", ""));
    assert!(p.cards[0].hold_until > 0);
    assert!(!watched(&p));
    // Freed: the owner can move it on.
    card_move(&root, name, "ISS-002", "terblokir", "").unwrap();
    std::fs::remove_dir_all(root).unwrap();
}

#[test]
fn cards_put_in_progress_early_wait_for_their_dependencies_up_to_the_queue_limit() {
    let root = std::env::temp_dir().join(format!("jt-wait-{}-{}", std::process::id(), crate::helpers::time::now_ms()));
    let name = "Wait queue";
    spec::create(&root, name, "Waiting", "").unwrap();
    orchestration_save(&root, Orchestration { executor: "codex".into(), parallel: 2, ..Orchestration::default() }).unwrap();
    edit(&root, name, |p| {
        p.cards = vec![
            Card { session: "s-scaffold".into(), ..card("ISS-001", "P0", &[], "dikerjakan") },
            card("ISS-002", "P0", &["ISS-001"], "backlog"),
            card("ISS-003", "P1", &["ISS-001"], "backlog"),
        ];
        Ok(())
    }).unwrap();
    // ISS-001 is not done: ISS-002 goes in and waits, no agent is started.
    card_move(&root, name, "ISS-002", "dikerjakan", "").unwrap();
    let p = load(&root, name).unwrap();
    let c = &p.cards[1];
    assert_eq!((c.status.as_str(), c.session.as_str()), ("dikerjakan", ""));
    assert!(p.orch.log.last().unwrap().contains("menunggu ISS-001"));
    assert!(watched(&p) && waiting_ready(&p).is_empty());
    // In progress holds two (the queue's limit), waiting cards included.
    let full = card_move(&root, name, "ISS-003", "dikerjakan", "").unwrap_err();
    assert!(full.contains("penuh (2/2)"), "{full}");
    // A waiting card is not locked: it can go back.
    card_move(&root, name, "ISS-002", "backlog", "").unwrap();
    // Done is still refused while a dependency is open, and says which.
    assert_eq!(card_move(&root, name, "ISS-002", "selesai", "").unwrap_err(), "Tunggu ISS-001 selesai dulu.");
    // Once ISS-001 is done, a waiting card is ready to start.
    edit(&root, name, |p| {
        p.cards[0].status = "selesai".into();
        p.cards[1].status = "dikerjakan".into();
        Ok(())
    }).unwrap();
    assert_eq!(waiting_ready(&load(&root, name).unwrap()), vec!["ISS-002".to_string()]);
    RUNNING.lock().unwrap().retain(|(r, _)| r != &root);
    std::fs::remove_dir_all(root).unwrap();
}

/// A re-review gets the last findings and the changes since, not the whole issue again.
#[test]
fn a_re_review_checks_only_the_last_findings_in_the_changes_since() {
    let root = std::env::temp_dir().join(format!("jt-rereview-{}-{}", std::process::id(), crate::helpers::time::now_ms()));
    std::fs::create_dir_all(&root).unwrap();
    let p = Pipeline { name: "Toko".into(), ..Pipeline::default() };
    let first = card("ISS-003", "P0", &[], "review");
    let full = review_prompt(&root, &root, &p, &first, "r1");
    assert!(full.contains("PRD.md"), "a first review reads the PRD: {full}");
    assert!(!full.contains("abc123"));

    let again = Card { findings: "ray.rs:195 overflows at Q1.30 headings".into(), reviewed: "abc123".into(), revisions: 1, ..first };
    let prompt = review_prompt(&root, &root, &p, &again, "r2");
    assert!(prompt.contains("ray.rs:195 overflows at Q1.30 headings"), "{prompt}");
    assert!(prompt.contains("git diff abc123..HEAD"), "{prompt}");
    assert!(!prompt.contains("PRD.md"), "no reading the whole issue again: {prompt}");
    std::fs::remove_dir_all(root).unwrap();
}

#[test]
fn an_agent_screen_that_says_its_limit_is_reached() {
    assert!(limit_hit("\x1b[31mCodex error: The usage limit has been reached\x1b[0m"));
    assert!(limit_hit("You've hit your limit · resets 3pm"));
    assert!(!limit_hit("test result: ok. 12 passed"));
    // Claude Code places its lines with cursor moves and carriage returns (a session of ISS-019).
    let claude = "\r\x1b[2C\x1b[31mYou've\x1b[1Chit\x1b[1Cyour\x1b[1C5-hour\x1b[1Climit\x1b[39m · resets 1:10pm (Asia/Jakarta)\r\x1b[3B\x1b[2C⚠ Usage\x1b[1Climit\x1b[1Creached\r\x1b[2C← for agents\r";
    assert!(limit_hit(claude));
    assert!(limit_hit("You’ve hit your weekly limit"));
    assert!(!limit_hit("the test hit your code, then the size limit of the list"));
    // 11:40 in Jakarta: an hour and a half to go.
    let now = 1_798_519_200_000;
    assert_eq!(limit_reset_ms(claude, now, 7 * 60).map(|at| (at - now) / 60_000), Some(90));
    // An old error scrolled far away is not the reason now.
    assert!(!limit_hit(&format!("rate limit\n{}", "x".repeat(4000))));
}

/// A QA run that ended without a verdict waits in the QA queue and is tested
/// again; after too many tries the owner decides. A usage limit gets more tries.
#[test]
fn qa_without_a_verdict_is_tried_again_then_the_owner_decides() {
    let root = std::env::temp_dir().join(format!("jt-qa-again-{}-{}", std::process::id(), crate::helpers::time::now_ms()));
    let s = Orchestration { qa: Qa { enabled: true, ..Qa::default() }, ..Default::default() };
    let mut p = Pipeline { name: "Toko".into(), ..Default::default() };
    p.cards = vec![Card { tester: "s-qa".into(), ..card("ISS-001", "P0", &[], "qa") }];
    for n in 1..=MAX_QA_TRIES {
        assert!(qa_again(&root, &mut p, &s, "ISS-001", "Sesi QA berakhir tanpa laporan", false, false).is_none());
        let c = &p.cards[0];
        assert_eq!((c.status.as_str(), c.tester.as_str(), c.qa_tries), ("qa", "", n));
        assert!(qa_held(c), "waits before the next try");
    }
    assert!(qa_again(&root, &mut p, &s, "ISS-001", "lagi", false, false).is_some());
    assert_eq!(p.cards[0].status, "terblokir");
    // The limit passes by itself: more tries before the owner is asked.
    p.cards[0] = Card { qa_tries: MAX_QA_TRIES, ..card("ISS-001", "P0", &[], "qa") };
    qa_again(&root, &mut p, &s, "ISS-001", LIMIT_WHY, true, false);
    assert_eq!(p.cards[0].status, "qa");
    assert!(p.cards[0].hold_until >= crate::helpers::time::now_ms() + LIMIT_HOLD_MS - 1000);
}

#[test]
fn when_the_agent_says_its_limit_passes() {
    // 2026-12-12 10:00:00 UTC; the owner's clock is UTC+7 (17:00).
    let now = 1_797_069_600_000;
    let at = |s: &str| limit_reset_ms(s, now, 7 * 60).map(|ms| (ms - now) / 60_000);
    assert_eq!(at("Usage limit reached. Try again in 4h 12m."), Some(252));
    assert_eq!(at("You've hit your usage limit, try again in 3 hours 5 minutes"), Some(185));
    assert_eq!(at("rate limit, resets in 37 min"), Some(37));
    assert_eq!(at("5-hour limit reached ∙ resets 8pm (Asia/Jakarta)"), Some(180));
    assert_eq!(at("try again at 5:30 PM."), Some(30));
    assert_eq!(at("limit reached, resets at 16:00"), Some(23 * 60), "passed today: tomorrow");
    assert_eq!(at("Codex error: The usage limit has been reached"), None, "no time: the usual wait");
    assert_eq!(at("resets 3"), None, "a bare number is no clock time");
    assert_eq!(at("try again in 30 days"), None, "past a week: the usual wait");
}

/// A project that already exists: no PRD review; PROJECT.md opens the issues,
/// and the flow and design stages run only when turned on.
#[test]
fn an_existing_project_goes_from_project_md_straight_to_issues() {
    let root = std::env::temp_dir().join(format!("jt-existing-{}-{}", std::process::id(), crate::helpers::time::now_ms()));
    let name = "Lama";
    spec::create_existing(&root, name, "").unwrap();
    stages_set(&root, name, false, false, "").unwrap();
    let p = load(&root, name).unwrap();
    assert!(p.existing);
    assert_eq!((p.prd.status.as_str(), p.alur.status.as_str(), p.ui.status.as_str()), ("dilewati", "dilewati", "dilewati"));
    assert!(gate(&root, &p, "issues").unwrap_err().contains("PROJECT.md"));
    let docs = spec::folder(&root, name).unwrap();
    std::fs::write(docs.join("PROJECT.md"), "# Lama").unwrap();
    assert!(gate(&root, &p, "issues").is_ok(), "PROJECT.md is enough");
    assert!(references(&p, "d").contains("d/PROJECT.md") && !references(&p, "d").contains("PRD.md"));
    // The flow turned on: its review comes first.
    stages_set(&root, name, true, false, "").unwrap();
    let p = load(&root, name).unwrap();
    assert_eq!(p.alur.status, "");
    assert!(gate(&root, &p, "issues").unwrap_err().contains("USER_FLOW.md"));
    // A blueprint made from an interview keeps its stages.
    spec::create(&root, "Baru", "Proyek baru dari interview", "").unwrap();
    assert!(stages_set(&root, "Baru", false, false, "").is_err());
    std::fs::remove_dir_all(root).unwrap();
}

/// Issues asked for after the first ones are added after them, with the next codes.
#[test]
fn issues_asked_for_later_are_added_after_the_cards_there() {
    let root = std::env::temp_dir().join(format!("jt-more-{}-{}", std::process::id(), crate::helpers::time::now_ms()));
    let name = "Lama";
    spec::create_existing(&root, name, "").unwrap();
    stages_set(&root, name, false, false, "").unwrap();
    std::fs::write(spec::folder(&root, name).unwrap().join("PROJECT.md"), "# Lama").unwrap();
    edit(&root, name, |p| {
        p.cards = vec![card("ISS-001", "P1", &[], "selesai"), card("ISS-002", "P1", &["ISS-001"], "selesai")];
        p.issue_session = "gen".into();
        Ok(())
    }).unwrap();
    let list = json!([
        {"kode":"ISS-001","judul":"Stop menghentikan rekaman","prioritas":"P1","modul":"Rekam","berkas":["src/rec.rs"],"ukuran":"sedang"},
        {"kode":"ISS-002","judul":"Ekspor CSV","prioritas":"P2","tergantung":["ISS-001"],"modul":"Ekspor","berkas":["src/csv.rs"],"ukuran":"Besar"},
    ]);
    let list = list.as_array().unwrap();
    assert!(submit_issues(&root, name, "gen", list).is_err(), "not asked: the cards stay as they are");
    edit(&root, name, |p| { p.issue_asked = true; Ok(()) }).unwrap();
    submit_issues(&root, name, "gen", list).unwrap();
    let p = load(&root, name).unwrap();
    let ids: Vec<(&str, Vec<String>)> = p.cards.iter().map(|c| (c.id.as_str(), c.deps.clone())).collect();
    assert_eq!(ids[2..], [("ISS-003", vec![]), ("ISS-004", vec!["ISS-003".to_string()])]);
    assert!(!p.issue_asked);
    let prompt = request_prompt(&p, "docs/spec/lama", "Tombol \"Stop\" & ekspor", "gen");
    assert!(prompt.contains("ISS-005") && prompt.contains("PROJECT.md") && prompt.contains("Tombol \"Stop\" & ekspor"));
    std::fs::remove_dir_all(root).unwrap();
}
