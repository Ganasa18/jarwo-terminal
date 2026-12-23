//! The tester's computer tools (from jarwo-terminal-hook, as JarwoFlow):
//! qa_layar shows the VM's screen, qa_aksi clicks, types, presses keys,
//! scrolls or opens a URL there and shows the screen after; qa_app opens a
//! desktop app there (app.rs). A session may
//! only drive the VM it was given; every argument reaches xdotool as its own
//! word, never through a shell.

use std::sync::Mutex;
use std::time::Duration;

use base64::Engine;
use serde_json::{json, Value};

use super::vm::{exec, ours};

/// Which VM each session drives (a card's tester, the playground's agent).
static BOUND: Mutex<Vec<(String, String)>> = Mutex::new(Vec::new());

pub fn bind(session: &str, vm: &str) {
    let mut b = BOUND.lock().unwrap();
    b.retain(|(s, v)| s != session && v != vm);
    super::progress::bind(vm, session);
    b.push((session.to_string(), vm.to_string()));
}

/// The sessions that hold a VM now (the Pipeline's testers, the playground's agents), with it.
pub fn bound() -> Vec<(String, String)> {
    BOUND.lock().unwrap().clone()
}

pub(super) fn unbind_vm(vm: &str) {
    BOUND.lock().unwrap().retain(|(_, v)| v != vm);
    super::progress::clear(vm);
}

/// The VM of the calling session; a session the app no longer knows (it
/// restarted) may name its VM, when that VM runs.
fn vm_of(payload: &Value) -> Result<String, String> {
    let session = payload["jarwo_terminal"].as_str().unwrap_or_default();
    if let Some((_, vm)) = BOUND.lock().unwrap().iter().find(|(s, _)| !session.is_empty() && s == session) {
        return Ok(vm.clone());
    }
    let named = payload["arguments"]["vm"].as_str().unwrap_or_default().trim();
    let taken = BOUND.lock().unwrap().iter().any(|(s, v)| v == named && s != session);
    if ours(named) && !taken && super::vm::list().iter().any(|v| v["name"] == named) {
        return Ok(named.to_string());
    }
    Err("Sesi ini tidak memegang VM QA. Alat ini hanya untuk penguji QA dan playground.".into())
}

/// The folder the VM's tester works in: the code under test.
fn folder_of(vm: &str, payload: &Value) -> std::path::PathBuf {
    let session = bound().into_iter().find(|(_, v)| v == vm).map(|(s, _)| s).unwrap_or_default();
    let cwd = crate::domains::session::sessions::get(&session).map(|s| s.cwd);
    cwd.unwrap_or_else(|| payload["cwd"].as_str().unwrap_or_default().to_string()).into()
}

pub fn handle(payload: &Value) -> String {
    if payload["tool"] == "qa_lapor" || payload["tool"] == "qa_uji" {
        let done = crate::domains::design::tool::session_root(payload).and_then(|(session, root)| {
            if payload["tool"] == "qa_uji" {
                return super::standalone::start(root, session, &payload["arguments"]);
            }
            if payload["arguments"]["nomor"].is_number() || super::standalone::tester(&session) {
                // Never infer the tester from the last active chat in the same folder.
                return super::standalone::report(payload["jarwo_terminal"].as_str().unwrap_or_default(), &payload["arguments"]);
            }
            super::playground::report(&root, &session, &payload["arguments"])
        });
        return match done {
            Ok(text) => json!({ "ok": true, "text": text }),
            Err(error) => json!({ "ok": false, "error": error }),
        }
        .to_string();
    }
    let reply = match vm_of(payload).and_then(|vm| run(&vm, payload)) {
        Ok(v) => v,
        Err(error) => json!({ "ok": false, "error": error }),
    };
    reply.to_string()
}

fn run(vm: &str, payload: &Value) -> Result<Value, String> {
    let a = &payload["arguments"];
    match payload["tool"].as_str().unwrap_or_default() {
        "qa_layar" => screen(vm, payload, "layar".into(), false),
        "qa_aksi" => {
            let done = act(vm, a)?;
            std::thread::sleep(Duration::from_millis(450));
            screen(vm, payload, done, a["aksi"] != "tunggu")
        }
        "qa_app" => match super::app::call(vm, payload["jarwo_terminal"].as_str().unwrap_or_default(), &folder_of(vm, payload), a)? {
            Some(said) => screen(vm, payload, said, false),
            None => Ok(super::app::waiting(vm)),
        },
        other => Err(format!("alat tidak dikenal: {other}")),
    }
}

fn screen(vm: &str, payload: &Value, said: String, action: bool) -> Result<Value, String> {
    use std::hash::{DefaultHasher, Hash, Hasher};
    let png = super::vm::capture(vm)?;
    super::standalone::observe(vm);
    let mut hash = DefaultHasher::new();
    png.hash(&mut hash);
    super::progress::observe(vm, payload["jarwo_terminal"].as_str().unwrap_or_default(), hash.finish(), action);
    let size = exec(vm, &["xdotool", "getdisplaygeometry"]).map(|b| String::from_utf8_lossy(&b).trim().replace(' ', "×")).unwrap_or_default();
    Ok(json!({
        "ok": true,
        "image": base64::engine::general_purpose::STANDARD.encode(&png),
        "text": format!("{said} · {vm} · layar {size} (koordinat dalam piksel layar ini)"),
    }))
}

fn int(a: &Value, key: &str) -> Result<i64, String> {
    a[key].as_i64().filter(|n| (0..=10_000).contains(n)).ok_or_else(|| format!("{key} wajib (piksel di layar)"))
}

/// A key or chord as xdotool names it: Return, Tab, ctrl+a, shift+Tab.
pub(super) fn key_ok(k: &str) -> bool {
    !k.is_empty() && k.len() <= 40 && k.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '+' | '_'))
}

fn url_ok(u: &str) -> bool {
    (u.starts_with("http://") || u.starts_with("https://")) && u.len() <= 2000 && !u.chars().any(char::is_control)
}

/// What qa_aksi asks, as xdotool argument lists (pure: tested without a VM).
pub(super) fn plan(a: &Value) -> Result<(Vec<Vec<String>>, String), String> {
    let s = |v: &str| v.to_string();
    let aksi = a["aksi"].as_str().unwrap_or_default();
    Ok(match aksi {
        "klik" | "klik_kanan" | "klik_ganda" => {
            let (x, y) = (int(a, "x")?, int(a, "y")?);
            let button = if aksi == "klik_kanan" { "3" } else { "1" };
            let mut click = vec![s("xdotool"), s("mousemove"), x.to_string(), y.to_string(), s("click")];
            if aksi == "klik_ganda" {
                click.extend([s("--repeat"), s("2")]);
            }
            click.push(s(button));
            (vec![click], format!("{aksi} {x},{y}"))
        }
        "geser" => {
            let (x, y) = (int(a, "x")?, int(a, "y")?);
            (vec![vec![s("xdotool"), s("mousemove"), x.to_string(), y.to_string()]], format!("geser {x},{y}"))
        }
        "ketik" => {
            let t = a["teks"].as_str().unwrap_or_default();
            if t.is_empty() || t.chars().count() > 2000 {
                return Err("teks wajib (sampai 2000 huruf)".into());
            }
            (vec![vec![s("xdotool"), s("type"), s("--delay"), s("25"), s("--"), s(t)]], format!("ketik {} huruf", t.chars().count()))
        }
        "tombol" => {
            let k = a["tombol"].as_str().unwrap_or_default().trim();
            if !key_ok(k) {
                return Err("tombol: nama xdotool, mis. Return, Tab, Escape, ctrl+a".into());
            }
            (vec![vec![s("xdotool"), s("key"), s("--"), s(k)]], format!("tombol {k}"))
        }
        "gulir" => {
            let (x, y) = (int(a, "x")?, int(a, "y")?);
            let down = a["arah"].as_str().unwrap_or("bawah") != "atas";
            let n = a["jumlah"].as_i64().unwrap_or(3).clamp(1, 20);
            let click = vec![s("xdotool"), s("mousemove"), x.to_string(), y.to_string(), s("click"), s("--repeat"), n.to_string(), s(if down { "5" } else { "4" })];
            (vec![click], format!("gulir {} {n}×", if down { "bawah" } else { "atas" }))
        }
        "buka" => {
            let u = a["url"].as_str().unwrap_or_default().trim();
            if !url_ok(u) {
                return Err("url: alamat http(s) lengkap".into());
            }
            let steps = vec![
                vec![s("xdotool"), s("key"), s("--"), s("ctrl+l")],
                vec![s("xdotool"), s("type"), s("--delay"), s("10"), s("--"), s(u)],
                vec![s("xdotool"), s("key"), s("--"), s("Return")],
            ];
            (steps, format!("buka {u}"))
        }
        "tunggu" => {
            let n = a["detik"].as_i64().unwrap_or(2).clamp(1, 10);
            (vec![vec![s("sleep"), n.to_string()]], format!("tunggu {n} detik"))
        }
        _ => return Err("aksi: klik, klik_kanan, klik_ganda, geser, ketik, tombol, gulir, buka atau tunggu".into()),
    })
}

fn act(vm: &str, a: &Value) -> Result<String, String> {
    let (steps, said) = plan(a)?;
    for step in steps {
        let refs: Vec<&str> = step.iter().map(String::as_str).collect();
        exec(vm, &refs)?;
    }
    Ok(said)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn actions_become_xdotool_words() {
        let (steps, said) = plan(&json!({ "aksi": "klik", "x": 120, "y": 340 })).unwrap();
        assert_eq!(steps, vec![vec!["xdotool", "mousemove", "120", "340", "click", "1"]]);
        assert_eq!(said, "klik 120,340");
        // Typed text stays one word after "--", whatever it holds.
        let (steps, _) = plan(&json!({ "aksi": "ketik", "teks": "a; rm -rf / --help" })).unwrap();
        assert_eq!(steps[0].last().unwrap(), "a; rm -rf / --help");
        assert_eq!(steps[0][4], "--");
        assert_eq!(plan(&json!({ "aksi": "gulir", "x": 1, "y": 2, "arah": "atas", "jumlah": 99 })).unwrap().0[0][7], "4");
        assert_eq!(plan(&json!({ "aksi": "buka", "url": "http://host.docker.internal:3000/cuti" })).unwrap().0.len(), 3);
    }

    #[test]
    fn bad_input_is_refused_before_the_vm() {
        assert!(plan(&json!({ "aksi": "klik", "x": 10 })).is_err());
        assert!(plan(&json!({ "aksi": "klik", "x": -5, "y": 3 })).is_err());
        assert!(plan(&json!({ "aksi": "tombol", "tombol": "Return; reboot" })).is_err());
        assert!(plan(&json!({ "aksi": "buka", "url": "file:///etc/passwd" })).is_err());
        assert!(plan(&json!({ "aksi": "hapus" })).is_err());
        assert!(key_ok("ctrl+shift+Tab") && !key_ok(""));
    }

    #[test]
    fn a_session_drives_only_the_vm_it_was_given() {
        bind("s-tester", "jarwo-qa-0000abcd-iss-001");
        assert_eq!(vm_of(&json!({ "jarwo_terminal": "s-tester" })).unwrap(), "jarwo-qa-0000abcd-iss-001");
        // Another session naming that VM is refused (it is taken).
        assert!(vm_of(&json!({ "jarwo_terminal": "s-other", "arguments": { "vm": "jarwo-qa-0000abcd-iss-001" } })).is_err());
        unbind_vm("jarwo-qa-0000abcd-iss-001");
        assert!(vm_of(&json!({ "jarwo_terminal": "s-tester" })).is_err());
    }
}
