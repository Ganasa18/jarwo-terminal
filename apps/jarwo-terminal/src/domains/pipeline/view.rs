//! What the window and the phone read of a pipeline.

use super::*;

/// Resolve evidence from the saved card. Never open a path or VM supplied by a phone.
pub fn qa_media(root: &Path, name: &str, request: &Value) -> Result<Value, String> {
    use crate::domains::{qa, workspace::files};
    let p = {
        let _guard = LOCK.lock().unwrap();
        load(root, name)?
    };
    let c = p.cards.iter().find(|c| request["card"] == c.id).ok_or("Kartu tidak ditemukan.")?;
    match request["kind"].as_str() {
        Some("screen") if c.status == "qa" && !c.tester.is_empty() && request["tester"] == c.tester => {
            let plain = files::plain_path(&root.to_string_lossy());
            if ![root, Path::new(&plain)].iter().any(|r| qa::name_for(r, &p.name, &c.id) == c.vm) {
                return Err("VM tidak cocok dengan kartu.".into());
            }
            qa::media::screen(&c.tester, &c.vm)
        }
        Some("video") => qa::media::video(root, card_recording(c, request)?, request),
        _ => Err("Bukti QA tidak tersedia.".into()),
    }
}

fn card_recording<'a>(card: &'a Card, request: &Value) -> Result<&'a str, String> {
    card.recordings.iter()
        .find(|r| request["recording"].as_str() == Some(r.as_str()))
        .and_then(|r| r.strip_prefix(".jarwo/qa/recordings/"))
        .filter(|file| file.strip_prefix(&format!("{}-", card.id))
            .and_then(|s| s.strip_suffix(".mp4")).is_some_and(|s| s.parse::<u64>().is_ok()))
        .ok_or_else(|| "Rekaman tidak cocok dengan kartu.".into())
}

#[test]
fn only_saved_recordings_for_this_card() {
    let mut card = Card::default();
    card.id = "ISS-001".into();
    let valid = ".jarwo/qa/recordings/ISS-001-123.mp4";
    let other = ".jarwo/qa/recordings/ISS-002-123.mp4";
    card.recordings = vec![valid.into(), other.into()];
    assert_eq!(card_recording(&card, &json!({"recording":valid})).unwrap(), "ISS-001-123.mp4");
    assert!(card_recording(&card, &json!({"recording":other})).is_err());
    card.recordings.clear();
    assert!(card_recording(&card, &json!({"recording":valid})).is_err());
}

/// The pipeline with what the window needs beside it.
pub fn open(root: &Path, name: &str) -> Result<Value, String> {
    let p = {
        let _guard = LOCK.lock().unwrap();
        load(root, name)?
    };
    let running = RUNNING.lock().unwrap().iter().any(|(r, n)| r == root && n == name.trim());
    let gates: Value = ["prd", "alur", "ui", "issues"].iter().map(|s| (s.to_string(), json!(gate(root, &p, s).err()))).collect::<serde_json::Map<_, _>>().into();
    let s = orchestration(root);
    let mut p = p;
    // An orchestrator running before a restart goes on, and cards locked on
    // sessions from before it are noticed ended (resume_all does it at start too).
    #[cfg(not(test))]
    let running = if !running && (p.orch.running || watched(&p)) {
        watch(root, name);
        true
    } else {
        running
    };
    p.orch.running = p.orch.running && running;
    // The window's log is the sentences; the phone asks for the events (log.rs).
    p.orch.events.clear();
    p.orch.worked.clear();
    // The logs are read in the background: new numbers show the next time.
    crate::domains::usage::sessions::kick(diagnostics::runs(&p));
    Ok(json!({
        "revision": p.revision,
        "pipeline": p,
        "test_runs": test_gate::view(root, &p),
        "issue_metrics": diagnostics::summary(&p, crate::helpers::time::now_ms()),
        "gates": gates,
        "ready": ready(&p.cards),
        // Cards worked as one, and why a ready card waits for one (package.rs).
        "packages": packages(&p.cards, s.package_max),
        "holds": package::holds(&p, &s),
        // Who would work on each card (cast.rs), and the new issues while the owner may still look at them.
        "cast": cast::plans(&p, &s),
        // No card waits for the owner: an AI reviewer picks the version (versions.rs).
        "alone": versions::alone(&s),
        "plan": grouping::plan(&p).iter().map(|c| c.id.clone()).collect::<Vec<_>>(),
        "diagrams": flow_diagrams(root, &p.name),
        "design": design_name(&p),
          "platform": if p.ui.platform.is_empty() { spec::load_state(root, name).map(|state| state.platform).unwrap_or_default() } else { p.ui.platform.clone() },
        "designs": project_docs::list(root, &project_docs::DESIGN).into_iter().map(|entry| entry.name).collect::<Vec<_>>(),
        "design_ready": require_design(root, &p, "ui").is_ok(),
        "flows": spec::folder(root, &p.name).ok().and_then(|dir| std::fs::read_to_string(dir.join("USER_FLOW.md")).ok()).map(|text| user_flows(&text)).unwrap_or_default(),
        "issue_running": issue_running(&p),
        // The agent asked the owner with tanya_pengguna, at any stage: answered in Spec.
        "question": spec::pending_for(root, name),
    }))
}

/// When Jarwo starts: every blueprint whose orchestrator was running, or
/// whose cards wait on sessions or queues, is served by the ticker again, so
/// the flow goes on after the app or the PC was closed.
pub fn resume_all() {
    let _ = STARTED.set(crate::helpers::time::now_ms());
    for w in crate::domains::workspace::projects::workspaces() {
        let Ok(root) = crate::domains::workspace::files::workspace_root(&w.path) else { continue };
        let Ok(dirs) = std::fs::read_dir(root.join("docs").join("spec")) else { continue };
        for dir in dirs.flatten() {
            let Ok(text) = std::fs::read_to_string(dir.path().join(FILE)) else { continue };
            let Ok(p) = serde_json::from_str::<Pipeline>(&text) else { continue };
            if p.orch.running || watched(&p) {
                tracing::info!(blueprint = %p.name, root = %root.display(), "pipeline: resumed after start");
                watch(&root, &p.name);
            }
        }
    }
}

/// One row of the phone's blueprint list: the gates and the board, counted.
/// A blueprint without pipeline.json has empty statuses and no cards.
pub fn summary(root: &Path, name: &str) -> Value {
    let p = {
        let _guard = LOCK.lock().unwrap();
        load(root, name)
    };
    let Ok(p) = p else { return json!({}) };
    let running = p.orch.running && RUNNING.lock().unwrap().iter().any(|(r, n)| r == root && n == name.trim());
    let count = |status: &str| p.cards.iter().filter(|c| c.status == status).count();
    // The vote the owner waits on: a running AI round, else a tie.
    let voting = ["berjalan", "seri"].iter().find_map(|status| STAGES.iter().filter_map(|s| p.review(s).ok()).find(|r| r.mode == "ai" && r.status == *status));
    json!({
        "revision": p.revision,
        "prd": p.prd.status, "alur": p.alur.status, "ui": p.ui.status,
        "cards_total": p.cards.len(), "cards_done": count("selesai"), "cards_blocked": count("terblokir"), "cards_active": count("dikerjakan"),
        "votes_in": voting.map_or(0, |r| last_votes(&r.votes).iter().filter(|v| v.reviewer != OWNER).count()),
        "reviewers": voting.map_or(0, |r| r.reviewers.len()),
        "orchestrator_running": running,
        "issue_running": issue_running(&p),
        "cards": steps::board(&p),
        "roads": road::roads(root, &p, &orchestration(root)),
    })
}

/// The cards of every blueprint that QA tests or tested in a VM, for the
/// phone's list of tests; their pictures come from `qa_media`.
pub fn tested_cards(root: &Path) -> Vec<Value> {
    spec::list(root).iter().filter_map(|b| b["name"].as_str()).flat_map(|name| {
        let p = {
            let _guard = LOCK.lock().unwrap();
            load(root, name)
        };
        p.map(|p| tested(name, &p.cards)).unwrap_or_default()
    }).collect()
}

fn tested(blueprint: &str, cards: &[Card]) -> Vec<Value> {
    cards.iter().filter(|c| c.status == "qa" || c.qa_fails > 0 || !c.recordings.is_empty()).map(|c| json!({
        "blueprint": blueprint, "id": c.id, "title": c.title, "status": c.status, "tester": c.tester,
        "qa_fails": c.qa_fails, "recordings": c.recordings, "updated": c.updated,
    })).collect()
}

#[test]
fn only_cards_qa_worked_on_are_tests() {
    let card = |id: &str, status: &str, fails: u32| Card { id: id.into(), status: status.into(), qa_fails: fails, ..Card::default() };
    let rows = tested("Toko", &[card("ISS-001", "selesai", 0), card("ISS-002", "qa", 0), card("ISS-003", "dikerjakan", 1)]);
    assert_eq!(rows.iter().map(|r| r["id"].as_str().unwrap()).collect::<Vec<_>>(), ["ISS-002", "ISS-003"]);
    assert_eq!(rows[0]["blueprint"], "Toko");
}

/// The design Review UI looks at: its name, a hash of its content (the
/// version a picture of it belongs to; not the file's time, which drawing a
/// screen touches) and its screens (name, size, the USER_FLOW
/// codes its name mentions). Screens the owner marked as references are not
/// part of the design.
pub fn ui_screens(root: &Path, name: &str) -> Result<(String, u64, Vec<Value>), String> {
    let p = {
        let _guard = LOCK.lock().unwrap();
        load(root, name)?
    };
    let design = design_name(&p);
    if !project_docs::list(root, &project_docs::DESIGN).iter().any(|e| e.name == design) {
        return Ok((design, 0, Vec::new()));
    }
    let doc = project_docs::load(root, &project_docs::DESIGN, &design)?;
    let version = {
        use std::hash::{Hash, Hasher};
        let mut h = std::collections::hash_map::DefaultHasher::new();
        doc.to_string().hash(&mut h);
        h.finish()
    };
    let codes: Vec<String> = spec::folder(root, &p.name).ok().and_then(|dir| std::fs::read_to_string(dir.join("USER_FLOW.md")).ok()).map(|text| user_flows(&text)).unwrap_or_default().iter().filter_map(|f| f["code"].as_str().map(str::to_string)).collect();
    let screens = doc["screens"].as_array().map(Vec::as_slice).unwrap_or_default().iter().filter(|s| s["ref"] != true).map(|s| {
        let title = s["name"].as_str().unwrap_or_default().to_string();
        let words: Vec<String> = title.split(|c: char| !c.is_alphanumeric()).map(str::to_uppercase).collect();
        let flows: Vec<&String> = codes.iter().filter(|c| words.iter().any(|w| w == *c)).collect();
        json!({ "id": s["id"], "name": title, "width": s["w"].as_f64().unwrap_or(390.0).round() as u64, "height": s["h"].as_f64().unwrap_or(844.0).round() as u64, "flows": flows })
    }).collect();
    Ok((design, version, screens))
}
