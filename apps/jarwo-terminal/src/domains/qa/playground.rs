//! The QA playground: one VM per workspace, started on demand, to try things
//! by hand (the live view with control) or by an agent told what to try. The
//! owner records examples there (examples.rs), and an agent explores from
//! them, reporting each try with qa_lapor. It is not a Pipeline queue; its
//! recording is kept when it stops. The agents' sessions and their reports
//! are kept in .jarwo/qa/playground.json, for the QA page's chat column.
//! And the recordings: listed newest first, older than the workspace keeps
//! them removed, opened in the PC's player.

use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use super::examples::{self, Example};
use super::vm::{self, VmSpec};
use crate::domains::session::launch::{self, Start};
use crate::domains::settings::ui_language;

pub const RECORDINGS: &str = ".jarwo/qa/recordings";
const KEEP_SESSIONS: usize = 30;
const KEEP_REPORTS: usize = 500;

/// An agent's session on the playground: told one thing, or exploring from examples.
#[derive(Serialize, Deserialize, Clone, Debug, Default)]
pub struct QaSession {
    pub session: String,
    /// "coba" (one thing) or "jelajah" (from examples).
    pub kind: String,
    /// What it was told, or the examples' names.
    pub label: String,
    #[serde(default)]
    pub examples: Vec<String>,
    /// Tries asked for in all (examples × tries per example).
    #[serde(default)]
    pub tries: u32,
    pub at: u64,
}

/// One try the agent reported with qa_lapor.
#[derive(Serialize, Deserialize, Clone, Debug, Default)]
pub struct Report {
    pub session: String,
    /// The example it came from ("" when told one thing).
    #[serde(default)]
    pub contoh: String,
    pub coba: String,
    /// "sesuai" (as the owner said it should be) or "tidak_sesuai" (a finding).
    pub hasil: String,
    #[serde(default)]
    pub catatan: String,
    pub at: u64,
}

#[derive(Serialize, Deserialize, Default)]
struct Log {
    #[serde(default)]
    sessions: Vec<QaSession>,
    #[serde(default)]
    reports: Vec<Report>,
}

fn log_file(root: &Path) -> PathBuf {
    root.join(".jarwo").join("qa").join("playground.json")
}

fn log(root: &Path) -> Log {
    std::fs::read_to_string(log_file(root)).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default()
}

fn write_log(root: &Path, l: &Log) -> Result<(), String> {
    let path = log_file(root);
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    std::fs::write(path, serde_json::to_string_pretty(l).map_err(|e| e.to_string())?).map_err(|e| e.to_string())
}

fn remember(root: &Path, s: QaSession) {
    let mut l = log(root);
    l.sessions.retain(|x| x.session != s.session);
    l.sessions.push(s);
    let over = l.sessions.len().saturating_sub(KEEP_SESSIONS);
    l.sessions.drain(..over);
    let kept: Vec<String> = l.sessions.iter().map(|s| s.session.clone()).collect();
    l.reports.retain(|r| kept.contains(&r.session));
    let _ = write_log(root, &l);
}

/// The playground's agent sessions (newest last) and their reports.
pub fn sessions(root: &Path) -> Value {
    let l = log(root);
    json!({ "sessions": l.sessions, "reports": l.reports })
}

/// qa_lapor: one try, from a session the playground started.
pub fn report(root: &Path, session: &str, a: &Value) -> Result<String, String> {
    let s = |k: &str| a[k].as_str().unwrap_or_default().trim().chars().take(500).collect::<String>();
    let hasil = s("hasil");
    if hasil != "sesuai" && hasil != "tidak_sesuai" {
        return Err("hasil: sesuai atau tidak_sesuai".into());
    }
    if s("coba").is_empty() {
        return Err("coba wajib: apa yang dicoba, singkat".into());
    }
    let mut l = log(root);
    if !l.sessions.iter().any(|x| x.session == session) {
        return Err("Sesi ini bukan sesi playground QA.".into());
    }
    l.reports.push(Report { session: session.into(), contoh: s("contoh"), coba: s("coba"), hasil, catatan: s("catatan"), at: crate::helpers::time::now_ms() });
    let over = l.reports.len().saturating_sub(KEEP_REPORTS);
    l.reports.drain(..over);
    write_log(root, &l)?;
    let n = l.reports.iter().filter(|r| r.session == session).count();
    Ok(format!("Tercatat (percobaan ke-{n}). Lanjutkan ke percobaan berikutnya."))
}

pub fn name(root: &Path) -> String {
    vm::name_for(root, "playground", "play")
}

/// The playground's state: running, its live view (watch and control), the agent on it.
pub fn state(root: &Path) -> Value {
    let n = name(root);
    let running = vm::list().iter().any(|v| v["name"] == n.as_str());
    json!({
        "name": n,
        "running": running,
        "view": if running { vm::live_url(&n, false) } else { None },
        "control": if running { vm::live_url(&n, true) } else { None },
    })
}

pub fn start(root: &Path, spec: &VmSpec) -> Result<Value, String> {
    vm::ready()?;
    vm::start(&name(root), spec)?;
    Ok(state(root))
}

/// Stops it; its recording goes with the others.
pub fn stop(root: &Path) -> Result<Value, String> {
    let to = recording_path(root, "playground");
    vm::stop(&name(root), Some(&to));
    Ok(state(root))
}

/// An agent tries one thing on the running playground, with the computer tools.
pub fn ask(root: &Path, agent: &str, what: &str, url: &str) -> Result<Value, String> {
    let what = what.trim();
    if what.is_empty() {
        return Err("Tulis apa yang dicoba.".into());
    }
    if agent.trim().is_empty() {
        return Err("Pilih agen untuk playground.".into());
    }
    let n = name(root);
    if !vm::list().iter().any(|v| v["name"] == n.as_str()) {
        return Err("Nyalakan VM playground dulu.".into());
    }
    let id = launch::new_id();
    let prompt = format!(
        "Di VM QA {n} (Docker, terpisah dari PC pemilik; app di {url}) coba satu hal ini: {what}. Lihat layar dengan alat jarwo-terminal qa_layar dan kendalikan dengan qa_aksi, satu langkah lalu lihat lagi. Jangan ubah kode. Akhiri dengan ringkasan singkat: langkah, yang diharapkan, yang terjadi."
    );
    let info = launch::start(Start {
        agent: agent.to_string(),
        cwd: root.display().to_string(),
        title: Some(format!("Playground · {}", crate::domains::session::sessions::short(what, 40))),
        cols: 120,
        rows: 32,
        resume: None,
        prompt: Some(prompt),
        chain: Vec::new(),
        id: Some(id),
    })?;
    super::tool::bind(&info.id, &n);
    remember(root, QaSession { session: info.id.clone(), kind: "coba".into(), label: crate::domains::session::sessions::short(what, 80), at: crate::helpers::time::now_ms(), ..QaSession::default() });
    Ok(json!({ "session": info.id }))
}

/// The playground VM must run (for picking, recording, exploring).
fn running(root: &Path) -> Result<String, String> {
    let n = name(root);
    if vm::list().iter().any(|v| v["name"] == n.as_str()) { Ok(n) } else { Err("Nyalakan VM playground dulu.".into()) }
}

/// The element at screen pixel x, y of the playground's browser.
pub fn pick(root: &Path, x: u32, y: u32) -> Result<Value, String> {
    super::cdp::pick(&running(root)?, x, y)
}

pub fn record_start(root: &Path) -> Result<Value, String> {
    super::cdp::record_start(&running(root)?)?;
    Ok(json!({ "steps": [] }))
}

pub fn record_steps(root: &Path) -> Result<Value, String> {
    Ok(json!({ "steps": super::cdp::record_steps(&running(root)?)? }))
}

pub fn record_stop(root: &Path) -> Result<Value, String> {
    Ok(json!({ "steps": super::cdp::record_stop(&running(root)?)? }))
}

/// What the agent is told when it explores from examples.
fn explore_prompt(n: &str, url: &str, chosen: &[Example], tries: u32) -> String {
    let list = chosen.iter().map(examples::describe).collect::<Vec<_>>().join("\n\n");
    if ui_language::agent_language().english() {
        format!(
            "On QA VM {n} (Docker, apart from the owner's PC; the app at {url}) explore the app from the owner's examples below. For each example make {tries} variations that still test the same thing: boundary values, other values, another order, another path. A positive example's variations should still work; a negative example's should still be refused, with a clear message. See the screen with the jarwo-terminal tool qa_layar and drive it with qa_aksi, one step then look again. After each variation report it with qa_lapor (contoh: the example's name, coba: what you tried in a few words, hasil: sesuai when it behaved as the example says or tidak_sesuai when not, catatan: what happened). The owner may interrupt you with a test of their own: do it, report it the same way, then carry on. Do not change code. End with a short summary of what did not behave.\n\n{list}"
        )
    } else {
        format!(
            "Di VM QA {n} (Docker, terpisah dari PC pemilik; app di {url}) jelajahi app dari contoh-contoh pemilik di bawah. Untuk tiap contoh buat {tries} variasi yang masih menguji hal yang sama: nilai batas, nilai lain, urutan lain, jalur lain. Variasi dari contoh positif seharusnya tetap berhasil; variasi dari contoh negatif seharusnya tetap ditolak dengan pesan yang jelas. Lihat layar dengan alat jarwo-terminal qa_layar dan kendalikan dengan qa_aksi, satu langkah lalu lihat lagi. Setelah tiap variasi laporkan dengan qa_lapor (contoh: nama contohnya, coba: apa yang dicoba singkat, hasil: sesuai bila sesuai kata contohnya atau tidak_sesuai bila tidak, catatan: apa yang terjadi). Pemilik bisa menyela dengan tes miliknya: kerjakan, laporkan dengan cara yang sama, lalu lanjutkan. Jangan ubah kode. Akhiri dengan ringkasan singkat yang tidak sesuai.\n\n{list}"
        )
    }
}

/// An agent explores from the chosen examples on the running playground.
pub fn explore(root: &Path, agent: &str, ids: &[String], tries: u32, url: &str) -> Result<Value, String> {
    if agent.trim().is_empty() {
        return Err("Pilih agen untuk playground.".into());
    }
    let chosen: Vec<Example> = examples::list(root).into_iter().filter(|e| ids.contains(&e.id)).collect();
    if chosen.is_empty() {
        return Err("Pilih minimal satu contoh.".into());
    }
    let tries = tries.clamp(1, 20);
    let n = running(root)?;
    let names: Vec<String> = chosen.iter().map(|e| e.name.clone()).collect();
    let info = launch::start(Start {
        agent: agent.to_string(),
        cwd: root.display().to_string(),
        title: Some(format!("Playground · jelajah {}", crate::domains::session::sessions::short(&names.join(", "), 40))),
        cols: 120,
        rows: 32,
        resume: None,
        prompt: Some(explore_prompt(&n, url, &chosen, tries)),
        chain: Vec::new(),
        id: Some(launch::new_id()),
    })?;
    super::tool::bind(&info.id, &n);
    remember(root, QaSession {
        session: info.id.clone(),
        kind: "jelajah".into(),
        label: names.join(", "),
        tries: tries * chosen.len() as u32,
        examples: names,
        at: crate::helpers::time::now_ms(),
    });
    Ok(json!({ "session": info.id }))
}

/// The workspace's recordings, newest first; ones older than `keep_days` are removed.
pub fn recordings(root: &Path, keep_days: u32) -> Vec<Value> {
    let dir = root.join(RECORDINGS);
    let now = std::time::SystemTime::now();
    let keep = std::time::Duration::from_secs(u64::from(keep_days.max(1)) * 86_400);
    let mut out: Vec<(u64, Value)> = Vec::new();
    for e in std::fs::read_dir(&dir).into_iter().flatten().flatten() {
        let path = e.path();
        if path.extension().and_then(|x| x.to_str()) != Some("mp4") {
            continue;
        }
        let Ok(meta) = e.metadata() else { continue };
        let modified = meta.modified().unwrap_or(now);
        if now.duration_since(modified).unwrap_or_default() > keep {
            let _ = std::fs::remove_file(&path);
            let _ = std::fs::remove_file(super::page::steps_file(&path));
            continue;
        }
        let ms = modified.duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or_default();
        let file = e.file_name().to_string_lossy().to_string();
        out.push((ms, json!({ "file": file, "path": format!("{RECORDINGS}/{file}"), "bytes": meta.len(), "at": ms })));
    }
    out.sort_by_key(|(at, _)| std::cmp::Reverse(*at));
    out.into_iter().map(|(_, v)| v).collect()
}

/// Where a new recording of this workspace is saved: inside the workspace,
/// in a folder git ignores, so videos stay with the project and out of commits.
pub fn recording_path(root: &Path, stem: &str) -> PathBuf {
    let dir = root.join(RECORDINGS);
    let _ = std::fs::create_dir_all(&dir);
    let ignore = dir.join(".gitignore");
    if !ignore.exists() {
        let _ = std::fs::write(&ignore, "# Jarwo Terminal QA recordings: kept on this PC only.\n*\n");
    }
    dir.join(format!("{stem}-{}.mp4", crate::helpers::time::now_ms()))
}

/// One recording of this workspace by its file name; nothing outside the folder.
pub(super) fn recording_file(root: &Path, file: &str) -> Result<PathBuf, String> {
    let ok = !file.is_empty() && file.ends_with(".mp4") && file.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.')) && !file.contains("..");
    if !ok {
        return Err("bukan rekaman QA".into());
    }
    let path: PathBuf = root.join(RECORDINGS).join(file);
    if !path.is_file() {
        return Err("rekaman tidak ada".into());
    }
    Ok(path)
}

/// Deletes one recording, or every one when `file` is empty. How many went.
pub fn delete_recordings(root: &Path, file: &str) -> Result<usize, String> {
    if !file.is_empty() {
        let path = recording_file(root, file)?;
        std::fs::remove_file(&path).map_err(|e| e.to_string())?;
        let _ = std::fs::remove_file(super::page::steps_file(&path));
        return Ok(1);
    }
    let mut gone = 0;
    for e in std::fs::read_dir(root.join(RECORDINGS)).into_iter().flatten().flatten() {
        if e.path().extension().and_then(|x| x.to_str()) == Some("mp4") && std::fs::remove_file(e.path()).is_ok() {
            let _ = std::fs::remove_file(super::page::steps_file(&e.path()));
            gone += 1;
        }
    }
    Ok(gone)
}

/// A recording of this workspace, in the PC's video player.
pub fn open_recording(root: &Path, file: &str) -> Result<(), String> {
    let path = recording_file(root, file)?;
    #[cfg(windows)]
    {
        std::process::Command::new("explorer.exe").arg(&path).spawn().map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_a_recording_of_the_workspace_opens() {
        let root = std::env::temp_dir().join(format!("jt-qa-rec-{}", std::process::id()));
        for bad in ["../secret.mp4", "a.exe", "", "x/y.mp4", "a b.mp4"] {
            assert!(open_recording(&root, bad).is_err(), "{bad}");
        }
        assert_eq!(open_recording(&root, "ISS-007-1.mp4").unwrap_err(), "rekaman tidak ada");
    }

    #[test]
    fn only_a_playground_session_reports_and_its_tries_are_kept() {
        let root = std::env::temp_dir().join(format!("jt-qa-log-{}-{}", std::process::id(), crate::helpers::time::now_ms()));
        let try_ = json!({ "contoh": "End before start", "coba": "same day", "hasil": "sesuai" });
        assert!(report(&root, "s-1", &try_).is_err(), "not a playground session");
        remember(&root, QaSession { session: "s-1".into(), kind: "jelajah".into(), label: "End before start".into(), tries: 5, at: 1, ..QaSession::default() });
        assert!(report(&root, "s-1", &json!({ "coba": "x", "hasil": "maybe" })).is_err());
        assert!(report(&root, "s-1", &try_).unwrap().contains("ke-1"));
        let v = sessions(&root);
        assert_eq!(v["sessions"][0]["tries"], 5);
        assert_eq!(v["reports"][0]["hasil"], "sesuai");
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn the_explore_prompt_carries_the_examples_and_the_report_tool() {
        let ex = Example { id: "ex-1".into(), name: "End before start".into(), kind: "negatif".into(), steps: vec![json!({ "kind": "buka", "url": "http://x/leave" })], marks: vec![], at: 1 };
        let p = explore_prompt("jarwo-qa-1-play", "http://host.docker.internal:3000", &[ex], 5);
        assert!(p.contains("qa_lapor") && p.contains("End before start") && p.contains("5"));
    }

    #[test]
    fn old_recordings_are_removed_and_the_rest_listed_newest_first() {
        let root = std::env::temp_dir().join(format!("jt-qa-list-{}-{}", std::process::id(), crate::helpers::time::now_ms()));
        let dir = root.join(RECORDINGS);
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("ISS-001-1.mp4"), b"x").unwrap();
        std::fs::write(dir.join("notes.txt"), b"x").unwrap();
        let list = recordings(&root, 14);
        assert_eq!(list.len(), 1);
        assert_eq!(list[0]["path"], ".jarwo/qa/recordings/ISS-001-1.mp4");
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn recordings_stay_in_the_workspace_out_of_git_and_can_be_deleted() {
        let root = std::env::temp_dir().join(format!("jt-qa-del-{}-{}", std::process::id(), crate::helpers::time::now_ms()));
        let to = recording_path(&root, "ISS-002");
        assert!(to.starts_with(root.join(RECORDINGS)));
        assert!(std::fs::read_to_string(root.join(RECORDINGS).join(".gitignore")).unwrap().contains('*'));
        std::fs::write(&to, b"x").unwrap();
        let steps = super::super::page::steps_file(&to);
        std::fs::write(&steps, b"{}").unwrap();
        std::fs::write(root.join(RECORDINGS).join("playground-1.mp4"), b"x").unwrap();
        std::fs::write(root.join("keep.mp4"), b"x").unwrap();
        assert!(delete_recordings(&root, "../keep.mp4").is_err());
        assert_eq!(delete_recordings(&root, "playground-1.mp4").unwrap(), 1);
        assert_eq!(delete_recordings(&root, "").unwrap(), 1);
        assert!(recordings(&root, 14).is_empty() && !steps.exists());
        assert!(root.join("keep.mp4").exists() && root.join(RECORDINGS).join(".gitignore").exists());
        std::fs::remove_dir_all(root).unwrap();
    }
}
