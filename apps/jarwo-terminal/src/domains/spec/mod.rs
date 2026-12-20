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

use super::design::tool as design_tool;
use super::settings::design_styles;
use super::session::sessions;
use super::workspace::docs as project_docs;

pub mod preview;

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

/// One step of a blueprint, for the Spec view's activity list: what the
/// writer agent did (`start`, `plan`, `ask`, `timeout`) or the owner (`answer`).
/// `data` holds the step's own facts; the view words them.
#[derive(Serialize, Deserialize, Clone)]
pub struct Event {
    pub kind: String,
    pub at: u64,
    #[serde(default)]
    pub data: Value,
}

/// The newest steps a blueprint keeps.
const MAX_EVENTS: usize = 200;

#[derive(Serialize, Deserialize, Default, Clone)]
pub struct State {
    pub name: String,
    #[serde(default)]
    pub platform: String,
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
    /// The design looks decided in the interview (Setelan › Gaya desain), the main one first.
    #[serde(default)]
    pub style: Vec<String>,
    /// The Jarwo Terminal session writing it.
    #[serde(default)]
    pub session: String,
    /// Its steps so far, oldest first.
    #[serde(default)]
    pub events: Vec<Event>,
    /// A project that already exists: no interview, the agent reads the repo
    /// and writes PROJECT.md (the Pipeline skips the PRD review for it).
    #[serde(default)]
    pub existing: bool,
}

impl State {
    fn log(&mut self, kind: &str, data: Value) {
        self.events.push(Event { kind: kind.into(), at: crate::helpers::time::now_ms(), data });
        let over = self.events.len().saturating_sub(MAX_EVENTS);
        self.events.drain(..over);
    }
}

struct Pending {
    question: Value,
    reply: tokio::sync::oneshot::Sender<String>,
}

static PENDING: Mutex<Option<HashMap<u64, Pending>>> = Mutex::new(None);
static NEXT: Mutex<u64> = Mutex::new(1);
static STATE_LOCK: Mutex<()> = Mutex::new(());

fn removal_marker(root: &Path, name: &str) -> PathBuf {
    root.join(DIR).join(".removed").join(slug(name))
}

/// "Rustman API" → "rustman-api": the folder under docs/spec.
pub fn slug(name: &str) -> String {
    name.trim().to_lowercase().split_whitespace().collect::<Vec<_>>().join("-")
}

pub(crate) fn folder(root: &Path, name: &str) -> Result<PathBuf, String> {
    if !project_docs::valid_name(name) {
        return Err("nama blueprint hanya huruf, angka, spasi, - dan _".into());
    }
    Ok(root.join(DIR).join(slug(name)))
}

pub(crate) fn load_state(root: &Path, name: &str) -> Result<State, String> {
    let text = std::fs::read_to_string(folder(root, name)?.join(STATE)).map_err(|_| format!("blueprint \"{name}\" belum ada"))?;
    serde_json::from_str(&text).map_err(|e| format!("spec.json rusak: {e}"))
}

fn save_state(root: &Path, s: &State) -> Result<(), String> {
    let _guard = STATE_LOCK.lock().unwrap();
    if removal_marker(root, &s.name).exists() { return Err("Blueprint sudah dihapus oleh pemilik. Hentikan pekerjaan blueprint ini.".into()); }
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
            Some(json!({ "name": s.name, "stage": s.stage, "platform": s.platform, "docs": written(&e.path()).len(), "updated_ms": updated_ms(&e.path()) }))
        })
        .collect();
    out.sort_by(|a, b| a["name"].as_str().cmp(&b["name"].as_str()));
    out
}

/// When anything in a blueprint's folder last changed (documents, spec.json, pipeline.json).
fn updated_ms(dir: &Path) -> u64 {
    std::fs::read_dir(dir)
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|e| e.metadata().ok()?.modified().ok()?.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as u64)
        .max()
        .unwrap_or(0)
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

/// The owner's words for a target platform (domains/spec/components/spec-page/parts/platform-picker.ts).
pub fn platform_label(platform: &str) -> &'static str {
    match platform {
        "web-responsive" => "Web responsif (desktop + HP)",
        "web-desktop" => "Web desktop",
        "desktop" => "Aplikasi desktop",
        "mobile" => "Mobile / HP",
        _ => "Belum dipilih",
    }
}

/// The task a new blueprint's writer gets, on one line (a line break would
/// be Enter in its CLI). The same text from the desktop and the phone.
pub fn kickoff(name: &str, description: &str, dir: &str, platform: &str) -> String {
    // As the desktop did it: line breaks (and the spaces around them) become one space.
    let description = description.trim().split('\n').map(str::trim).filter(|l| !l.is_empty()).collect::<Vec<_>>().join(" ");
    [
        format!("Buat blueprint proyek \"{name}\" dengan alat jarwo-terminal rencana_spec dan tanya_pengguna (blueprint \"{name}\")."),
        format!("Deskripsi dari pemilik: {description}."),
        format!("Target platform yang dipilih pemilik: {}. Cantumkan target ini di PRD.md dan USER_FLOW.md, sesuaikan navigasi dan kebutuhan layar. Tanyakan sistem operasi atau browser bila belum jelas.", platform_label(platform)),
        "1) Analisis peran, fitur, dan kerumitan, lalu panggil rencana_spec (tahap analisis) dengan peran, fitur, kerumitan, dan daftar dokumen yang akan ditulis — jumlahnya mengikuti kerumitan, selalu termasuk PRD.md, USER_FLOW.md, dan DECISIONS.md.".into(),
        "2) Interview: tanya pemilik satu per satu lewat tanya_pengguna (2-4 pilihan, satu disarankan, isi nomor dan total, paling banyak 9 pertanyaan); jangan bertanya di chat. Panggil rencana_spec lagi bila jawaban menambah dokumen. Setelah pengguna dan datanya jelas, putuskan gaya desain: panggil gaya_desain, lalu tanya_pengguna dengan gaya dan alasan (tanpa pilihan).".into(),
        "3) Sarankan stack lewat tanya_pengguna, lalu rencana_spec (tahap stack, isi stack).".into(),
        format!("4) rencana_spec tahap menulis, lalu tulis tiap dokumen Markdown ke {dir}/. Di USER_FLOW.md tiap alur di bawah judul \"## Alur n · Nama\" berisi tabel langkah dan satu blok mermaid flowchart TD. Di DECISIONS.md tiap jawaban menjadi DEC-nnn."),
        "5) rencana_spec tahap selesai.".into(),
    ]
    .join(" ")
}

/// A blueprint's name: letters, digits, spaces, - and _.
fn check_name(name: &str) -> Result<(), String> {
    let n = name.trim();
    if n.is_empty() || n.chars().count() > 80 || !n.chars().all(|c| c.is_alphanumeric() || matches!(c, ' ' | '_' | '-')) {
        return Err("Nama hanya huruf, angka, spasi, - dan _ (1–80 karakter).".into());
    }
    Ok(())
}

/// The checks the desktop's form makes before a blueprint is created.
pub fn check_new(name: &str, description: &str, platform: &str) -> Result<(), String> {
    check_name(name)?;
    if description.trim().chars().count() < 20 {
        return Err("Deskripsinya terlalu pendek untuk dianalisis.".into());
    }
    platform_brief(platform).map(|_| ())
}

#[cfg(test)]
pub fn create(root: &Path, name: &str, description: &str, session: &str) -> Result<Value, String> {
    create_for_platform(root, name, description, session, "")
}

pub fn platform_brief(platform: &str) -> Result<&'static str, String> {
    match platform {
        "web-responsive" => Ok("Web responsif untuk desktop dan HP; rancang layar desktop 1440x900 dan mobile 390x844 serta perilaku responsifnya"),
        "web-desktop" => Ok("Web desktop; rancang layar utama 1440x900"),
        "desktop" => Ok("Aplikasi desktop; rancang jendela utama 1440x900 untuk sistem operasi dan framework yang tercatat di PRD.md/DECISIONS.md"),
        "mobile" => Ok("Aplikasi mobile/HP; rancang layar utama 390x844 untuk Android, iOS atau web mobile sesuai PRD.md/DECISIONS.md"),
        _ => Err("Pilih target platform blueprint terlebih dahulu.".into()),
    }
}

pub fn create_for_platform(root: &Path, name: &str, description: &str, session: &str, platform: &str) -> Result<Value, String> {
    if !platform.is_empty() { platform_brief(platform)?; }
    if folder(root, name)?.join(STATE).exists() {
        return Err(format!("blueprint \"{}\" sudah ada", name.trim()));
    }
    let marker = removal_marker(root, name);
    if marker.exists() { std::fs::remove_file(marker).map_err(|e| e.to_string())?; }
    let mut state = State { name: name.trim().to_string(), platform: platform.into(), description: description.trim().to_string(), stage: "analisis".into(), session: session.into(), ..Default::default() };
    state.log("start", Value::Null);
    save_state(root, &state)?;
    open(root, name)
}

/// A blueprint for a project that already exists: no interview; its agent
/// reads the repo and writes PROJECT.md (kickoff_existing).
pub fn create_existing(root: &Path, name: &str, session: &str) -> Result<Value, String> {
    check_name(name)?;
    if folder(root, name)?.join(STATE).exists() {
        return Err(format!("blueprint \"{}\" sudah ada", name.trim()));
    }
    let marker = removal_marker(root, name);
    if marker.exists() { std::fs::remove_file(marker).map_err(|e| e.to_string())?; }
    let mut state = State { name: name.trim().to_string(), description: "Proyek yang sudah ada.".into(), stage: "analisis".into(), session: session.into(), existing: true, ..Default::default() };
    state.log("start", Value::Null);
    save_state(root, &state)?;
    open(root, name)
}

/// The task of an existing project's agent, on one line: read the code,
/// write PROJECT.md (and USER_FLOW.md when the flow stage runs), change nothing.
pub fn kickoff_existing(name: &str, dir: &str, flows: bool) -> String {
    let docs = if flows { "PROJECT.md dan USER_FLOW.md" } else { "PROJECT.md" };
    let flow = if flows {
        format!(" Tulis juga {dir}/USER_FLOW.md: alur utama yang sudah ada di aplikasi, tiap alur di bawah judul \"## Alur n · Nama\" berisi tabel langkah dan satu blok mermaid flowchart TD.")
    } else { String::new() };
    [
        format!("Blueprint \"{name}\" untuk proyek yang sudah ada, dengan alat jarwo-terminal rencana_spec (blueprint \"{name}\"). Jangan interview pemilik dan jangan mengubah kode."),
        format!("1) Baca repo ini (README, manifest paket, struktur folder, skrip build dan tes), lalu panggil rencana_spec tahap analisis dengan fitur utama dan dokumen {docs}."),
        format!("2) rencana_spec tahap menulis, lalu tulis {dir}/PROJECT.md: ringkasan aplikasi, stack, struktur folder dan modul penting, cara menjalankan, build dan tes, serta konvensi kode yang harus diikuti.{flow}"),
        "3) rencana_spec tahap selesai, lalu berhenti.".into(),
    ].join(" ")
}

/// Remove from the active list, keeping all documents in a workspace archive.
pub fn archive(root: &Path, name: &str) -> Result<Value, String> {
    let _guard = STATE_LOCK.lock().unwrap();
    let source = folder(root, name)?;
    load_state(root, name)?;
    let base = root.canonicalize().map_err(|e| e.to_string())?;
    let source = source.canonicalize().map_err(|e| e.to_string())?;
    if !source.starts_with(&base) { return Err("Folder blueprint harus berada di workspace.".into()); }
    let pipeline = source.join("pipeline.json");
    if pipeline.exists() {
        let p: Value = serde_json::from_str(&std::fs::read_to_string(pipeline).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
        let active = p["orch"]["running"] == true
            || ["prd", "alur", "ui"].iter().any(|stage| p[*stage]["status"] == "berjalan")
            || p["cards"].as_array().is_some_and(|cards| cards.iter().any(|c| c["status"] == "dikerjakan"))
            || p["issue_session"].as_str().is_some_and(|id| !id.is_empty() && sessions::live(id).is_some() && p["cards"].as_array().is_none_or(|cards| cards.is_empty()));
        if active { return Err("Selesaikan review dan tugas Pipeline yang masih berjalan sebelum menghapus blueprint.".into()); }
    }
    let archive_dir = root.join(DIR).join(".archive");
    let marker_dir = root.join(DIR).join(".removed");
    for dir in [&archive_dir, &marker_dir] {
        std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
        if !dir.canonicalize().map_err(|e| e.to_string())?.starts_with(&base) { return Err("Arsip harus berada di workspace.".into()); }
    }
    let archive_name = format!("{}-{}", slug(name), crate::helpers::time::now_ms());
    let destination = archive_dir.join(&archive_name);
    let marker = removal_marker(root, name);
    std::fs::write(&marker, &archive_name).map_err(|e| e.to_string())?;
    if let Err(error) = std::fs::rename(&source, &destination) {
        let _ = std::fs::remove_file(&marker);
        return Err(format!("Blueprint belum dihapus: {error}"));
    }
    let root_text = root.display().to_string();
    if let Some(pending) = PENDING.lock().unwrap().as_mut() {
        pending.retain(|_, p| !(p.question["root"] == root_text && p.question["blueprint"] == slug(name)));
    }
    Ok(json!({"archive": format!("{DIR}/.archive/{archive_name}")}))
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

/// The questions agents wait on in this workspace, as the window got them.
pub fn pending_in(root: &Path) -> Vec<Value> {
    let root = root.display().to_string();
    let mut out: Vec<Value> = PENDING.lock().unwrap().as_ref().map(|m| m.values().filter(|p| p.question["root"] == root.as_str()).map(|p| p.question.clone()).collect()).unwrap_or_default();
    out.sort_by_key(|q| q["id"].as_u64());
    out
}

/// Whether question `id` waits for blueprint `name` of this workspace.
pub fn waits_for(id: u64, root: &Path, name: &str) -> bool {
    PENDING.lock().unwrap().as_ref().and_then(|m| m.get(&id)).is_some_and(|p| p.question["root"] == root.display().to_string().as_str() && p.question["blueprint"] == slug(name).as_str())
}

/// The owner's answer from the Spec view.
pub fn answer(id: u64, text: &str) -> Result<(), String> {
    let pending = PENDING.lock().unwrap().as_mut().and_then(|m| m.remove(&id)).ok_or("pertanyaan ini sudah tidak menunggu")?;
    pending.reply.send(text.trim().to_string()).map_err(|_| "agen sudah berhenti menunggu".to_string())
}

/// The question waiting for the owner in this blueprint, or null.
pub(crate) fn pending_for(root: &Path, name: &str) -> Value {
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
    if removal_marker(&root, &name).exists() { return Err("Blueprint sudah dihapus oleh pemilik. Hentikan pekerjaan blueprint ini.".into()); }
    let mut state = match load_state(&root, &name) {
        Ok(s) => s,
        // An agent started on its own: the blueprint begins here.
        Err(_) if project_docs::valid_name(&name) => {
            let mut fresh = State { name: name.clone(), stage: "analisis".into(), session: session.clone(), ..Default::default() };
            fresh.log("start", Value::Null);
            fresh
        }
        Err(e) => return Err(e),
    };
    let root_text = root.display().to_string();
    let changed = |state: &State| {
        let _ = app.emit_to(crate::infra::events::WINDOW, "spec-changed", json!({ "root": root_text, "name": state.name }));
        // Pipeline shows a waiting question too: it reads the blueprint again.
        let _ = app.emit_to(crate::infra::events::WINDOW, "flow-changed", json!({ "root": root_text, "name": state.name }));
        crate::infra::events::emit(json!({ "type": "pipeline_changed", "root": root_text, "name": state.name }));
    };
    match p["tool"].as_str().unwrap_or_default() {
        "rencana_spec" => {
            let before = state.stage.clone();
            plan(&mut state, args);
            let summary = plan_summary(&before, &state, args);
            if summary.as_object().is_some_and(|m| !m.is_empty()) {
                state.log("plan", summary);
            }
            save_state(&root, &state)?;
            changed(&state);
            Ok(format!("Tersimpan. Tulis dokumen ke {DIR}/{}/ (Markdown).", slug(&state.name)))
        }
        "gaya_desain" => {
            let catalog = design_styles::load();
            if !catalog.decide {
                return Ok("The owner turned off deciding the design look in Spec (Setelan › Gaya desain). Do not ask about it; the look is chosen when the UI is designed.".into());
            }
            Ok(design_styles::agent_text(&catalog))
        }
        "tanya_pengguna" => {
            let question = args["pertanyaan"].as_str().unwrap_or_default().trim().to_string();
            if question.is_empty() {
                return Err("pertanyaan kosong".into());
            }
            // A design look to confirm: the names as the owner's list has them.
            let strings = |v: &Value| v.as_array().map(|a| a.iter().filter_map(|x| x.as_str().map(|t| t.trim().to_string())).filter(|t| !t.is_empty()).collect::<Vec<_>>()).unwrap_or_default();
            let asked_styles = strings(&args["gaya"]);
            let catalog = design_styles::load();
            let styles = if asked_styles.is_empty() { Vec::new() } else { design_styles::resolve(&catalog, &asked_styles)? };
            let reasons: Vec<String> = strings(&args["alasan"]).into_iter().take(4).collect();
            let options = if !styles.is_empty() && !args["pilihan"].is_array() {
                // For a client that shows only options (the phone): agree, or ask for others.
                json!([{ "teks": format!("Pakai {}", styles.join(" + ")), "disarankan": true }, { "teks": "Pilih gaya lain" }])
            } else {
                args["pilihan"].clone()
            };
            if options.as_array().map_or(0, Vec::len) < 2 {
                return Err("pilihan kurang dari 2 (atau beri gaya untuk pertanyaan gaya desain)".into());
            }
            if state.stage.is_empty() || state.stage == "analisis" {
                state.stage = "interview".into();
            }
            state.log("ask", json!({ "question": question, "number": args["nomor"], "total": args["total"], "topic": args["topik"] }));
            save_state(&root, &state)?;
            let id = {
                let mut n = NEXT.lock().unwrap();
                *n += 1;
                *n
            };
            let event = json!({
                "id": id, "root": root.display().to_string(), "blueprint": slug(&state.name), "name": state.name, "session": session,
                "question": question, "topic": args["topik"], "options": options, "number": args["nomor"], "total": args["total"],
                "styles": styles, "reasons": reasons,
                "at": crate::helpers::time::now_ms(),
            });
            let (tx, rx) = tokio::sync::oneshot::channel();
            PENDING.lock().unwrap().get_or_insert_with(HashMap::new).insert(id, Pending { question: event.clone(), reply: tx });
            // After the question waits, so what reads the blueprint now sees it.
            changed(&state);
            let _ = app.emit_to(crate::infra::events::WINDOW, "spec-question", event);
            crate::infra::events::emit(json!({ "type": "spec_question", "root": root_text, "name": state.name, "id": id }));
            let got = tokio::time::timeout(ASK_BUDGET, rx).await;
            PENDING.lock().unwrap().as_mut().map(|m| m.remove(&id));
            // Answered on the desktop or a phone, timed out, or the blueprint removed.
            let _ = app.emit_to(crate::infra::events::WINDOW, "spec-question-done", json!({ "id": id }));
            crate::infra::events::emit(json!({ "type": "spec_question_done", "root": root_text, "name": state.name, "id": id }));
            let text = match got {
                Ok(Ok(text)) => text,
                _ if removal_marker(&root, &state.name).exists() => return Err("Blueprint sudah dihapus oleh pemilik. Hentikan interview ini.".into()),
                _ => {
                    let mut state = load_state(&root, &state.name).unwrap_or(state);
                    state.log("timeout", json!({ "number": args["nomor"] }));
                    if save_state(&root, &state).is_ok() {
                        changed(&state);
                    }
                    return Err("Pemilik belum menjawab dalam 30 menit. Tanyakan lagi nanti, atau lanjut dengan pilihan yang disarankan dan catat sebagai asumsi.".into());
                }
            };
            let mut state = load_state(&root, &state.name).unwrap_or(state);
            state.log("answer", json!({ "answer": text, "number": args["nomor"] }));
            state.answers.push(Answer { question, answer: text.clone(), at: crate::helpers::time::now_ms() });
            if !styles.is_empty() {
                let chosen = design_styles::answered(&catalog, &text, &styles);
                if !chosen.is_empty() {
                    state.style = chosen;
                }
            }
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

/// What a rencana_spec call changed, for the activity list: the new stage,
/// and the counts it gave (documents, roles, features) or the stack.
fn plan_summary(before: &str, after: &State, args: &Value) -> Value {
    let mut out = serde_json::Map::new();
    if after.stage != before {
        out.insert("stage".into(), json!(after.stage));
    }
    if args["dokumen"].is_array() {
        out.insert("docs".into(), json!(after.docs.len()));
    }
    if args["peran"].is_array() {
        out.insert("roles".into(), json!(after.roles.len()));
    }
    if args["fitur"].is_array() {
        out.insert("features".into(), json!(after.features.len()));
    }
    if args["stack"].is_array() && !after.stack.is_empty() {
        out.insert("stack".into(), json!(after.stack));
    }
    Value::Object(out)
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
    fn deleting_a_blueprint_archives_documents_and_prevents_late_updates() {
        let root = std::env::temp_dir().join(format!("jt-spec-delete-{}-{}", std::process::id(), crate::helpers::time::now_ms()));
        create(&root, "My Task", "Todo app", "author").unwrap();
        create(&root, "Keep", "Keep this", "").unwrap();
        let state = load_state(&root, "My Task").unwrap();
        std::fs::write(folder(&root, "My Task").unwrap().join("PRD.md"), "# Preserve me").unwrap();
        let result = archive(&root, "My Task").unwrap();
        assert_eq!(list(&root).len(), 1);
        assert_eq!(list(&root)[0]["name"], "Keep");
        assert_eq!(std::fs::read_to_string(root.join(result["archive"].as_str().unwrap()).join("PRD.md")).unwrap(), "# Preserve me");
        assert!(save_state(&root, &state).is_err());
        assert!(archive(&root, "../escape").is_err());
        create(&root, "My Task", "New attempt", "new-author").unwrap();
        assert_eq!(load_state(&root, "My Task").unwrap().session, "new-author");
        assert!(root.starts_with(std::env::temp_dir()));
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn chosen_platform_is_saved_and_invalid_platform_does_not_create_a_blueprint() {
        let root = std::env::temp_dir().join(format!("jt-spec-platform-{}-{}", std::process::id(), crate::helpers::time::now_ms()));
        assert!(create_for_platform(&root, "Invalid", "Test", "author", "unknown").is_err());
        assert!(list(&root).is_empty());
        for platform in ["web-responsive", "web-desktop", "desktop", "mobile"] {
            create_for_platform(&root, platform, "Platform test", "author", platform).unwrap();
            assert_eq!(load_state(&root, platform).unwrap().platform, platform);
            let brief = platform_brief(platform).unwrap();
            // The design agent works from the interview's decisions; it does not ask again.
            assert!(!brief.is_empty() && !brief.to_lowercase().contains("tanya"));
        }
        assert!(platform_brief("").is_err());
        assert!(root.starts_with(std::env::temp_dir()));
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn active_pipeline_work_cannot_be_archived() {
        let root = std::env::temp_dir().join(format!("jt-spec-active-{}-{}", std::process::id(), crate::helpers::time::now_ms()));
        create(&root, "Active", "Test", "author").unwrap();
        std::fs::write(folder(&root, "Active").unwrap().join("pipeline.json"), r#"{"cards":[{"status":"dikerjakan"}]}"#).unwrap();
        assert!(archive(&root, "Active").unwrap_err().contains("Pipeline"));
        assert!(load_state(&root, "Active").is_ok());
        assert!(!removal_marker(&root, "Active").exists());
        assert!(root.starts_with(std::env::temp_dir()));
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn a_plan_call_is_summed_up_for_the_activity_list() {
        let mut s = State { name: "OfficeHub".into(), stage: "analisis".into(), ..Default::default() };
        let args = json!({ "tahap": "interview", "peran": ["HR", "Staf"], "dokumen": [{ "file": "PRD.md" }] });
        plan(&mut s, &args);
        assert_eq!(plan_summary("analisis", &s, &args), json!({ "stage": "interview", "roles": 2, "docs": 1 }));
        // Nothing new: nothing to show.
        assert_eq!(plan_summary("interview", &s, &json!({ "tahap": "interview" })), json!({}));
    }

    #[test]
    fn a_blueprint_keeps_its_newest_steps() {
        let mut s = State::default();
        for i in 0..MAX_EVENTS + 5 {
            s.log("plan", json!({ "docs": i }));
        }
        assert_eq!(s.events.len(), MAX_EVENTS);
        assert_eq!(s.events[0].data["docs"], 5);
        assert_eq!(s.events.last().unwrap().data["docs"], MAX_EVENTS + 4);
    }

    #[test]
    fn a_new_blueprint_starts_its_activity() {
        let root = std::env::temp_dir().join(format!("jt-spec-events-{}-{}", std::process::id(), crate::helpers::time::now_ms()));
        create(&root, "Steps", "Test", "author").unwrap();
        let state = load_state(&root, "Steps").unwrap();
        assert_eq!(state.events.len(), 1);
        assert_eq!(state.events[0].kind, "start");
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn folder_names() {
        assert_eq!(slug("  Rustman  API "), "rustman-api");
    }

    #[test]
    fn a_question_belongs_to_its_workspace_and_blueprint() {
        let (a, b) = (std::env::temp_dir().join("jt-owner-a"), std::env::temp_dir().join("jt-owner-b"));
        let id = 900_000 + u64::from(std::process::id() % 1000);
        let (tx, _rx) = tokio::sync::oneshot::channel();
        let question = json!({ "id": id, "root": a.display().to_string(), "blueprint": "my-task", "name": "My Task", "options": [] });
        PENDING.lock().unwrap().get_or_insert_with(HashMap::new).insert(id, Pending { question, reply: tx });
        assert!(waits_for(id, &a, "My Task"));
        assert!(!waits_for(id, &b, "My Task"), "another workspace's question");
        assert!(!waits_for(id, &a, "Other"), "another blueprint's question");
        assert_eq!(pending_in(&a).len(), 1);
        assert!(pending_in(&b).is_empty());
        PENDING.lock().unwrap().as_mut().unwrap().remove(&id);
        assert!(!waits_for(id, &a, "My Task"));
    }

    #[test]
    fn kickoff_is_one_line_with_what_the_writer_needs() {
        let k = kickoff("OfficeHub", "Kantor kecil.\n\n  Cuti dan absen.", "docs/spec/officehub", "mobile");
        assert!(!k.contains('\n'));
        assert!(k.contains("Deskripsi dari pemilik: Kantor kecil. Cuti dan absen."));
        assert!(k.contains("Mobile / HP") && k.contains("docs/spec/officehub/") && k.contains("blueprint \"OfficeHub\""));
        assert!(k.contains("gaya_desain"));
    }

    #[test]
    fn a_new_blueprint_is_checked_like_the_desktop_form() {
        assert!(check_new("Billing v2", "Tagihan bulanan untuk pelanggan kecil", "web-desktop").is_ok());
        assert!(check_new("", "Tagihan bulanan untuk pelanggan kecil", "web-desktop").is_err());
        assert!(check_new("../x", "Tagihan bulanan untuk pelanggan kecil", "web-desktop").is_err());
        assert!(check_new(&"a".repeat(81), "Tagihan bulanan untuk pelanggan kecil", "web-desktop").is_err());
        assert!(check_new("Billing", "pendek", "web-desktop").is_err());
        assert!(check_new("Billing", "Tagihan bulanan untuk pelanggan kecil", "").is_err());
    }

    #[test]
    fn documents_stay_in_the_blueprint_folder() {
        let root = std::env::temp_dir().join(format!("jt-spec-doc-{}-{}", std::process::id(), crate::helpers::time::now_ms()));
        create(&root, "Docs", "Test", "").unwrap();
        std::fs::write(folder(&root, "Docs").unwrap().join("PRD.md"), "# PRD").unwrap();
        assert_eq!(doc(&root, "Docs", "PRD.md").unwrap(), "# PRD");
        for outside in ["../../secret.md", r"..\spec.md", "/etc/passwd.md", r"C:\x.md", "spec.json", "a/PRD.md"] {
            assert!(doc(&root, "Docs", outside).is_err(), "{outside}");
        }
        let row = &list(&root)[0];
        assert!(row["updated_ms"].as_u64().unwrap() > 0);
        assert_eq!(row["platform"], "");
        std::fs::remove_dir_all(root).unwrap();
    }
}
