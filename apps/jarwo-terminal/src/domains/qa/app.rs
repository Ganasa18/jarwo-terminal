//! qa_app: a desktop app on a QA VM's screen. The tester says how the app is
//! built for Linux; Jarwo builds a copy of the code (what git sees: no ignored
//! files, so no secrets) in a container of its own, then copies the result
//! into the VM and opens it there. Nothing of the PC is mounted in either. A
//! build takes minutes, so it runs in the background and qa_app is called
//! again to hear how it went. /work is a volume per code folder, so the next
//! build is quick.

use std::collections::HashMap;
use std::path::Path;
use std::process::{Command, Stdio};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use serde_json::{json, Value};

use super::docker::{docker, text};
use super::vm::{exec, ours};

mod receipt;
use receipt::*;

pub(crate) fn build_observation(vm: &str, tester: &str) -> Option<Value> {
    let jobs = JOBS.lock().unwrap();
    let job = jobs.as_ref()?.get(vm)?;
    if tester.is_empty() || job.session != tester { return None; }
    Some(match &job.result {
        None => json!({"job": "running", "tool": "qa_app", "receipt": job.receipt, "command_status": "unavailable"}),
        Some(result) => job.receipt.observation(result.is_ok()),
    })
}

#[cfg(test)]
pub(crate) fn with_failed_job(session: &str, vm: &str, check: impl FnOnce()) {
    assert!(!ours(vm)); // never touch a Docker VM
    let mut receipt = BuildReceipt::new(&parse(&json!({"build":"false","image":"test","hasil":"dist"})).unwrap());
    receipt.docker_exit = Some(1);
    receipt.exit = Some(1);
    JOBS.lock().unwrap().get_or_insert_with(HashMap::new)
        .insert(vm.into(), Job {
            session: session.into(), since: Instant::now(), receipt, result: Some(Err("failed".into()))
        });
    super::bind(session, vm);
    check();
    super::tool::unbind_vm(vm);
    JOBS.lock().unwrap().as_mut().unwrap().remove(vm);
}

struct Job {
    session: String,
    since: Instant,
    receipt: BuildReceipt,
    result: Option<Result<(), String>>,
}

fn active(vm: &str, id: &str) -> bool {
    JOBS.lock().unwrap().as_ref().and_then(|jobs| jobs.get(vm))
        .is_some_and(|job| job.receipt.invocation_id == id && job.result.is_none())
}

/// The app each VM is getting, by the VM's name.
static JOBS: Mutex<Option<HashMap<String, Job>>> = Mutex::new(None);

/// One per VM name: held by forget, and by a build while it checks that it is
/// still the VM's job and changes the VM. A VM name is reused by the next
/// attempt, so an old build must never copy into or kill the new VM's app.
static VM_LOCKS: Mutex<Option<HashMap<String, Arc<Mutex<()>>>>> = Mutex::new(None);

fn vm_lock(vm: &str) -> Arc<Mutex<()>> {
    VM_LOCKS.lock().unwrap().get_or_insert_with(HashMap::new).entry(vm.to_string()).or_default().clone()
}

/// One call waits this long (the relay gives up after 60 seconds).
const WAIT: Duration = Duration::from_secs(40);
const BUILD_SECS: u64 = 60 * 60;

/// What to build and open, as the tester said.
#[derive(Clone, Debug, PartialEq)]
pub(super) struct App {
    pub build: String,
    pub image: String,
    /// The file or folder the build makes, in the code folder.
    pub result: String,
    /// The program to open: `result`, or a file in it.
    pub program: String,
    pub args: Vec<String>,
}

fn path_ok(p: &str) -> bool {
    !p.is_empty() && p.len() <= 300 && !p.starts_with(['/', '-']) && !p.split('/').any(|s| s.is_empty() || s == "." || s == "..") && !p.chars().any(|c| c.is_control() || matches!(c, '\\' | ':'))
}

fn image_ok(i: &str) -> bool {
    i.len() <= 200 && i.starts_with(|c: char| c.is_ascii_alphanumeric()) && i.chars().all(|c| c.is_ascii_alphanumeric() || "._-/:@".contains(c))
}

pub(super) fn parse(a: &Value) -> Result<App, String> {
    let s = |k: &str| a[k].as_str().unwrap_or_default().trim().to_string();
    let (build, image, result) = (s("build"), s("image"), s("hasil"));
    if build.is_empty() || build.len() > 2000 {
        return Err("build wajib: perintah yang membangun app untuk Linux".into());
    }
    if !image_ok(&image) {
        return Err("image wajib: image Docker untuk build, mis. rust:1-bookworm".into());
    }
    let program = if s("program").is_empty() { result.clone() } else { s("program") };
    if !path_ok(&result) || !path_ok(&program) || !(program == result || program.starts_with(&format!("{result}/"))) {
        return Err("hasil: file atau folder hasil build, relatif ke folder kode; program: file di dalamnya".into());
    }
    let args = a["argumen"].as_array().into_iter().flatten().filter_map(Value::as_str).map(String::from).collect();
    Ok(App { build, image, result, program, args })
}

fn builder(vm: &str) -> String {
    vm.replacen("jarwo-qa-", "jarwo-qabuild-", 1)
}

/// The `docker run` arguments of the build container. Its label is not the
/// VMs', so it is never listed as one.
pub(super) fn build_args(vm: &str, volume: &str, image: &str) -> Vec<String> {
    let (name, mount) = (builder(vm), format!("{volume}:/work"));
    ["run", "-d", "--rm", "--name", &name, "--label", "jarwo.qabuild=1", "--security-opt", "no-new-privileges", "--pids-limit", "4096", "--cpus=4",
        "-v", &mount, "-e", "CARGO_HOME=/work/cargo", "-e", "npm_config_cache=/work/npm", "--entrypoint", "sleep", image, "7200"]
        .iter().map(|s| s.to_string()).collect()
}

/// A desktop app is open there, over the browser.
pub(super) fn shown(vm: &str) -> bool {
    JOBS.lock().unwrap().as_ref().and_then(|jobs| jobs.get(vm)).is_some_and(|job| matches!(job.result, Some(Ok(()))))
}

/// Forgets a VM's app and stops its build.
pub(super) fn forget(vm: &str) {
    let lock = vm_lock(vm);
    // Waits for a build changing the VM now; after this none starts.
    let removed = {
        let _held = lock.lock().unwrap_or_else(|e| e.into_inner());
        JOBS.lock().unwrap().as_mut().and_then(|j| j.remove(vm))
    };
    if let Some(job) = removed.filter(|_| ours(vm)) {
        let _ = docker(&["rm", "-f", &builder(&format!("{vm}-{}", job.receipt.invocation_id))], 30);
    }
}

const REPLACED: &str = "Sesi atau build QA sudah berubah.";

/// Polling stays pinned to the invocation seen at entry, even if the VM name is reused.
pub(super) fn call(vm: &str, session: &str, here: &Path, a: &Value) -> Result<Option<String>, String> {
    let app = a["build"].as_str().filter(|b| !b.trim().is_empty()).map(|_| parse(a)).transpose()?;
    let id = {
        let mut jobs = JOBS.lock().unwrap();
        let jobs = jobs.get_or_insert_with(HashMap::new);
        if jobs.get(vm).is_some_and(|job| job.session != session) { return Err(REPLACED.into()); }
        if let Some(app) = app.filter(|_| !jobs.get(vm).is_some_and(|j| j.result.is_none())) {
            let mut receipt = BuildReceipt::new(&app);
            jobs.insert(vm.to_string(), Job {
                session: session.into(), since: Instant::now(), receipt: receipt.clone(), result: None,
            });
            let (name, here) = (vm.to_string(), here.to_path_buf());
            std::thread::Builder::new().name("qa-app".into()).spawn(move || {
                let key = format!("{name}-{}", receipt.invocation_id);
                let done = make(&name, &key, &here, &app, &mut receipt);
                receipt.finished_ms = Some(crate::helpers::time::now_ms());
                let _ = docker(&["rm", "-f", &builder(&key)], 60);
                if let Some(job) = JOBS.lock().unwrap().as_mut().and_then(|j| j.get_mut(&name)) {
                    if job.receipt.invocation_id == receipt.invocation_id {
                        job.receipt = receipt;
                        job.result = Some(done);
                    }
                }
            }).map_err(|e| {
                jobs.remove(vm);
                e.to_string()
            })?;
        }
        jobs.get(vm).ok_or("Belum ada app di VM ini: isi build, image dan hasil.")?.receipt.invocation_id.clone()
    };
    let until = Instant::now() + WAIT;
    loop {
        {
            let jobs = JOBS.lock().unwrap();
            let job = jobs.as_ref().and_then(|j| j.get(vm))
                .filter(|j| j.receipt.invocation_id == id).ok_or(REPLACED)?;
            if let Some(done) = &job.result {
                return done.clone().map(|()| Some("app terbuka di VM".into()));
            }
        }
        if Instant::now() >= until { return Ok(None); }
        std::thread::sleep(Duration::from_millis(300));
    }
}

fn make(vm: &str, key: &str, here: &Path, app: &App, receipt: &mut BuildReceipt) -> Result<(), String> {
    let tmp = std::env::temp_dir().join(builder(key));
    std::fs::create_dir(&tmp).map_err(|e| e.to_string())?;
    let done = build(vm, key, here, app, &tmp, receipt).and_then(|()| open(vm, app, &tmp, &receipt.invocation_id));
    let _ = std::fs::remove_dir_all(&tmp);
    done
}

/// The code as git sees it (changes not committed too), as one tar.
fn pack(here: &Path, tmp: &Path) -> Result<(), String> {
    let listed = crate::domains::workspace::worktrees::git(here, &["ls-files", "-z", "--cached", "--others", "--exclude-standard"], 60)?;
    // Deleted but not committed yet: listed, not there.
    let files: Vec<&str> = listed.split('\0').filter(|f| !f.is_empty() && here.join(f).is_file()).collect();
    std::fs::write(tmp.join("files"), files.join("\0")).map_err(|e| e.to_string())?;
    // Windows' own tar: Git's reads "C:" as another computer.
    let tar = if cfg!(windows) { format!("{}\\System32\\tar.exe", std::env::var("SystemRoot").unwrap_or_else(|_| "C:\\Windows".into())) } else { "tar".into() };
    let mut cmd = Command::new(tar);
    cmd.current_dir(here).arg("-cf").arg(tmp.join("src.tar")).args(["--null", "-T"]).arg(tmp.join("files")).stdin(Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }
    let out = cmd.output().map_err(|e| format!("tar: {e}"))?;
    if out.status.success() { Ok(()) } else { Err(format!("tar: {}", String::from_utf8_lossy(&out.stderr).trim())) }
}

/// Builds in the container; the result is in `tmp`/app.tar.
fn build(vm: &str, key: &str, here: &Path, app: &App, tmp: &Path, receipt: &mut BuildReceipt) -> Result<(), String> {
    pack(here, tmp)?;
    receipt.source_sha256 = digest_archive(&tmp.join("src.tar"));
    if !active(vm, &receipt.invocation_id) { return Err(REPLACED.into()); }
    let b = builder(key);
    // One folder, one volume: two builds of the same folder never run together (one VM per card, one QA folder).
    let volume = super::vm::name_for(here, "", "build");
    let run = build_args(key, &volume, &app.image);
    text(&run.iter().map(String::as_str).collect::<Vec<_>>(), 30 * 60).map_err(|e| format!("Container build tidak bisa dijalankan: {e}"))?;
    if !active(vm, &receipt.invocation_id) { return Err(REPLACED.into()); }
    docker(&["cp", &tmp.join("src.tar").to_string_lossy(), &format!("{b}:/tmp/src.tar")], 300)?;
    // Last build's code goes, what it built stays.
    docker(&["exec", &b, "sh", "-c", "mkdir -p /work/src && cd /work/src && find . -mindepth 1 -maxdepth 1 ! -name target ! -name node_modules -exec rm -rf {} + && tar xf /tmp/src.tar"], 300)?;
    // The outer shell owns stdout. A Docker error must never look like a test exit.
    let script = r#"exec 3>/tmp/build.log || exit 1; sh -c "$1" >&3 2>&1 3>&-; code=$?; printf 'exit=%d' "$code"; exit "$code""#;
    receipt.command_started_ms = Some(crate::helpers::time::now_ms());
    let ran = super::docker::output(&["exec", "-w", "/work/src", &b, "sh", "-c", script, "build", &app.build], BUILD_SECS);
    receipt.command_finished_ms = Some(crate::helpers::time::now_ms());
    let (status, out, err) = ran?;
    receipt.docker_exit = status.code();
    let exit = parse_exit(&out, status.code()).map_err(|why| {
        if err.trim().is_empty() { why } else { super::docker::plain(&err) }
    })?;
    receipt.exit = Some(exit);
    if exit != 0 {
        let e = format!("exit {exit}");
        let log = text(&["exec", &b, "tail", "-c", "3000", "/tmp/build.log"], 30).unwrap_or_default();
        return Err(format!("Build gagal: {}", if log.is_empty() { e } else { log }));
    }
    docker(&["exec", "-w", "/work/src", &b, "tar", "cf", "/tmp/app.tar", "--", &app.result], 300).map_err(|e| format!("Hasil build {} tidak ada: {e}", app.result))?;
    docker(&["cp", &format!("{b}:/tmp/app.tar"), &tmp.join("app.tar").to_string_lossy()], 300)?;
    receipt.artifact_sha256 = digest_archive(&tmp.join("app.tar"));
    Ok(())
}

/// Copies the app into the VM and opens it, closing the one opened before.
fn open(vm: &str, app: &App, tmp: &Path, id: &str) -> Result<(), String> {
    if !ours(vm) {
        return Err("nama VM tidak dikenal".into());
    }
    {
        // Still this VM's job, checked and acted on under the lock forget takes.
        let lock = vm_lock(vm);
        let _held = lock.lock().unwrap_or_else(|e| e.into_inner());
        if !active(vm, id) { return Err(REPLACED.into()); }
        docker(&["cp", &tmp.join("app.tar").to_string_lossy(), &format!("{vm}:/tmp/app.tar")], 300)?;
        exec(vm, &["sh", "-c", "[ -f app.pid ] && kill $(cat app.pid) 2>/dev/null; rm -rf app app.exit && mkdir app && tar xf /tmp/app.tar -C app"])?;
        let program = format!("./{}", app.program);
        let mut run = vec!["exec", "-d", "-w", "/home/qa/app", vm, "sh", "-c", "\"$@\" >../app.log 2>&1 & echo $! >../app.pid; wait $!; echo $? >../app.exit", "app", &program];
        run.extend(app.args.iter().map(String::as_str));
        docker(&run, 30)?;
    }
    std::thread::sleep(Duration::from_secs(5));
    // A missing exit file alone says nothing about Docker availability or liveness.
    let probe = r#"if test -s app.exit; then printf 'exit='; cat app.exit; else
        pid=$(cat app.pid) || exit 1
        case "$pid" in ''|0*|*[!0-9]*) exit 1;; esac
        kill -0 "$pid" && printf running
    fi"#;
    if let Some(code) = launch_status(exec(vm, &["sh", "-c", probe]))? {
        let log = exec(vm, &["tail", "-c", "3000", "app.log"]).unwrap_or_default();
        return Err(format!("App langsung tertutup (kode {code}): {}", String::from_utf8_lossy(&log).trim()));
    }
    Ok(())
}

fn launch_status(probe: Result<Vec<u8>, String>) -> Result<Option<u8>, String> {
    let bytes = probe?;
    if bytes == b"running" { return Ok(None); }
    std::str::from_utf8(&bytes).ok().and_then(|s| s.trim_end().strip_prefix("exit="))
        .and_then(|s| s.parse().ok()).map(Some).ok_or_else(|| "Status app tidak tersedia.".into())
}

#[test]
fn desktop_requires_positive_liveness() {
    assert_eq!(launch_status(Ok(b"running".to_vec())), Ok(None));
    assert_eq!(launch_status(Ok(b"exit=0\n".to_vec())), Ok(Some(0)));
    assert_eq!(launch_status(Ok(b"exit=7".to_vec())), Ok(Some(7)));
    assert!(launch_status(Ok(Vec::new())).is_err());
    assert!(launch_status(Ok(b"running?".to_vec())).is_err());
    assert!(launch_status(Err("Docker unavailable".into())).is_err());
}

#[test]
fn another_tester_cannot_inherit_an_old_build() {
    let vm = "fixture-reused-name";
    with_failed_job("first", vm, || {
        assert!(build_observation(vm, "second").is_none());
        assert_eq!(call(vm, "second", Path::new("."), &json!({})), Err(REPLACED.into()));
        let id = build_observation(vm, "first").unwrap()["receipt"]["invocation_id"].clone();
        assert_eq!(call(vm, "first", Path::new("."), &json!({})), Err("failed".into()));
        assert_eq!(build_observation(vm, "first").unwrap()["receipt"]["invocation_id"], id);
    });
    assert!(build_observation(vm, "first").is_none());
}

#[test]
fn teardown_waits_for_an_open_in_flight_and_none_starts_after() {
    let vm = "fixture-teardown-race";
    let receipt = BuildReceipt::new(&parse(&json!({"build":"true","image":"test","hasil":"dist"})).unwrap());
    let id = receipt.invocation_id.clone();
    JOBS.lock().unwrap().get_or_insert_with(HashMap::new)
        .insert(vm.into(), Job { session: "tester".into(), since: Instant::now(), receipt, result: None });
    let lock = vm_lock(vm);
    let held = lock.lock().unwrap(); // a build opening the app now
    let teardown = std::thread::spawn(move || forget(vm));
    std::thread::sleep(Duration::from_millis(200));
    assert!(!teardown.is_finished() && active(vm, &id), "teardown went ahead of the open");
    drop(held);
    teardown.join().unwrap();
    assert!(!active(vm, &id));
}

/// The reply while it still builds.
pub(super) fn waiting(vm: &str) -> Value {
    let mins = match JOBS.lock().unwrap().as_ref().and_then(|j| j.get(vm)) {
        Some(job) if job.result.is_none() => job.since.elapsed().as_secs() / 60,
        _ => 0,
    };
    json!({ "ok": true, "text": format!("App masih dibangun ({mins} menit; build pertama bisa lama). Panggil qa_app lagi tanpa build untuk menunggu.") })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_tester_says_what_to_build_and_open() {
        let app = parse(&json!({ "build": "cargo build --release -p studio", "image": "rust:1-bookworm", "hasil": "target/release/studio" })).unwrap();
        assert_eq!((app.program.as_str(), app.args.len()), ("target/release/studio", 0));
        assert!(parse(&json!({ "build": "x", "image": "node:22", "hasil": "dist", "program": "dist/app", "argumen": ["--no-sandbox"] })).is_ok());
    }

    #[test]
    fn nothing_outside_the_code_folder_and_no_docker_flags() {
        let bad = |image: &str, result: &str, program: &str| parse(&json!({ "build": "x", "image": image, "hasil": result, "program": program })).is_err();
        for path in ["/etc/passwd", "../other", "target/../../x", "-C", "C:/Users", ""] {
            assert!(bad("rust:1", path, ""), "{path}");
        }
        assert!(bad("--privileged", "app", "") && bad("rust -v /:/pc", "app", ""));
        assert!(bad("rust:1", "dist", "other/app"));
    }

    #[test]
    fn the_build_is_apart_from_the_pc() {
        let a = build_args("jarwo-qa-1-iss-007", "jarwo-qa-2-build", "rust:1").join(" ");
        assert!(a.contains("-v jarwo-qa-2-build:/work") && a.matches("-v ").count() == 1, "{a}");
        assert!(!a.contains("--privileged") && !a.contains("jarwo.qa=1") && a.contains("--name jarwo-qabuild-1-iss-007"));
    }

    /// Needs Docker: `QA_APP_DIR=<RobotStudio folder> cargo test real_desktop -- --ignored --nocapture`
    #[test]
    #[ignore]
    fn real_desktop_app_opens_in_a_vm() {
        let here = std::path::PathBuf::from(std::env::var("QA_APP_DIR").unwrap());
        let vm = "jarwo-qa-test-app";
        while let Err(e) = super::super::ready() {
            assert!(e.contains("Menyiapkan"), "{e}");
            std::thread::sleep(Duration::from_secs(3));
        }
        super::super::start(vm, &super::super::VmSpec { ram_gb: 2, cpus: 1, disk_gb: 10, screen: "1280x800".into(), url: "about:blank".into() }).unwrap();
        let mut a = json!({ "build": "cargo build --release -p studio --locked", "image": "rust:1-bookworm", "hasil": "target/release/studio" });
        let done = loop {
            match call(vm, "", &here, &a) {
                Ok(None) => a = json!({}),
                other => break other,
            }
        };
        println!("{done:?}");
        std::thread::sleep(Duration::from_secs(5));
        std::fs::write(std::env::temp_dir().join("qa-app.png"), exec(vm, &["import", "-window", "root", "png:-"]).unwrap()).unwrap();
        super::super::stop(vm, None);
        done.unwrap();
    }
}
