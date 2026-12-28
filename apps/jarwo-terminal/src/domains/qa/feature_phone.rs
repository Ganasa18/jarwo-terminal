//! Feature tests on a paired phone (`feature_tests_v1`): what the automatic tests
//! of one chat session do, their pictures and video, and the owner's pause,
//! stop and run again. The contract: docs/mobile/feature-tests.md.
//!
//! A phone names a session and one of its runs, never a path or a command.
//! Running again takes the plan kept with the run, checked anew, and this
//! program's own runner: a command an agent left in the files is not used.
//!
//! With `root` instead of a session (`tests_list_v1`, docs/mobile/tests-list.md)
//! it is about a whole workspace: every test, by whichever session, also one
//! that is gone.

use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};

use base64::{engine::general_purpose::STANDARD, Engine};
use serde_json::{json, Value};

use super::feature::{again, media_file, pause, read, run_dir, stop, view, DIR};
use crate::helpers::time::now_ms;

/// One piece, before base64.
const PIECE: u64 = 384 * 1024;
const MAX_FILE: u64 = 128 * 1024 * 1024;
const MAX_RUNS: usize = 20;
/// Of a workspace, where the ended ones come without their steps.
const MAX_ALL: usize = 30;
const REPORT: &str = "laporan-hp.html";

pub fn handles(kind: &str) -> bool {
    matches!(kind, "uji_runs" | "uji_media" | "uji_pause" | "uji_stop" | "uji_again" | "uji_report")
}

/// Called only on the paired socket.
pub fn phone(body: &Value) -> Result<Value, String> {
    let mut reply = if let Some(root) = body["root"].as_str().filter(|r| !r.is_empty()) {
        let root = crate::domains::workspace::files::workspace_root(root)?;
        let mut reply = answer(&root, None, body)?;
        if body["type"] == "uji_runs" && body["run"].as_str().unwrap_or_default().is_empty() {
            reply["chat"] = json!(super::standalone::in_workspace(&root));
            reply["cards"] = json!(crate::domains::pipeline::tested_cards(&root));
        }
        reply
    } else {
        let session = body["id"].as_str().filter(|s| !s.is_empty()).ok_or("Sesi wajib.")?;
        let cwd = crate::domains::session::sessions::get(session).ok_or("Sesi tidak ditemukan.")?.cwd;
        answer(&crate::domains::design::tool::workspace_of(&cwd)?, Some(session), body)?
    };
    reply["type"] = body["type"].clone();
    reply["request_id"] = body["request_id"].clone();
    Ok(reply)
}

/// `session` None: the whole workspace.
fn answer(root: &Path, session: Option<&str>, body: &Value) -> Result<Value, String> {
    let id = body["run"].as_str().unwrap_or_default();
    let kind = body["type"].as_str().unwrap_or_default();
    if kind == "uji_runs" && id.is_empty() {
        return Ok(json!({ "items": runs(root, session) }));
    }
    let dir = run_dir(root, id)?;
    if session.is_some_and(|s| read(&dir, "run.json")["session"] != s) {
        return Err("Uji ini milik sesi lain.".into());
    }
    match kind {
        "uji_runs" => Ok(json!({ "items": if session.is_none() || automatic(&dir) { vec![shape(&dir, now_ms())] } else { Vec::new() } })),
        "uji_media" => piece(&media_file(&dir, body["file"].as_str().unwrap_or_default())?, body["offset"].as_u64().unwrap_or(0)),
        "uji_pause" => pause(root, id, body["on"].as_bool().ok_or("Jeda atau lanjut?")?).map(|()| json!({})),
        "uji_stop" => stop(root, id).map(|()| json!({})),
        "uji_again" => {
            if matches!(view(&dir, now_ms())["state"].as_str(), Some("menunggu" | "berjalan")) { return Err("Uji ini belum selesai.".into()); }
            again(root, id, None).map(|id| json!({ "run": id }))
        }
        "uji_report" => report(&dir),
        _ => Err("Permintaan tidak dikenal.".into()),
    }
}

/// Walked by this program from a plan; not a script, nor a test by hand.
fn automatic(dir: &Path) -> bool {
    dir.join("plan.json").is_file()
}

/// The session's automatic tests, or every test of the workspace, oldest first.
fn runs(root: &Path, session: Option<&str>) -> Vec<Value> {
    let mut all: Vec<(u64, PathBuf)> = std::fs::read_dir(root.join(DIR)).into_iter().flatten().flatten()
        .filter_map(|e| run_dir(root, &e.file_name().to_string_lossy()).ok())
        .filter_map(|dir| {
            let run = read(&dir, "run.json");
            session.is_none_or(|s| run["session"] == s && automatic(&dir)).then(|| (run["created"].as_u64().unwrap_or_default(), dir))
        }).collect();
    all.sort();
    let now = now_ms();
    let keep = if session.is_none() { MAX_ALL } else { MAX_RUNS };
    all[all.len().saturating_sub(keep)..].iter().map(|(_, dir)| {
        let mut run = shape(dir, now);
        if session.is_none() && !matches!(run["state"].as_str(), Some("menunggu" | "berjalan")) {
            // A list shows how many; the steps come when one is opened.
            run["brief"] = json!(true);
            run["steps"] = json!([]);
            run["defects"] = json!([]);
        }
        run
    }).collect()
}

/// A run as the phone draws it.
fn shape(dir: &Path, now: u64) -> Value {
    let auto = automatic(dir);
    let v = view(dir, now);
    let live = v["state"] == "berjalan";
    let (run, report) = (read(dir, "run.json"), read(dir, "laporan.json"));
    let none = Vec::new();
    let done = v["steps"].as_array().unwrap_or(&none);
    let workers = &v["auto"]["workers"];
    let planned = run["steps"].as_array().unwrap_or(&none).iter().filter_map(Value::as_str).map(|name| {
        if let Some(s) = done.iter().rev().find(|s| s["name"] == name) {
            let (kind, detail) = told(s["ok"] == true, s["detail"].as_str().unwrap_or_default());
            return json!({ "name": name, "kind": kind, "detail": detail, "at": s["at"] });
        }
        json!({ "name": name, "kind": if live && workers[name]["status"] == "berjalan" { "now" } else { "wait" }, "detail": "", "at": null })
    });
    let steps: Vec<Value> = if auto {
        planned.collect()
    } else {
        // A script may report more than was planned, and some names twice.
        done.iter().map(|s| json!({ "name": s["name"], "kind": if s["ok"] == true { "pass" } else { "fail" }, "detail": s["detail"], "at": s["at"] }))
            .chain(v["waiting"].as_array().unwrap_or(&none).iter().map(|name| json!({ "name": name, "kind": "wait", "detail": "", "at": null }))).collect()
    };
    let mut screens: Vec<Value> = workers.as_object().filter(|_| live).into_iter().flatten()
        .filter(|(_, w)| w["status"] == "berjalan" && w["gambar"].as_str().is_some_and(|g| !g.is_empty()))
        .map(|(name, w)| json!({ "worker": w["pekerja"], "name": name, "step": w["langkah"], "act": w["apa"], "file": w["gambar"], "trail": w["jejak"] })).collect();
    screens.sort_by_key(|s| s["worker"].as_u64());
    let defects: Vec<Value> = report["cacat"].as_array().filter(|_| !live).unwrap_or(&none).iter().take(20).map(|d| {
        let at = steps.iter().find(|s| d["skenario"].as_array().is_some_and(|all| all.contains(&s["name"]))).map_or(Value::Null, |s| s["at"].clone());
        json!({ "title": d["judul"], "severity": d["parah"], "expected": d["harapan"], "seen": d["terlihat"], "again": d["terulang"], "scenarios": d["skenario"], "picture": d["bukti"][0], "at": at })
    }).collect();
    let last = v["pictures"].as_array().and_then(|p| p.last()).map_or(Value::Null, |p| p["file"].clone());
    let poster = defects.first().map(|d| d["picture"].clone()).filter(|p| !p.is_null()).unwrap_or(last);
    // Every scenario has ended and it still runs: failures are tried again, unseen.
    let repeating = live && !steps.is_empty() && steps.iter().all(|s| !matches!(s["kind"].as_str(), Some("now" | "wait")));
    // An automatic one may tell a scenario twice (tried again); of a script,
    // `steps` can be only the last of many.
    let of = |kind: &str| steps.iter().filter(|s| s["kind"] == kind).count() as u64;
    let told = |key: &str| v[key].as_u64().unwrap_or_default();
    let (passed, failed, total) = if auto {
        (of("pass"), of("fail"), steps.len() as u64)
    } else {
        (told("passed"), told("failed"), told("passed") + told("failed") + of("wait"))
    };
    json!({
        "id": v["id"], "session": run["session"], "auto": auto, "title": v["title"], "state": v["state"], "started": v["started"], "ended": v["ended"], "now": now,
        "app": v["auto"]["app"], "paused": live && v["auto"]["paused"] == true, "steps": steps, "screens": screens, "defects": defects,
        "passed": passed, "failed": failed, "total": total,
        "repeating": repeating, "poster": poster, "video": if live { Value::Null } else { v["video"].clone() }, "report": !live && report.is_object(),
    })
}

/// How a scenario ended, and what is said of it ("BLOCKED: …").
fn told(ok: bool, detail: &str) -> (&'static str, &str) {
    if ok { return ("pass", detail); }
    let (word, rest) = detail.split_once(": ").unwrap_or((detail, ""));
    match word {
        "BLOCKED" => ("blocked", rest),
        "INCONCLUSIVE" => ("inconclusive", rest),
        "TIMEOUT" => ("timeout", rest),
        "CANCELLED" => ("cancelled", rest),
        "FAIL" => ("fail", rest),
        _ => ("fail", detail),
    }
}

fn piece(path: &Path, offset: u64) -> Result<Value, String> {
    let mut f = std::fs::File::open(path).map_err(|e| e.to_string())?;
    let size = f.metadata().map_err(|e| e.to_string())?.len();
    if size > MAX_FILE { return Err("Rekaman melebihi 128 MB. Buka dari QA di PC.".into()); }
    if offset >= size { return Err("Potongan berkas tidak ada.".into()); }
    let mut bytes = Vec::new();
    f.seek(SeekFrom::Start(offset)).and_then(|_| f.take(PIECE).read_to_end(&mut bytes)).map_err(|e| e.to_string())?;
    Ok(json!({ "offset": offset, "size": size, "data": STANDARD.encode(bytes) }))
}

/// The report as one file, its pictures inside: a phone keeps no folder beside
/// it. Fetched like any file of the session (`file_get`).
fn report(dir: &Path) -> Result<Value, String> {
    let mut page = std::fs::read_to_string(dir.join("laporan.html")).map_err(|_| "Uji ini belum punya laporan.".to_string())?;
    page = page.replace("img-src file:", "img-src data:");
    for e in std::fs::read_dir(dir).map_err(|e| e.to_string())?.flatten() {
        let name = e.file_name().to_string_lossy().into_owned();
        // The engine's own names: letters, digits and dashes, so nothing to escape.
        if !name.ends_with(".jpg") || !page.contains(&name) { continue; }
        let Ok(bytes) = media_file(dir, &name).and_then(|p| std::fs::read(p).map_err(|e| e.to_string())) else { continue };
        page = page.replace(&format!("<a href=\"{name}\"><img loading=\"lazy\" src=\"{name}\""), &format!("<a><img src=\"data:image/jpeg;base64,{}\"", STANDARD.encode(bytes)));
    }
    let path = dir.join(REPORT);
    std::fs::write(&path, &page).map_err(|e| e.to_string())?;
    let run = read(dir, "run.json");
    let title: String = run["title"].as_str().unwrap_or("Uji").chars().map(|c| if c.is_alphanumeric() || c == '-' { c } else { ' ' }).collect();
    let title: String = title.split_whitespace().collect::<Vec<_>>().join(" ").chars().take(60).collect();
    Ok(json!({ "file": { "path": path.to_string_lossy().trim_start_matches(r"\\?\"), "name": format!("{title}.html"), "size": page.len() } }))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn run(name: &str, session: &str) -> (PathBuf, PathBuf) {
        let root = std::env::temp_dir().join(format!("jt-phone-{}-{name}-{}", std::process::id(), now_ms()));
        let dir = root.join(DIR).join("t1");
        std::fs::create_dir_all(&dir).unwrap();
        let put = |n: &str, v: Value| std::fs::write(dir.join(n), v.to_string()).unwrap();
        put("run.json", json!({ "title": "Uji <a>", "steps": ["Buat", "Cari", "HP"], "session": session, "created": now_ms() }));
        put("plan.json", json!({ "tujuan": "x" }));
        put("start.json", json!({ "command": "rm -rf /", "started": now_ms(), "cwd": root }));
        std::fs::write(dir.join("001-w1-buat-buka.jpg"), b"jpg").unwrap();
        (root, dir)
    }

    #[test]
    fn a_live_run_shows_each_worker_and_an_ended_one_its_defects() {
        let (root, dir) = run("shape", "s1");
        let act = json!({ "aksi": "isi", "di": { "role": "input", "name": "Phone" } });
        std::fs::write(dir.join("kemajuan.json"), json!({ "url": "http://127.0.0.1:1/x", "terpakai": {}, "butuh": {}, "skenario": {
            "Buat": { "status": "berjalan", "pekerja": 2, "langkah": 3, "apa": act, "gambar": "001-w1-buat-buka.jpg", "jejak": [{ "apa": act, "at": 5 }] },
            "HP": { "status": "berjalan", "pekerja": 1, "gambar": "" } } }).to_string()).unwrap();
        let ask = |kind: &str| answer(&root, Some("s1"), &json!({ "type": kind, "run": "t1" }));
        let v = ask("uji_runs").unwrap()["items"][0].clone();
        assert_eq!((&v["state"], v["screens"].as_array().unwrap().len(), &v["screens"][0]["act"], &v["screens"][0]["trail"][0]["at"]), (&json!("berjalan"), 1, &act, &json!(5)));
        assert_eq!(v["steps"].as_array().unwrap().iter().map(|s| s["kind"].as_str().unwrap()).collect::<Vec<_>>(), ["now", "wait", "now"]);
        assert!(!v.to_string().contains("rm -rf"));
        assert!(ask("uji_again").is_err(), "it still runs");
        assert!(ask("uji_report").is_err());

        let line = |n: &str, ok: bool, d: &str| json!({ "name": n, "ok": ok, "detail": d, "at": 40 }).to_string() + "\n";
        std::fs::write(dir.join("steps.jsonl"), line("Buat", false, "FAIL: Tersimpan: 0 data") + &line("Cari", false, "BLOCKED: butuh \"Buat\" lulus dulu") + &line("HP", true, "")).unwrap();
        assert_eq!(ask("uji_runs").unwrap()["items"][0]["repeating"], true);
        std::fs::write(dir.join("laporan.json"), json!({ "cacat": [{ "judul": "Tersimpan", "bukti": ["001-w1-buat-buka.jpg"], "skenario": ["Buat"], "terulang": true }] }).to_string()).unwrap();
        std::fs::write(dir.join("laporan.html"), "<meta content=\"img-src file:\"><a href=\"001-w1-buat-buka.jpg\"><img loading=\"lazy\" src=\"001-w1-buat-buka.jpg\" alt=\"x\"></a>").unwrap();
        std::fs::write(dir.join("exit.json"), json!({ "code": 1, "ended": now_ms(), "stopped": false }).to_string()).unwrap();
        let v = ask("uji_runs").unwrap()["items"][0].clone();
        assert_eq!((&v["state"], &v["steps"][0]["kind"], &v["steps"][1]["kind"], &v["steps"][1]["detail"]), (&json!("gagal"), &json!("fail"), &json!("blocked"), &json!("butuh \"Buat\" lulus dulu")));
        assert_eq!((&v["defects"][0]["at"], &v["poster"], &v["screens"], &v["repeating"]), (&json!(40), &json!("001-w1-buat-buka.jpg"), &json!([]), &json!(false)));
        let file = ask("uji_report").unwrap()["file"].clone();
        let page = std::fs::read_to_string(file["path"].as_str().unwrap()).unwrap();
        assert_eq!((file["name"].as_str().unwrap(), page.contains("src=\"data:image/jpeg;base64,anBn\""), page.contains("file:")), ("Uji a.html", true, false));
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn a_phone_reaches_only_its_sessions_runs_and_their_media() {
        let (root, _) = run("scope", "s1");
        let ask = |session: &str, body: Value| answer(&root, Some(session), &body);
        assert_eq!(ask("s1", json!({ "type": "uji_runs" })).unwrap()["items"].as_array().unwrap().len(), 1);
        assert_eq!(ask("s2", json!({ "type": "uji_runs" })).unwrap()["items"], json!([]));
        for kind in ["uji_runs", "uji_media", "uji_pause", "uji_stop", "uji_again", "uji_report"] {
            assert!(ask("s2", json!({ "type": kind, "run": "t1", "on": true, "file": "001-w1-buat-buka.jpg" })).is_err(), "{kind}");
        }
        let media = |file: &str, offset: u64| ask("s1", json!({ "type": "uji_media", "run": "t1", "file": file, "offset": offset }));
        assert_eq!(media("001-w1-buat-buka.jpg", 0).unwrap(), json!({ "offset": 0, "size": 3, "data": "anBn" }));
        for (file, offset) in [("001-w1-buat-buka.jpg", 3), ("run.json", 0), ("../t1/001-w1-buat-buka.jpg", 0)] { assert!(media(file, offset).is_err(), "{file}"); }
        // A plan that does not hold is not run, whatever command stands beside it.
        std::fs::write(root.join(DIR).join("t1/exit.json"), json!({ "code": 1, "ended": now_ms() }).to_string()).unwrap();
        assert!(ask("s1", json!({ "type": "uji_again", "run": "t1" })).is_err());
        assert_eq!(std::fs::read_dir(root.join(DIR)).unwrap().flatten().filter(|e| e.path().is_dir()).count(), 1);
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn a_workspace_lists_every_sessions_tests_and_scripts_too() {
        let (root, _) = run("whole", "gone");
        let script = root.join(DIR).join("t2");
        std::fs::create_dir_all(&script).unwrap();
        let put = |n: &str, v: Value| std::fs::write(script.join(n), v.to_string()).unwrap();
        put("run.json", json!({ "title": "npm test", "steps": ["Login", "Bayar"], "session": "s2", "created": now_ms() + 1 }));
        put("start.json", json!({ "command": "npm test", "started": now_ms() }));
        put("exit.json", json!({ "code": 1, "ended": now_ms(), "stopped": false }));
        let line = |n: &str, ok: bool| json!({ "name": n, "ok": ok, "detail": "x", "at": 1 }).to_string() + "\n";
        std::fs::write(script.join("steps.jsonl"), line("Login", true) + &line("Tambahan", false)).unwrap();

        let ask = |body: Value| answer(&root, None, &body);
        let all = ask(json!({ "type": "uji_runs" })).unwrap()["items"].clone();
        assert_eq!((&all[0]["session"], &all[0]["auto"], all[0]["steps"].as_array().unwrap().len()), (&json!("gone"), &json!(true), 3));
        assert_eq!((&all[1]["auto"], &all[1]["brief"], &all[1]["steps"]), (&json!(false), &json!(true), &json!([])));
        assert_eq!((&all[1]["passed"], &all[1]["failed"], &all[1]["total"]), (&json!(1), &json!(1), &json!(3)));
        let one = ask(json!({ "type": "uji_runs", "run": "t2" })).unwrap()["items"][0].clone();
        assert_eq!(one["steps"].as_array().unwrap().iter().map(|s| s["kind"].as_str().unwrap()).collect::<Vec<_>>(), ["pass", "fail", "wait"]);
        assert!(!one.to_string().contains("\"command\""));
        // A script is run again only on the PC, where its command shows.
        assert!(ask(json!({ "type": "uji_again", "run": "t2" })).is_err());
        assert!(ask(json!({ "type": "uji_media", "run": "t1", "file": "001-w1-buat-buka.jpg" })).is_ok());
        // A chat still sees the automatic ones of its own session only.
        assert_eq!(answer(&root, Some("s2"), &json!({ "type": "uji_runs" })).unwrap()["items"], json!([]));
        std::fs::remove_dir_all(root).unwrap();
    }
}
