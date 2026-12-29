//! Pipeline and Spec for the phone: the capabilities pipeline_read_v1,
//! spec_v1, pipeline_review_v1 and pipeline_control_v1 (contract in the
//! mobile repo, docs/PIPELINE_TERMINAL_INTEGRATION.md).
//!
//! Nothing is decided here. Every request calls the same `pipeline::*` and
//! `spec::*` functions the desktop calls, so the gates, the dependency and
//! the review rules stay in one place. What this adds is what a phone on a
//! shaky connection needs:
//!   - `operation_id`: an action is run once; asked again (a retry, or
//!     `pipeline_action_status` after a lost reply) it answers what it did.
//!   - `expected_revision` / `round`: a decision made on data the PC has
//!     since changed is refused (pipeline::Guard, checked under the lock).
//!   - every reply, errors too, carries the request's `request_id`.
//!
//! Changes reach the phones as events (infra::events::emit, sent from
//! pipeline::changed and domains/spec); the phone then reloads what it shows.

use std::collections::HashMap;
use std::path::Path;
use std::sync::Mutex;
use std::time::{Duration, Instant};

use serde_json::{json, Value};

use crate::domains::{pipeline, spec};
use crate::domains::pipeline::{Guard, Receiver};
use crate::domains::session::launch;
use crate::domains::session::launch::Start;
use crate::domains::workspace::files;
use crate::infra::events;

const READS: [&str; 10] = [
    "pipeline_qa_media",
    "pipeline_list",
    "pipeline_log",
    "pipeline_diagram",
    "pipeline_open",
    "pipeline_document",
    "pipeline_ui_manifest",
    "pipeline_subscribe",
    "pipeline_unsubscribe",
    "pipeline_action_status",
];

const ACTIONS: [&str; 16] = [
    "spec_create",
    "spec_answer",
    "pipeline_review_start",
    "pipeline_review_decide",
    "pipeline_review_skip",
    "pipeline_revise",
    "pipeline_ui_link",
    "pipeline_design_ui",
    "pipeline_issues_start",
    "pipeline_card_add",
    "pipeline_card_move",
    "pipeline_card_revise",
    "pipeline_orchestrate",
    "pipeline_settings_save",
    "pipeline_cards_clear",
    "pipeline_archive",
];

/// How long an action's result is kept for `pipeline_action_status`, and how many.
const KEEP: Duration = Duration::from_secs(24 * 60 * 60);
const MAX_OPERATIONS: usize = 500;

pub fn handles(kind: &str) -> bool {
    READS.contains(&kind) || ACTIONS.contains(&kind)
}

/// One request → one reply with the request's `type` and `request_id`.
pub async fn handle(r: Value) -> Value {
    let request_id = text(&r, "request_id").to_string();
    let kind = text(&r, "type").to_string();
    let result = if kind == "pipeline_ui_manifest" {
        super::gallery::manifest(r).await
    } else {
        tauri::async_runtime::spawn_blocking(move || reply(&r)).await.unwrap_or_else(|e| Err(e.to_string()))
    };
    match result {
        Ok(mut v) => {
            if !v.is_object() {
                v = json!({});
            }
            v["type"] = json!(kind);
            v["request_id"] = json!(request_id);
            v
        }
        Err(message) => super::error(&request_id, message),
    }
}

fn text<'a>(r: &'a Value, key: &str) -> &'a str {
    r[key].as_str().unwrap_or_default()
}

fn reply(r: &Value) -> Result<Value, String> {
    let kind = text(r, "type");
    match kind {
        "pipeline_action_status" => return Ok(status(text(r, "operation_id"))),
        // Events go to every phone (the list and Beranda change too): nothing to register.
        "pipeline_subscribe" | "pipeline_unsubscribe" => return Ok(json!({})),
        _ => {}
    }
    let root = files::workspace_root(text(r, "root"))?;
    let name = text(r, "name").trim();
    match kind {
        "pipeline_list" => Ok(list(&root)),
        "pipeline_log" if name.is_empty() => Ok(pipeline::logs(&root)),
        "pipeline_log" => pipeline::card_log(&root, name, text(r, "id")),
        "pipeline_open" => opened(&root, name),
        "pipeline_qa_media" => pipeline::qa_media(&root, name, r),
        "pipeline_document" => Ok(json!({ "text": spec::doc(&root, name, text(r, "file"))? })),
        "pipeline_diagram" => flow_diagram(&root, name, text(r, "diagram")),
        _ => once(text(r, "operation_id"), || act(&root, name, kind, r)),
    }
}

// ── Reading ───────────────────────────────────────────────────────────

/// One of the blueprint's flow diagrams ("spec <blueprint> - <flow>"), as
/// its nodes and edges: the phone draws it. Other diagrams stay on the PC.
fn flow_diagram(root: &Path, name: &str, diagram: &str) -> Result<Value, String> {
    let prefix = format!("spec {} - ", name).to_lowercase();
    if name.is_empty() || !diagram.trim().to_lowercase().starts_with(&prefix) {
        return Err("Diagram ini bukan alur blueprint tersebut.".into());
    }
    let doc = crate::domains::workspace::docs::load(root, &crate::domains::workspace::docs::DIAGRAM, diagram.trim())?;
    Ok(json!({ "name": diagram.trim(), "diagram": doc }))
}

/// The blueprints with their gates and board counted, and the questions waiting.
fn list(root: &Path) -> Value {
    let questions = spec::pending_in(root);
    let blueprints: Vec<Value> = spec::list(root)
        .into_iter()
        .map(|mut b| {
            let name = b["name"].as_str().unwrap_or_default().to_string();
            let slug = spec::slug(&name);
            b["question"] = json!(questions.iter().any(|q| q["blueprint"] == slug.as_str()));
            b["pipeline"] = pipeline::summary(root, &name);
            b
        })
        .collect();
    json!({ "blueprints": blueprints, "questions": questions, "setup": pipeline::setup(root) })
}

/// `flow_open` as the desktop gets it, with the blueprint's Spec beside it.
fn opened(root: &Path, name: &str) -> Result<Value, String> {
    let mut v = pipeline::open(root, name)?;
    v["spec"] = spec::open(root, name)?;
    Ok(v)
}

// ── Once per operation_id ─────────────────────────────────────────────

#[derive(Clone)]
enum Outcome {
    Running,
    Done(Value),
    Failed(String),
}

static OPERATIONS: Mutex<Option<HashMap<String, (Instant, Outcome)>>> = Mutex::new(None);

/// Runs `action` unless this operation already ran: then its result again.
fn once(operation: &str, action: impl FnOnce() -> Result<Value, String>) -> Result<Value, String> {
    let operation = operation.trim();
    if operation.is_empty() {
        return Err("operation_id wajib untuk tindakan dari HP.".into());
    }
    if operation.len() > 128 {
        return Err("operation_id terlalu panjang.".into());
    }
    {
        let mut guard = OPERATIONS.lock().unwrap();
        let seen = guard.get_or_insert_with(HashMap::new);
        match seen.get(operation).map(|(_, o)| o.clone()) {
            Some(Outcome::Done(v)) => return Ok(v),
            Some(Outcome::Failed(message)) => return Err(message),
            Some(Outcome::Running) => return Err("Tindakan ini masih diproses di PC.".into()),
            None => {
                prune(seen);
                seen.insert(operation.to_string(), (Instant::now(), Outcome::Running));
            }
        }
    }
    let result = std::panic::catch_unwind(std::panic::AssertUnwindSafe(action)).unwrap_or_else(|_| Err("PC gagal menjalankan tindakan ini.".into()));
    let outcome = match &result {
        Ok(v) => Outcome::Done(v.clone()),
        Err(message) => Outcome::Failed(message.clone()),
    };
    OPERATIONS.lock().unwrap().get_or_insert_with(HashMap::new).insert(operation.to_string(), (Instant::now(), outcome));
    result
}

/// Older than a day out; then the oldest, down to the limit.
fn prune(seen: &mut HashMap<String, (Instant, Outcome)>) {
    seen.retain(|_, (at, _)| at.elapsed() < KEEP);
    while seen.len() >= MAX_OPERATIONS {
        let Some(oldest) = seen.iter().filter(|(_, (_, o))| !matches!(o, Outcome::Running)).min_by_key(|(_, (at, _))| *at).map(|(k, _)| k.clone()) else { break };
        seen.remove(&oldest);
    }
}

/// What became of an action whose reply the phone did not get.
fn status(operation: &str) -> Value {
    let found = OPERATIONS.lock().unwrap().as_ref().and_then(|m| m.get(operation.trim()).map(|(_, o)| o.clone()));
    match found {
        Some(Outcome::Done(mut v)) => {
            v["status"] = json!("done");
            v
        }
        Some(Outcome::Failed(message)) => json!({ "status": "failed", "message": message }),
        // Still running, or never arrived (or the PC restarted): ask again later.
        _ => json!({ "status": "unknown" }),
    }
}

// ── Actions ───────────────────────────────────────────────────────────

fn stage_label(stage: &str) -> &'static str {
    match stage {
        "prd" => "PRD",
        "alur" => "Alur",
        "ui" => "UI",
        _ => "tahap",
    }
}

fn note(what: String) -> Guard {
    Guard { note: format!("dari HP: {what}"), ..Guard::default() }
}

/// The card as the phone showed it when the owner decided.
fn seen_card(r: &Value) -> Option<(String, u64)> {
    r["expected_updated"].as_u64().map(|at| (text(r, "id").to_string(), at))
}

/// A session running in the workspace, or a new one of an agent profile.
fn receiver(r: &Value) -> Result<Receiver<'_>, String> {
    match (text(r, "session").trim(), text(r, "agent").trim()) {
        (session, _) if !session.is_empty() => Ok(Receiver::Session(session)),
        (_, agent) if !agent.is_empty() => Ok(Receiver::Agent(agent)),
        _ => Err("Pilih sesi yang berjalan atau agen untuk sesi baru.".into()),
    }
}

fn act(root: &Path, name: &str, kind: &str, r: &Value) -> Result<Value, String> {
    let stage = text(r, "stage").trim();
    let expected = r["expected_revision"].as_u64();
    let v = match kind {
        "pipeline_archive" => {
            // Moved to the blueprint archive, not deleted; spec::archive refuses while work runs.
            spec::archive(root, name)?;
            tracing::info!(blueprint = name, "Jarwo Terminal remote: blueprint archived from the phone");
            announce(root, name);
            return Ok(json!({ "archived": name }));
        }
        "spec_create" => return spec_create(root, name, r),
        "spec_answer" => return spec_answer(root, name, r),
        "pipeline_review_start" => {
            let mode = text(r, "mode");
            let agents: Vec<String> = r["agents"].as_array().into_iter().flatten().filter_map(|a| a.as_str().map(str::to_string)).collect();
            let what = if mode == "ai" { format!("mulai voting AI {} ({} reviewer)", stage_label(stage), agents.len()) } else { format!("mulai review {} oleh pemilik", stage_label(stage)) };
            pipeline::guarded(note(what), || pipeline::review_start(root, name, stage, mode, &agents, text(r, "target")))
        }
        "pipeline_review_decide" => {
            let verdict = text(r, "verdict");
            let word = match verdict {
                "setuju" => "setujui",
                "revisi" => "minta revisi",
                "tolak" => "tolak",
                _ => "putuskan",
            };
            let guard = Guard {
                revision: expected,
                round: r["round"].as_u64().map(|n| (stage.to_string(), n as u32)),
                ..note(format!("{word} {}", stage_label(stage)))
            };
            pipeline::guarded(guard, || pipeline::review_decide(root, name, stage, verdict, text(r, "notes")))
        }
        "pipeline_review_skip" => pipeline::guarded(note(format!("lewati review {}", stage_label(stage))), || pipeline::review_skip(root, name, stage)),
        "pipeline_revise" => {
            let to = receiver(r)?;
            pipeline::guarded(note(format!("kirim revisi {} ke agen", stage_label(stage))), || pipeline::revise_to(root, name, stage, to, text(r, "notes")))
        }
        "pipeline_ui_link" => {
            let target = text(r, "target");
            pipeline::guarded(note(format!("Review UI memakai desain \"{}\"", target.trim())), || pipeline::link_design(root, name, target))
        }
        "pipeline_design_ui" => {
            let to = receiver(r)?;
            pipeline::guarded(note("minta agen membuat desain UI".into()), || pipeline::design_ui_to(root, name, to, text(r, "target"), text(r, "platform")))
        }
        "pipeline_issues_start" => pipeline::guarded(note("jalankan Issue Generator".into()), || pipeline::issues_start(root, name, text(r, "agent"))),
        "pipeline_card_add" => pipeline::guarded(note("tambah tugas".into()), || pipeline::card_add(root, name, &r["issue"])),
        "pipeline_cards_clear" => pipeline::guarded(note("kosongkan Kanban".into()), || pipeline::cards_clear(root, name)),
        "pipeline_card_move" => {
            let (id, to) = (text(r, "id"), text(r, "status"));
            let guard = Guard { revision: expected.filter(|_| seen_card(r).is_none()), card: seen_card(r), ..note(format!("pindahkan {id} ke {to}")) };
            pipeline::guarded(guard, || pipeline::card_move(root, name, id, to, text(r, "agent")))
        }
        "pipeline_card_revise" => {
            let id = text(r, "id");
            let guard = Guard { card: seen_card(r), ..note(format!("minta revisi {id}")) };
            pipeline::guarded(guard, || pipeline::card_revise(root, name, id, text(r, "notes")))
        }
        "pipeline_orchestrate" => {
            let run = r["run"].as_bool().ok_or("run harus true atau false.")?;
            let parallel = r["parallel"].as_u64().unwrap_or(0).min(u32::MAX as u64) as u32;
            let what = if run { "jalankan orchestrator".to_string() } else { "hentikan orchestrator".into() };
            pipeline::guarded(note(what), || pipeline::orchestrate(root, name, run, text(r, "agent"), parallel))
        }
        "pipeline_settings_save" => {
            let settings: pipeline::AgentSettings = serde_json::from_value(r["settings"].clone()).map_err(|e| format!("pengaturan tidak sah: {e}"))?;
            let guard = Guard { revision: expected, ..note("simpan pengaturan agen".into()) };
            pipeline::guarded(guard, || pipeline::settings_save(root, name, settings))
        }
        other => return Err(format!("tidak dikenal: {other}")),
    }?;
    tracing::info!(action = kind, blueprint = name, "Jarwo Terminal remote: Pipeline action from the phone");
    with_spec(root, name, v)
}

fn with_spec(root: &Path, name: &str, mut v: Value) -> Result<Value, String> {
    v["spec"] = spec::open(root, name)?;
    Ok(v)
}

/// A new blueprint and its writer: the desktop's "Mulai interview".
fn spec_create(root: &Path, name: &str, r: &Value) -> Result<Value, String> {
    let (description, platform) = (text(r, "description").trim(), text(r, "platform"));
    spec::check_new(name, description, platform)?;
    let to = receiver(r)?;
    let session = match to {
        Receiver::Session(id) => id.to_string(),
        Receiver::Agent(_) => launch::new_id(),
    };
    let created = spec::create_for_platform(root, name, description, &session, platform)?;
    let prompt = spec::kickoff(name.trim(), description, created["dir"].as_str().unwrap_or_default(), platform);
    let started = match to {
        Receiver::Session(id) => pipeline::type_into_in(root, id, &prompt),
        Receiver::Agent(agent) => launch::start(Start {
            agent: agent.into(), cwd: root.display().to_string(), title: Some(format!("Blueprint · {}", name.trim())),
            cols: 120, rows: 32, resume: None, prompt: Some(prompt), chain: Vec::new(), id: Some(session),
        })
        .map(|_| ()),
    };
    if let Err(error) = started {
        undo_create(root, name);
        return Err(error);
    }
    tracing::info!(blueprint = name, "Jarwo Terminal remote: blueprint started from the phone");
    announce(root, name);
    opened(root, name)
}

/// A blueprint made here: the desktop's Spec list and the other phones show it now.
fn announce(root: &Path, name: &str) {
    use tauri::Emitter;
    let root = root.display().to_string();
    if let Some(app) = pipeline::app() {
        let _ = app.emit_to(crate::app::window::LABEL, "spec-changed", json!({ "root": root, "name": name.trim() }));
    }
    events::emit(json!({ "type": "pipeline_changed", "root": root, "name": name.trim() }));
}

/// The writer never got its task: the blueprint just made goes again, so the
/// owner can try once more under the same name. Only what create wrote.
fn undo_create(root: &Path, name: &str) {
    if let Ok(dir) = spec::folder(root, name) {
        let _ = std::fs::remove_file(dir.join("spec.json"));
        let _ = std::fs::remove_dir(dir);
    }
}

fn spec_answer(root: &Path, name: &str, r: &Value) -> Result<Value, String> {
    let id = r["id"].as_u64().ok_or("id pertanyaan tidak sah.")?;
    let answer = text(r, "answer").trim();
    if answer.is_empty() {
        return Err("Jawaban kosong.".into());
    }
    if !spec::waits_for(id, root, name) {
        return Err("Pertanyaan ini sudah tidak menunggu di blueprint itu.".into());
    }
    spec::answer(id, answer)?;
    opened(root, name)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicUsize, Ordering};

    fn op() -> String {
        format!("test-{}-{}", std::process::id(), launch::new_id())
    }

    #[test]
    fn a_flow_diagram_is_read_only_for_its_own_blueprint() {
        let root = std::env::temp_dir().join(format!("jt-flow-diagram-{}", op()));
        let doc = json!({ "nodes": [{ "id": "A", "x": 0, "y": 0, "w": 140, "h": 56, "shape": "rect", "text": "Mulai" }], "edges": [] });
        crate::domains::workspace::docs::save(&root, &crate::domains::workspace::docs::DIAGRAM, "spec Toko - Alur 1 Bayar", &doc).unwrap();
        let read = flow_diagram(&root, "Toko", "spec Toko - Alur 1 Bayar").unwrap();
        assert_eq!(read["diagram"]["nodes"][0]["text"], "Mulai");
        assert!(flow_diagram(&root, "Lain", "spec Toko - Alur 1 Bayar").is_err());
        assert!(flow_diagram(&root, "", "spec Toko - Alur 1 Bayar").is_err());
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn the_same_operation_runs_once_and_answers_the_same() {
        let runs = AtomicUsize::new(0);
        let id = op();
        let action = || {
            runs.fetch_add(1, Ordering::SeqCst);
            Ok(json!({ "revision": 7 }))
        };
        assert_eq!(once(&id, action).unwrap()["revision"], 7);
        assert_eq!(once(&id, || { runs.fetch_add(1, Ordering::SeqCst); Ok(json!({ "revision": 8 })) }).unwrap()["revision"], 7);
        assert_eq!(runs.load(Ordering::SeqCst), 1);
        let s = status(&id);
        assert_eq!((s["status"].as_str(), s["revision"].as_u64()), (Some("done"), Some(7)));
    }

    #[test]
    fn a_failed_operation_is_remembered_as_failed() {
        let id = op();
        assert_eq!(once(&id, || Err("ditolak".into())).unwrap_err(), "ditolak");
        assert_eq!(once(&id, || Ok(json!({}))).unwrap_err(), "ditolak");
        let s = status(&id);
        assert_eq!((s["status"].as_str(), s["message"].as_str()), (Some("failed"), Some("ditolak")));
        assert_eq!(status("never-sent")["status"], "unknown");
        assert!(once("", || Ok(json!({}))).is_err(), "an action needs its operation_id");
    }

    #[test]
    fn the_store_stays_bounded() {
        let mut seen = HashMap::new();
        for i in 0..MAX_OPERATIONS + 20 {
            prune(&mut seen);
            seen.insert(format!("k{i}"), (Instant::now(), Outcome::Done(json!({}))));
        }
        assert!(seen.len() <= MAX_OPERATIONS);
        assert!(seen.contains_key(&format!("k{}", MAX_OPERATIONS + 19)), "the newest stays");
    }

    #[test]
    fn requests_name_their_kind() {
        for kind in ["pipeline_list", "pipeline_open", "spec_answer", "pipeline_card_move", "pipeline_action_status"] {
            assert!(handles(kind));
        }
        assert!(!handles("attach"));
    }

    #[test]
    fn a_card_decision_names_the_card_it_was_made_on() {
        assert_eq!(seen_card(&json!({ "id": "ISS-001", "expected_updated": 7 })), Some(("ISS-001".into(), 7)));
        assert_eq!(seen_card(&json!({ "id": "ISS-001" })), None);
        assert!(handles("pipeline_card_revise"));
    }

    #[test]
    fn a_receiver_is_a_session_or_an_agent() {
        assert!(matches!(receiver(&json!({ "session": "t1" })), Ok(Receiver::Session("t1"))));
        assert!(matches!(receiver(&json!({ "agent": "claude" })), Ok(Receiver::Agent("claude"))));
        assert!(receiver(&json!({})).is_err());
    }
}
