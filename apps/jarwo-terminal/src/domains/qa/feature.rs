//! Uji fitur: the feature tests agents run on this PC, each with its proof in
//! `.jarwo/uji/<id>`. The agent starts one with the MCP tool uji_fitur, which
//! makes the folder and answers with the command to run in the agent's own
//! shell: `jarwo-terminal-hook uji <folder> -- <command>` (uji.rs there says
//! which files it leaves). So Jarwo never runs a command an agent hands it;
//! only "Jalankan ulang", the owner's click, starts one from here.

use std::io::{Read, Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};
use std::time::Duration;

use base64::{engine::general_purpose::STANDARD, Engine};
use serde_json::{json, Value};

use crate::helpers::time::now_ms;

pub const DIR: &str = ".jarwo/uji";
/// The relay touches `alive` every two seconds.
const SILENT: u64 = 15_000;
/// A test done by hand: nothing reported and no new picture for this long.
const SILENT_BY_HAND: u64 = 30 * 60_000;
/// Made, but its command never ran.
const NEVER_RAN: u64 = 10 * 60_000;
const MAX_RUNS: usize = 40;
const MAX_STEPS: usize = 60;
const MAX_FILE: u64 = 256 * 1024 * 1024;
const CHUNK: u64 = 2 * 1024 * 1024;

pub fn tool_handle(p: &Value) -> String {
    let done = crate::domains::design::tool::session_root(p).and_then(|(session, root)| run(&root, &session, &p["arguments"]));
    match done {
        Ok(text) => json!({ "ok": true, "text": text }),
        Err(error) => json!({ "ok": false, "error": error }),
    }
    .to_string()
}

fn text(a: &Value, key: &str, max: usize) -> String {
    a[key].as_str().unwrap_or_default().trim().chars().take(max).collect()
}

fn run(root: &Path, session: &str, a: &Value) -> Result<String, String> {
    match a["aksi"].as_str().unwrap_or_default() {
        "mulai" => {
            let title = text(a, "judul", 80);
            if title.is_empty() {
                return Err("judul wajib diisi".into());
            }
            let steps: Vec<String> = a["langkah"].as_array().into_iter().flatten().take(40)
                .filter_map(|s| s.as_str()).map(|s| s.trim().chars().take(120).collect::<String>()).filter(|s| !s.is_empty()).collect();
            let plan = a.get("rencana").filter(|p| p.is_object()).map(|p| super::auto::Plan::parse(&p.to_string()).map(|plan| (plan, p))).transpose()?;
            // An automatic test: its scenarios are the checks, and this program walks them.
            let steps = plan.as_ref().map_or(steps, |(plan, _)| plan.names());
            let given = one_word(&text(a, "perintah", 2000))?;
            let dir = make(root, session, &title, &steps, given.is_empty() && plan.is_none())?;
            let command = match &plan {
                Some((_, p)) => { write(&dir, "plan.json", p)?; tell(session); super::auto::command(&slashed(&dir.join("plan.json")))? }
                None => given,
            };
            let id = dir.file_name().unwrap_or_default().to_string_lossy().to_string();
            let folder = slashed(&dir);
            if command.is_empty() {
                return Ok(format!("id: {id}\nfolder: {folder}\nThe owner sees this test now. Save screenshots into the folder as you go, report each check with aksi langkah, then aksi selesai."));
            }
            let relay = slashed(&crate::domains::agent::hooks::relay_path());
            let relay = if relay.contains(' ') { format!("\"{relay}\"") } else { relay };
            Ok(format!("id: {id}\nfolder: {folder}\nRun this in your shell, from the folder the test belongs in (PowerShell: put & before a quoted path):\n{relay} uji \"{folder}\" -- {command}\nIt runs your command, passes its output on to you and exits with its code. The script finds the folder in JARWO_UJI_DIR. One folder is for one run: call mulai again to run it anew."))
        }
        action @ ("langkah" | "selesai") => {
            let dir = run_dir(root, &text(a, "id", 40))?;
            if read(&dir, "run.json")["session"] != session {
                return Err("Uji ini milik sesi lain.".into());
            }
            if read(&dir, "start.json")["manual"] != true {
                return Err("Uji ini direkam dari perintahnya; langkahnya dibaca dari keluaran skrip.".into());
            }
            if dir.join("exit.json").exists() {
                return Err("Uji ini sudah selesai atau dihentikan pemilik. Jangan ulangi kecuali diminta.".into());
            }
            if action == "selesai" {
                let steps = steps(&dir);
                let bad = steps.iter().filter(|s| s["ok"] != true).count();
                write(&dir, "exit.json", &json!({ "code": null, "ended": now_ms(), "stopped": false }))?;
                return Ok(format!("Uji ditutup: {} lulus, {bad} gagal.", steps.len() - bad));
            }
            let (name, result) = (text(a, "nama", 120), a["hasil"].as_str().unwrap_or_default());
            if name.is_empty() || !matches!(result, "lulus" | "gagal") {
                return Err("nama dan hasil (lulus atau gagal) wajib diisi".into());
            }
            let at = now_ms().saturating_sub(read(&dir, "start.json")["started"].as_u64().unwrap_or_default());
            let line = json!({ "name": name, "ok": result == "lulus", "detail": text(a, "catatan", 400), "at": at });
            let mut f = std::fs::OpenOptions::new().create(true).append(true).open(dir.join("steps.jsonl")).map_err(|e| e.to_string())?;
            writeln!(f, "{line}").map_err(|e| e.to_string())?;
            Ok("Tercatat.".into())
        }
        "format" => Ok(super::auto::FORMAT.into()),
        _ => Err("aksi harus mulai, langkah, selesai atau format".into()),
    }
}

fn slashed(p: &Path) -> String {
    p.to_string_lossy().trim_start_matches(r"\\?\").replace('\\', "/")
}

/// A folder for one run. `by_hand`: the agent reports the checks itself.
fn make(root: &Path, session: &str, title: &str, steps: &[String], by_hand: bool) -> Result<PathBuf, String> {
    let base = root.join(DIR);
    let dir = base.join(crate::domains::session::launch::new_id());
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let ignore = base.join(".gitignore");
    if !ignore.exists() {
        std::fs::write(ignore, "*\n").map_err(|e| e.to_string())?;
    }
    write(&dir, "run.json", &json!({ "title": title, "steps": steps, "session": session, "created": now_ms() }))?;
    if by_hand {
        write(&dir, "start.json", &json!({ "manual": true, "command": "", "started": now_ms() }))?;
    }
    Ok(dir)
}

fn write(dir: &Path, name: &str, v: &Value) -> Result<(), String> {
    std::fs::write(dir.join(name), v.to_string()).map_err(|e| e.to_string())
}

pub(super) fn read(dir: &Path, name: &str) -> Value {
    std::fs::read_to_string(dir.join(name)).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or(Value::Null)
}

/// The run's folder; the id is one plain name, and no link leads out.
pub(super) fn run_dir(root: &Path, id: &str) -> Result<PathBuf, String> {
    if id.is_empty() || !id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-') {
        return Err("id uji tidak dikenal".into());
    }
    let dir = root.join(DIR).join(id);
    let real = |p: &Path| p.canonicalize().map_err(|_| "uji tidak ada".to_string());
    if real(&dir)? != real(root)?.join(".jarwo").join("uji").join(id) || !dir.join("run.json").is_file() {
        return Err("uji tidak ada".into());
    }
    Ok(dir)
}

fn steps(dir: &Path) -> Vec<Value> {
    std::fs::read_to_string(dir.join("steps.jsonl")).unwrap_or_default().lines().filter_map(|l| serde_json::from_str(l).ok()).collect()
}

fn modified(path: &Path) -> Option<u64> {
    let at = std::fs::metadata(path).ok()?.modified().ok()?;
    Some(at.duration_since(std::time::UNIX_EPOCH).ok()?.as_millis() as u64)
}

fn extension(name: &str) -> String {
    Path::new(name).extension().and_then(|x| x.to_str()).unwrap_or_default().to_lowercase()
}

fn is_picture(name: &str) -> bool {
    matches!(extension(name).as_str(), "png" | "jpg" | "jpeg" | "webp")
}

/// The run's pictures by when they were taken, and its video.
fn media(dir: &Path, started: u64) -> (Vec<Value>, Value) {
    let mut pictures: Vec<(u64, String)> = Vec::new();
    let mut video = Value::Null;
    for e in std::fs::read_dir(dir).into_iter().flatten().flatten() {
        let Ok(name) = e.file_name().into_string() else { continue };
        let Some(at) = modified(&e.path()) else { continue };
        if is_picture(&name) {
            pictures.push((at, name));
        } else if matches!(extension(&name).as_str(), "mp4" | "webm") {
            // Jarwo's own starts with the run; another ended when its file was last written.
            let own = name == "video-jarwo.mp4";
            video = json!({ "file": name, "ended": if own { Value::Null } else { json!(at.saturating_sub(started)) } });
        }
    }
    pictures.sort();
    let list = pictures.into_iter().map(|(at, file)| json!({ "file": file, "at": at.saturating_sub(started), "stamp": at })).collect();
    (list, video)
}

/// The last lines it printed, without colours.
fn tail(dir: &Path) -> Vec<String> {
    let Ok(mut f) = std::fs::File::open(dir.join("log.txt")) else { return Vec::new() };
    let size = f.metadata().map(|m| m.len()).unwrap_or_default();
    let mut bytes = Vec::new();
    let _ = f.seek(SeekFrom::Start(size.saturating_sub(8192))).and_then(|_| f.read_to_end(&mut bytes));
    let text = String::from_utf8_lossy(&bytes);
    let mut lines: Vec<String> = text.lines().map(plain).filter(|l| !l.trim().is_empty()).collect();
    lines.split_off(lines.len().saturating_sub(24))
}

fn plain(line: &str) -> String {
    let mut out = String::new();
    let mut chars = line.chars();
    while let Some(c) = chars.next() {
        if c != '\u{1b}' {
            out.push(c);
        } else if chars.next() == Some('[') {
            chars.by_ref().find(|c| ('@'..='~').contains(c));
        }
    }
    out.trim_end().chars().take(200).collect()
}

/// The command as one word of the agent's shell, where that shell would
/// otherwise keep a part of it for itself (`a && b`).
fn one_word(command: &str) -> Result<String, String> {
    if !command.contains(['&', '|', ';', '<', '>', '\n']) {
        return Ok(command.to_string());
    }
    match (command.contains('\n'), command.contains('"'), command.contains('\'')) {
        (false, false, _) => Ok(format!("\"{command}\"")),
        (false, true, false) => Ok(format!("'{command}'")),
        _ => Err("Perintah ini tidak bisa dikutip utuh. Simpan dulu sebagai skrip, lalu jalankan skripnya.".into()),
    }
}

/// `menunggu`, `berjalan`, `lulus`, `gagal`, `kurang` (it ended well, but not
/// every planned check was reported), `dihentikan` or `terputus`.
fn state(now: u64, run: &Value, start: &Value, exit: &Value, alive: u64, missing: bool, failed: usize, none: bool) -> &'static str {
    if start.is_null() {
        return if now.saturating_sub(run["created"].as_u64().unwrap_or_default()) > NEVER_RAN { "terputus" } else { "menunggu" };
    }
    if exit.is_null() {
        let limit = if start["manual"] == true { SILENT_BY_HAND } else { SILENT };
        return if now.saturating_sub(alive) > limit { "terputus" } else { "berjalan" };
    }
    if exit["stopped"] == true {
        return "dihentikan";
    }
    let by_hand = start["manual"] == true;
    if failed > 0 || (!by_hand && exit["code"] != 0) {
        return "gagal";
    }
    if missing || (by_hand && none) { "kurang" } else { "lulus" }
}

pub(super) fn view(dir: &Path, now: u64) -> Value {
    let (run, start, exit) = (read(dir, "run.json"), read(dir, "start.json"), read(dir, "exit.json"));
    let started = start["started"].as_u64().or(run["created"].as_u64()).unwrap_or_default();
    let done = steps(dir);
    let failed = done.iter().filter(|s| s["ok"] != true).count();
    let same = |a: &Value, b: &str| a.as_str().is_some_and(|a| a.trim().to_lowercase() == b.trim().to_lowercase());
    let waiting: Vec<&str> = run["steps"].as_array().into_iter().flatten().filter_map(Value::as_str)
        .filter(|name| !done.iter().any(|s| same(&s["name"], name))).collect();
    let (pictures, video) = media(dir, started);
    let alive = ["alive", "steps.jsonl", "start.json"].iter().filter_map(|n| modified(&dir.join(n)))
        .chain(pictures.iter().filter_map(|p| p["stamp"].as_u64())).max().unwrap_or(started);
    let state = state(now, &run, &start, &exit, alive, !waiting.is_empty(), failed, done.is_empty());
    // A unit test run reports hundreds: every failure, and the last that passed.
    let mut room = MAX_STEPS.saturating_sub(failed);
    let mut shown: Vec<&Value> = done.iter().rev().filter(|s| s["ok"] != true || { let fits = room > 0; room = room.saturating_sub(1); fits }).take(MAX_STEPS).collect();
    shown.reverse();
    let output = tail(dir);
    json!({
        "id": dir.file_name().map(|n| n.to_string_lossy().to_string()), "title": run["title"], "state": state,
        "command": start["command"].as_str().unwrap_or_default(), "manual": start["manual"] == true,
        "commit": start["commit"].as_str().unwrap_or_default(), "branch": start["branch"].as_str().unwrap_or_default(), "dirty": start["dirty"] == true,
        "started": started, "ended": exit["ended"], "code": exit["code"],
        "passed": done.len() - failed, "failed": failed, "steps": shown, "waiting": waiting,
        "log": dir.join("log.txt").is_file(),
        "line": if state == "berjalan" { output.last().cloned().unwrap_or_default() } else { String::new() },
        // Nothing to look at: the page shows what it printed.
        "output": if pictures.is_empty() && video.is_null() { output } else { Vec::new() },
        "pictures": pictures, "video": video, "auto": auto(dir),
    })
}

/// What an automatic test (auto/) says of itself: what each worker does now,
/// what it asked, and the defects once it ended. Null for any other test.
fn auto(dir: &Path) -> Value {
    let now = read(dir, "kemajuan.json");
    if now.is_null() {
        return Value::Null;
    }
    let report = read(dir, "laporan.json");
    let (now_url, spent) = (now["url"].as_str().unwrap_or_default(), &now["terpakai"]);
    let host = now_url.split_once("://").map_or(now_url, |(_, r)| r.split(['/', '?', '#']).next().unwrap_or(r));
    let defects: Vec<Value> = report["cacat"].as_array().into_iter().flatten().take(20).map(|d| json!({
        "title": d["judul"], "severity": d["parah"], "expected": d["harapan"], "seen": d["terlihat"], "again": d["terulang"], "scenarios": d["skenario"],
    })).collect();
    json!({
        "app": host, "version": now["versi"], "paused": dir.join("jeda").exists(), "asked": spent["tanya"], "cost": spent["biaya"],
        "workers": now["skenario"], "needs": now["butuh"], "defects": defects, "report": dir.join("laporan.html").is_file(),
    })
}

/// The owner holds an automatic test between two steps, or lets it go on.
pub fn pause(root: &Path, id: &str, on: bool) -> Result<(), String> {
    let dir = run_dir(root, id)?;
    let file = dir.join("jeda");
    if on {
        return std::fs::write(file, "").map_err(|e| e.to_string());
    }
    match std::fs::remove_file(file) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e.to_string()),
        _ => Ok(()),
    }
}

/// The workspace's runs, newest first; older than `keep_days` they are removed.
pub fn list(root: &Path, keep_days: u32) -> Vec<Value> {
    let now = now_ms();
    let keep = Duration::from_secs(u64::from(keep_days.max(1)) * 86_400).as_millis() as u64;
    let mut runs: Vec<(u64, PathBuf)> = Vec::new();
    for e in std::fs::read_dir(root.join(DIR)).into_iter().flatten().flatten() {
        let Ok(dir) = run_dir(root, &e.file_name().to_string_lossy()) else { continue };
        let created = read(&dir, "run.json")["created"].as_u64().or_else(|| modified(&dir)).unwrap_or_default();
        if now.saturating_sub(created) > keep {
            let _ = std::fs::remove_dir_all(&dir);
        } else {
            runs.push((created, dir));
        }
    }
    runs.sort_by(|a, b| b.cmp(a));
    runs.iter().take(MAX_RUNS).map(|(_, dir)| view(dir, now)).collect()
}

/// A picture or video of a run, in parts.
pub fn file(root: &Path, id: &str, name: &str, offset: u64) -> Result<Value, String> {
    let path = media_file(&run_dir(root, id)?, name)?;
    let mut f = std::fs::File::open(path).map_err(|e| e.to_string())?;
    let size = f.metadata().map_err(|e| e.to_string())?.len();
    if size > MAX_FILE {
        return Err("Berkas ini terlalu besar untuk diputar di sini. Buka dari folder bukti.".into());
    }
    let mut bytes = Vec::new();
    f.seek(SeekFrom::Start(offset)).and_then(|_| f.take(CHUNK).read_to_end(&mut bytes)).map_err(|e| e.to_string())?;
    let mime = match extension(name).as_str() {
        "png" => "image/png",
        "webp" => "image/webp",
        "mp4" => "video/mp4",
        "webm" => "video/webm",
        _ => "image/jpeg",
    };
    Ok(json!({ "size": size, "mime": mime, "data": STANDARD.encode(bytes) }))
}

pub(super) fn media_file(dir: &Path, name: &str) -> Result<PathBuf, String> {
    let plain = Path::new(name).file_name().and_then(|n| n.to_str()) == Some(name) && !name.contains(':');
    if !plain || !(is_picture(name) || matches!(extension(name).as_str(), "mp4" | "webm")) {
        return Err("berkas bukti tidak dikenal".into());
    }
    let path = dir.join(name).canonicalize().map_err(|_| "berkas bukti tidak ada".to_string())?;
    if path.parent() != dir.canonicalize().ok().as_deref() {
        return Err("berkas bukti tidak dikenal".into());
    }
    Ok(path)
}

/// The owner stops a run: the relay ends the command, a test by hand just closes.
pub fn stop(root: &Path, id: &str) -> Result<(), String> {
    let dir = run_dir(root, id)?;
    if read(&dir, "start.json")["manual"] == true {
        return write(&dir, "exit.json", &json!({ "code": null, "ended": now_ms(), "stopped": true }));
    }
    std::fs::write(dir.join("stop"), "").map_err(|e| e.to_string())
}

/// The same test again, on the owner's click, for the session it belonged to.
/// `command` is what the page showed: the files are where agents can write, so
/// another one is refused. None (a phone, which shows no command): only an
/// automatic test, by its plan and this program's own runner.
pub fn again(root: &Path, id: &str, command: Option<&str>) -> Result<String, String> {
    let dir = run_dir(root, id)?;
    let (run, start) = (read(&dir, "run.json"), read(&dir, "start.json"));
    if command.is_some_and(|c| c.trim().is_empty() || start["command"] != c) {
        return Err("Perintah uji ini berubah sejak ditampilkan. Muat ulang, lalu periksa lagi.".into());
    }
    let cwd = PathBuf::from(start["cwd"].as_str().unwrap_or_default());
    if !cwd.is_dir() {
        return Err(format!("Folder uji ini sudah tidak ada: {}", cwd.display()));
    }
    let plan = std::fs::read_to_string(dir.join("plan.json")).ok();
    if command.is_none() {
        super::auto::Plan::parse(plan.as_deref().ok_or("Rencana uji ini sudah tidak ada.")?)?;
    }
    let steps: Vec<String> = run["steps"].as_array().into_iter().flatten().filter_map(|s| s.as_str().map(String::from)).collect();
    let session = run["session"].as_str().unwrap_or_default();
    let next = make(root, session, run["title"].as_str().unwrap_or("Uji"), &steps, false)?;
    if let Err(e) = start_again(&next, plan.as_deref(), command, &cwd) {
        let _ = std::fs::remove_dir_all(&next);
        return Err(e);
    }
    tell(session);
    Ok(next.file_name().unwrap_or_default().to_string_lossy().to_string())
}

fn start_again(next: &Path, plan: Option<&str>, command: Option<&str>, cwd: &Path) -> Result<(), String> {
    // Kept with every run: the old one may be gone when it is run again.
    if let Some(plan) = plan {
        std::fs::write(next.join("plan.json"), plan).map_err(|e| e.to_string())?;
    }
    let command = match command {
        Some(c) => c.to_string(),
        None => super::auto::command(&slashed(&next.join("plan.json")))?,
    };
    let mut cmd = std::process::Command::new(crate::domains::agent::hooks::relay_path());
    cmd.arg("uji").arg(slashed(next)).arg("--").arg(command).current_dir(cwd)
        .stdin(std::process::Stdio::null()).stdout(std::process::Stdio::null()).stderr(std::process::Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }
    cmd.spawn().map(drop).map_err(|e| format!("Uji tidak bisa dijalankan: {e}"))
}

/// Phones that show this session look for its new test.
fn tell(session: &str) {
    crate::infra::events::emit_with(|| json!({ "type": "uji_changed", "id": session }));
}

/// The proof's folder (`what` empty), its whole output (`log`) or its report (`laporan`), in the PC's own program.
pub fn open(root: &Path, id: &str, what: &str) -> Result<(), String> {
    let dir = run_dir(root, id)?;
    let path = match what { "log" => dir.join("log.txt"), "laporan" => dir.join("laporan.html"), _ => dir };
    if !path.exists() {
        return Err("Uji ini belum punya berkas itu.".into());
    }
    #[cfg(windows)]
    std::process::Command::new("explorer.exe").arg(slashed(&path).replace('/', "\\")).spawn().map_err(|e| e.to_string())?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn root(name: &str) -> PathBuf {
        let root = std::env::temp_dir().join(format!("jt-feature-{}-{name}-{}", std::process::id(), now_ms()));
        std::fs::create_dir_all(&root).unwrap();
        root
    }

    fn id_of(reply: &str) -> String {
        reply.lines().next().unwrap().trim_start_matches("id: ").to_string()
    }

    #[test]
    fn a_test_with_a_command_is_run_by_the_agent_itself() {
        let r = root("command");
        let reply = run(&r, "s1", &json!({ "aksi": "mulai", "judul": "Kartu", "langkah": ["Satu", "Dua"], "perintah": "npm test" })).unwrap();
        let id = id_of(&reply);
        assert!(reply.contains(&format!("/.jarwo/uji/{id}\" -- npm test")), "{reply}");
        assert_eq!(one_word("a && b").unwrap(), "\"a && b\"");
        assert_eq!(one_word("node -e \"x\" | y").unwrap(), "'node -e \"x\" | y'");
        assert!(one_word("a\nb").is_err());
        assert_eq!(std::fs::read_to_string(r.join(DIR).join(".gitignore")).unwrap(), "*\n");
        assert_eq!(list(&r, 14)[0]["state"], "menunggu");
        let dir = run_dir(&r, &id).unwrap();
        write(&dir, "start.json", &json!({ "command": "npm test", "cwd": r, "started": now_ms() })).unwrap();
        std::fs::write(dir.join("steps.jsonl"), "{\"name\":\"satu\",\"ok\":true,\"at\":5}\n").unwrap();
        std::fs::write(dir.join("log.txt"), "\u{1b}[32mPASS | satu\u{1b}[0m\n\n").unwrap();
        let v = &list(&r, 14)[0];
        assert_eq!((&v["state"], &v["waiting"], &v["line"]), (&json!("berjalan"), &json!(["Dua"]), &json!("PASS | satu")));
        write(&dir, "exit.json", &json!({ "code": 0, "ended": now_ms(), "stopped": false })).unwrap();
        assert_eq!(list(&r, 14)[0]["state"], "kurang", "a planned check nobody reported is not a pass");
        // The owner's rerun only takes what the page showed.
        assert!(again(&r, &id, Some("rm -rf /")).is_err());
        assert!(run(&r, "s1", &json!({ "aksi": "langkah", "id": id, "nama": "Dua", "hasil": "lulus" })).is_err());
        assert!(again(&r, &id, None).is_err(), "without a plan a phone cannot run it");
        std::fs::remove_dir_all(r).unwrap();
    }

    #[test]
    fn a_plan_is_kept_and_answered_with_a_command_or_refused() {
        let r = root("plan");
        let plan = json!({ "tujuan": "Uji", "url": "http://127.0.0.1:5000/", "skenario": [{ "nama": "Buka", "tujuan": "Open", "periksa": [{ "jenis": "teks", "teks": "x" }] }] });
        let reply = run(&r, "s1", &json!({ "aksi": "mulai", "judul": "Otomatis", "langkah": ["lain"], "rencana": plan })).unwrap();
        let dir = run_dir(&r, &id_of(&reply)).unwrap();
        assert!(reply.contains("uji-otomatis") && reply.contains("/plan.json"), "{reply}");
        assert_eq!((read(&dir, "plan.json"), read(&dir, "run.json")["steps"].clone()), (plan.clone(), json!(["Buka"])));
        // Its progress and defects reach the page, and it can be held.
        assert_eq!(list(&r, 14)[0]["auto"], Value::Null);
        write(&dir, "kemajuan.json", &json!({ "url": "http://127.0.0.1:5000/a?b", "versi": "1", "terpakai": { "tanya": 2, "biaya": 0.1 }, "skenario": { "Buka": { "status": "berjalan" } }, "butuh": { "Buka": [] } })).unwrap();
        write(&dir, "laporan.json", &json!({ "cacat": [{ "judul": "Tersimpan", "parah": "tinggi", "terulang": true, "skenario": ["Buka"] }] })).unwrap();
        let id = dir.file_name().unwrap().to_str().unwrap();
        pause(&r, id, true).unwrap();
        let a = list(&r, 14)[0]["auto"].clone();
        assert_eq!((&a["app"], &a["paused"], &a["asked"], &a["defects"][0]["again"]), (&json!("127.0.0.1:5000"), &json!(true), &json!(2), &json!(true)));
        pause(&r, id, false).unwrap();
        pause(&r, id, false).unwrap();
        assert_eq!(list(&r, 14)[0]["auto"]["paused"], false);
        let mut bad = plan;
        bad["skenario"][0]["periksa"] = json!([]);
        assert!(run(&r, "s1", &json!({ "aksi": "mulai", "judul": "Otomatis", "rencana": bad })).unwrap_err().contains("periksa"));
        // The format an agent is shown is one that is accepted.
        assert!(run(&r, "s1", &json!({ "aksi": "format" })).unwrap().contains("periksa"));
        std::fs::remove_dir_all(r).unwrap();
    }

    #[test]
    fn a_test_by_hand_belongs_to_its_session_and_ends_once() {
        let r = root("hand");
        let id = id_of(&run(&r, "s1", &json!({ "aksi": "mulai", "judul": "Klik" })).unwrap());
        let step = |session: &str, result: &str| run(&r, session, &json!({ "aksi": "langkah", "id": id, "nama": "Buka", "hasil": result }));
        assert!(step("s2", "lulus").is_err());
        assert!(step("s1", "mungkin").is_err());
        step("s1", "gagal").unwrap();
        run(&r, "s1", &json!({ "aksi": "selesai", "id": id })).unwrap();
        assert_eq!(list(&r, 14)[0]["state"], "gagal");
        assert!(step("s1", "lulus").is_err());
        std::fs::remove_dir_all(r).unwrap();
    }

    #[test]
    fn only_a_runs_own_pictures_are_served() {
        let r = root("files");
        let dir = make(&r, "s1", "x", &[], true).unwrap();
        let id = dir.file_name().unwrap().to_str().unwrap();
        std::fs::write(dir.join("01-a.png"), b"png").unwrap();
        std::fs::write(r.join("secret.png"), b"no").unwrap();
        assert_eq!(file(&r, id, "01-a.png", 0).unwrap()["data"], "cG5n");
        for bad in ["../../../secret.png", "run.json", "..", "", "C:x.png"] {
            assert!(file(&r, id, bad, 0).is_err(), "{bad}");
        }
        for bad in ["..", "", "../x", "nope"] {
            assert!(run_dir(&r, bad).is_err(), "{bad}");
        }
        assert_eq!(list(&r, 14)[0]["pictures"][0]["file"], "01-a.png");
        std::fs::remove_dir_all(r).unwrap();
    }

    #[test]
    fn a_long_run_shows_every_failure_and_the_last_passes() {
        let r = root("long");
        let dir = make(&r, "s1", "x", &[], true).unwrap();
        let lines: String = (0..300).map(|i| json!({ "name": format!("t{i}"), "ok": i != 3, "at": i }).to_string() + "\n").collect();
        std::fs::write(dir.join("steps.jsonl"), lines).unwrap();
        let v = &list(&r, 14)[0];
        let shown = v["steps"].as_array().unwrap();
        assert_eq!((shown.len(), &shown[0]["name"], &shown[59]["name"], &v["passed"]), (60, &json!("t3"), &json!("t299"), &json!(299)));
        std::fs::remove_dir_all(r).unwrap();
    }
}
