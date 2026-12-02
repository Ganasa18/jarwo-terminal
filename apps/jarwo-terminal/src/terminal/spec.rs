//! Spec: a project's blueprint (PRD, requirements, user flows, …) written by
//! a coding agent from an interview with the owner. The agent drives it with
//! two tools (jarwo-terminal-hook mcp-design, arriving on the hook pipe as
//! `JarwoSpec`): `rencana_spec` reports what it found and which documents it
//! will write, `tanya_pengguna` asks the owner one multiple-choice question
//! and waits for the answer given in Jarwo Terminal's Spec view. All of it
//! lives in the project: `docs/spec/<blueprint>/` — the agent's Markdown
//! documents, and spec.json (the description, the plan, the answers).

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tauri::{AppHandle, Emitter};

use super::{design_tool, project_docs, sessions};

const DIR: &str = "docs/spec";
const STATE: &str = "spec.json";
/// The owner may take a while to read a question; the agent waits this long.
const ASK_BUDGET: Duration = Duration::from_secs(30 * 60);
const MAX_DOC: u64 = 2 * 1024 * 1024;

#[derive(Serialize, Deserialize, Default, Clone)]
pub struct Planned {
    pub file: String,
    #[serde(default)]
    pub note: String,
}

#[derive(Serialize, Deserialize, Clone)]
pub struct Answer {
    pub question: String,
    pub answer: String,
    pub at: u64,
}

#[derive(Serialize, Deserialize, Default, Clone)]
pub struct State {
    pub name: String,
    #[serde(default)]
    pub description: String,
    /// analisis · interview · stack · menulis · selesai
    #[serde(default)]
    pub stage: String,
    #[serde(default)]
    pub roles: Vec<String>,
    #[serde(default)]
    pub features: Vec<String>,
    #[serde(default)]
    pub complexity: String,
    #[serde(default)]
    pub stack: Vec<String>,
    #[serde(default)]
    pub docs: Vec<Planned>,
    #[serde(default)]
    pub answers: Vec<Answer>,
    /// The Jarwo Terminal session writing it.
    #[serde(default)]
    pub session: String,
}

struct Pending {
    question: Value,
    reply: tokio::sync::oneshot::Sender<String>,
}

static PENDING: Mutex<Option<HashMap<u64, Pending>>> = Mutex::new(None);
static NEXT: Mutex<u64> = Mutex::new(1);

/// "Rustman API" → "rustman-api": the folder under docs/spec.
pub fn slug(name: &str) -> String {
    name.trim().to_lowercase().split_whitespace().collect::<Vec<_>>().join("-")
}

fn folder(root: &Path, name: &str) -> Result<PathBuf, String> {
    if !project_docs::valid_name(name) {
        return Err("nama blueprint hanya huruf, angka, spasi, - dan _".into());
    }
    Ok(root.join(DIR).join(slug(name)))
}

fn load_state(root: &Path, name: &str) -> Result<State, String> {
    let text = std::fs::read_to_string(folder(root, name)?.join(STATE)).map_err(|_| format!("blueprint \"{name}\" belum ada"))?;
    serde_json::from_str(&text).map_err(|e| format!("spec.json rusak: {e}"))
}

fn save_state(root: &Path, s: &State) -> Result<(), String> {
    let dir = folder(root, &s.name)?;
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let text = serde_json::to_string_pretty(s).map_err(|e| e.to_string())?;
    std::fs::write(dir.join(STATE), text).map_err(|e| e.to_string())
}

/// The blueprints of a workspace: name, stage, documents written.
pub fn list(root: &Path) -> Vec<Value> {
    let Ok(entries) = std::fs::read_dir(root.join(DIR)) else { return Vec::new() };
    let mut out: Vec<Value> = entries
        .flatten()
        .filter_map(|e| {
            let s: State = serde_json::from_str(&std::fs::read_to_string(e.path().join(STATE)).ok()?).ok()?;
            Some(json!({ "name": s.name, "stage": s.stage, "docs": written(&e.path()).len() }))
        })
        .collect();
    out.sort_by(|a, b| a["name"].as_str().cmp(&b["name"].as_str()));
    out
}

/// The Markdown files in a blueprint's folder, with size and time.
fn written(dir: &Path) -> Vec<Value> {
    let Ok(entries) = std::fs::read_dir(dir) else { return Vec::new() };
    let mut out: Vec<Value> = entries
        .flatten()
        .filter(|e| e.path().extension().is_some_and(|x| x.eq_ignore_ascii_case("md")))
        .filter_map(|e| {
            let meta = e.metadata().ok()?;
            let ms = meta.modified().ok()?.duration_since(std::time::UNIX_EPOCH).ok()?.as_millis() as u64;
            Some(json!({ "file": e.file_name().to_string_lossy(), "bytes": meta.len(), "modified_ms": ms }))
        })
        .collect();
    out.sort_by(|a, b| a["file"].as_str().cmp(&b["file"].as_str()));
    out
}

/// A blueprint: its state, the documents written so far, a question waiting.
pub fn open(root: &Path, name: &str) -> Result<Value, String> {
    let state = load_state(root, name)?;
    let dir = folder(root, name)?;
    let waiting = pending_for(root, name);
    Ok(json!({ "state": state, "files": written(&dir), "dir": format!("{DIR}/{}", slug(name)), "question": waiting }))
}

pub fn create(root: &Path, name: &str, description: &str, session: &str) -> Result<Value, String> {
    if folder(root, name)?.join(STATE).exists() {
        return Err(format!("blueprint \"{}\" sudah ada", name.trim()));
    }
    let state = State { name: name.trim().to_string(), description: description.trim().to_string(), stage: "analisis".into(), session: session.into(), ..Default::default() };
    save_state(root, &state)?;
    open(root, name)
}

/// One document of a blueprint, as text.
pub fn doc(root: &Path, name: &str, file: &str) -> Result<String, String> {
    if file.contains(['/', '\\']) || file.contains("..") || !file.to_lowercase().ends_with(".md") {
        return Err("dokumen harus file .md di folder blueprint".into());
    }
    let path = folder(root, name)?.join(file);
    if path.metadata().map(|m| m.len()).unwrap_or(0) > MAX_DOC {
        return Err("dokumen terlalu besar".into());
    }
    std::fs::read_to_string(path).map_err(|_| format!("{file} belum ditulis"))
}

/// The owner's answer from the Spec view.
pub fn answer(id: u64, text: &str) -> Result<(), String> {
    let pending = PENDING.lock().unwrap().as_mut().and_then(|m| m.remove(&id)).ok_or("pertanyaan ini sudah tidak menunggu")?;
    pending.reply.send(text.trim().to_string()).map_err(|_| "agen sudah berhenti menunggu".to_string())
}

fn pending_for(root: &Path, name: &str) -> Value {
    let root = root.display().to_string();
    PENDING
        .lock()
        .unwrap()
        .as_ref()
        .and_then(|m| m.values().find(|p| p.question["root"] == root.as_str() && p.question["blueprint"] == slug(name).as_str()).map(|p| p.question.clone()))
        .unwrap_or(Value::Null)
}

/// One request from the relay → one reply line (JSON, no newline).
pub async fn handle(app: &AppHandle, payload: &Value) -> String {
    let reply = match run(app, payload).await {
        Ok(text) => json!({ "ok": true, "text": text }),
        Err(error) => json!({ "ok": false, "error": error }),
    };
    reply.to_string()
}

async fn run(app: &AppHandle, p: &Value) -> Result<String, String> {
    let (session, root) = design_tool::session_root(p)?;
    let args = &p["arguments"];
    let name = args["blueprint"].as_str().unwrap_or_default().trim().to_string();
    let mut state = match load_state(&root, &name) {
        Ok(s) => s,
        // An agent started on its own: the blueprint begins here.
        Err(_) if project_docs::valid_name(&name) => State { name: name.clone(), stage: "analisis".into(), session: session.clone(), ..Default::default() },
        Err(e) => return Err(e),
    };
    let changed = |state: &State| {
        let _ = app.emit_to(super::LABEL, "spec-changed", json!({ "root": root.display().to_string(), "name": state.name }));
    };
    match p["tool"].as_str().unwrap_or_default() {
        "rencana_spec" => {
            plan(&mut state, args);
            save_state(&root, &state)?;
            changed(&state);
            Ok(format!("Tersimpan. Tulis dokumen ke {DIR}/{}/ (Markdown).", slug(&state.name)))
        }
        "tanya_pengguna" => {
            let question = args["pertanyaan"].as_str().unwrap_or_default().trim().to_string();
            if question.is_empty() {
                return Err("pertanyaan kosong".into());
            }
            if state.stage.is_empty() || state.stage == "analisis" {
                state.stage = "interview".into();
                save_state(&root, &state)?;
            }
            let id = {
                let mut n = NEXT.lock().unwrap();
                *n += 1;
                *n
            };
            let event = json!({
                "id": id, "root": root.display().to_string(), "blueprint": slug(&state.name), "name": state.name, "session": session,
                "question": question, "topic": args["topik"], "options": args["pilihan"], "number": args["nomor"], "total": args["total"],
                "at": sessions::now_ms(),
            });
            let (tx, rx) = tokio::sync::oneshot::channel();
            PENDING.lock().unwrap().get_or_insert_with(HashMap::new).insert(id, Pending { question: event.clone(), reply: tx });
            let _ = app.emit_to(super::LABEL, "spec-question", event);
            let got = tokio::time::timeout(ASK_BUDGET, rx).await;
            PENDING.lock().unwrap().as_mut().map(|m| m.remove(&id));
            let _ = app.emit_to(super::LABEL, "spec-question-done", json!({ "id": id }));
            let text = match got {
                Ok(Ok(text)) => text,
                _ => return Err("Pemilik belum menjawab dalam 30 menit. Tanyakan lagi nanti, atau lanjut dengan pilihan yang disarankan dan catat sebagai asumsi.".into()),
            };
            let mut state = load_state(&root, &state.name).unwrap_or(state);
            state.answers.push(Answer { question, answer: text.clone(), at: sessions::now_ms() });
            save_state(&root, &state)?;
            changed(&state);
            Ok(format!("Jawaban pemilik: {text}"))
        }
        other => Err(format!("alat tidak dikenal: {other}")),
    }
}

/// rencana_spec's arguments into the state; what is not given stays.
fn plan(s: &mut State, a: &Value) {
    let strings = |v: &Value| v.as_array().map(|x| x.iter().filter_map(|i| i.as_str().map(|t| t.trim().to_string())).filter(|t| !t.is_empty()).collect::<Vec<_>>());
    if let Some(t) = a["tahap"].as_str().filter(|t| ["analisis", "interview", "stack", "menulis", "selesai"].contains(t)) {
        s.stage = t.into();
    }
    if let Some(v) = strings(&a["peran"]) {
        s.roles = v;
    }
    if let Some(v) = strings(&a["fitur"]) {
        s.features = v;
    }
    if let Some(v) = strings(&a["stack"]) {
        s.stack = v;
    }
    if let Some(k) = a["kerumitan"].as_str() {
        s.complexity = k.trim().into();
    }
    if let Some(docs) = a["dokumen"].as_array() {
        s.docs = docs
            .iter()
            .filter_map(|d| {
                let file = d["file"].as_str()?.trim().to_string();
                (!file.is_empty() && !file.contains(['/', '\\'])).then(|| Planned { file, note: d["catatan"].as_str().unwrap_or_default().trim().into() })
            })
            .collect();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_plan_keeps_what_it_does_not_mention() {
        let mut s = State { name: "OfficeHub".into(), roles: vec!["HR".into()], ..Default::default() };
        plan(&mut s, &json!({ "tahap": "interview", "fitur": ["Cuti", " "], "dokumen": [{ "file": "PRD.md", "catatan": "inti" }, { "file": "../x.md" }] }));
        assert_eq!(s.stage, "interview");
        assert_eq!(s.roles, vec!["HR"]);
        assert_eq!(s.features, vec!["Cuti"]);
        assert_eq!(s.docs.len(), 1);
        plan(&mut s, &json!({ "tahap": "entah" }));
        assert_eq!(s.stage, "interview");
    }

    #[test]
    fn folder_names() {
        assert_eq!(slug("  Rustman  API "), "rustman-api");
    }
}
