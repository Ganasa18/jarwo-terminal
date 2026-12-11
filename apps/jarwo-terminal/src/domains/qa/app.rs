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
use std::sync::Mutex;
use std::time::{Duration, Instant};

use serde_json::{json, Value};

use super::docker::{docker, text};
use super::vm::{exec, ours};

enum Job {
    Running(Instant),
    Done(Result<(), String>),
}

/// The app each VM is getting, by the VM's name.
static JOBS: Mutex<Option<HashMap<String, Job>>> = Mutex::new(None);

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

/// Forgets a VM's app and stops its build.
pub(super) fn forget(vm: &str) {
    if JOBS.lock().unwrap().as_mut().and_then(|j| j.remove(vm)).is_some() {
        let _ = docker(&["rm", "-f", &builder(vm)], 30);
    }
}

/// qa_app: with `build`, builds and opens (unless one is being built); then
/// what came of it. Ok(None): still building.
pub(super) fn call(vm: &str, here: &Path, a: &Value) -> Result<Option<String>, String> {
    if a["build"].as_str().is_some_and(|b| !b.trim().is_empty()) {
        let app = parse(a)?;
        let mut jobs = JOBS.lock().unwrap();
        let jobs = jobs.get_or_insert_with(HashMap::new);
        if !matches!(jobs.get(vm), Some(Job::Running(_))) {
            let at = Instant::now();
            jobs.insert(vm.to_string(), Job::Running(at));
            let (vm, here) = (vm.to_string(), here.to_path_buf());
            std::thread::Builder::new().name("qa-app".into()).spawn(move || {
                let done = make(&vm, &here, &app);
                let _ = docker(&["rm", "-f", &builder(&vm)], 60);
                // Only this run's answer: the VM may have been stopped, or started again, meanwhile.
                if let Some(job) = JOBS.lock().unwrap().as_mut().and_then(|j| j.get_mut(&vm)) {
                    if matches!(job, Job::Running(since) if *since == at) {
                        *job = Job::Done(done);
                    }
                }
            }).map_err(|e| e.to_string())?;
        }
    }
    let until = Instant::now() + WAIT;
    loop {
        match JOBS.lock().unwrap().as_ref().and_then(|j| j.get(vm)) {
            None => return Err("Belum ada app di VM ini: isi build, image dan hasil.".into()),
            Some(Job::Done(Ok(()))) => return Ok(Some("app terbuka di VM".into())),
            Some(Job::Done(Err(e))) => return Err(e.clone()),
            Some(Job::Running(_)) if Instant::now() >= until => return Ok(None),
            Some(Job::Running(_)) => {}
        }
        std::thread::sleep(Duration::from_millis(300));
    }
}

fn make(vm: &str, here: &Path, app: &App) -> Result<(), String> {
    let tmp = std::env::temp_dir().join(builder(vm));
    let _ = std::fs::remove_dir_all(&tmp);
    std::fs::create_dir_all(&tmp).map_err(|e| e.to_string())?;
    let done = build(vm, here, app, &tmp).and_then(|()| open(vm, app, &tmp));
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
fn build(vm: &str, here: &Path, app: &App, tmp: &Path) -> Result<(), String> {
    pack(here, tmp)?;
    let b = builder(vm);
    let _ = docker(&["rm", "-f", &b], 30);
    // One folder, one volume: two builds of the same folder never run together (one VM per card, one QA folder).
    let volume = super::vm::name_for(here, "", "build");
    let run = build_args(vm, &volume, &app.image);
    text(&run.iter().map(String::as_str).collect::<Vec<_>>(), 30 * 60).map_err(|e| format!("Container build tidak bisa dijalankan: {e}"))?;
    docker(&["cp", &tmp.join("src.tar").to_string_lossy(), &format!("{b}:/tmp/src.tar")], 300)?;
    // Last build's code goes, what it built stays.
    docker(&["exec", &b, "sh", "-c", "mkdir -p /work/src && cd /work/src && find . -mindepth 1 -maxdepth 1 ! -name target ! -name node_modules -exec rm -rf {} + && tar xf /tmp/src.tar"], 300)?;
    let ran = docker(&["exec", "-w", "/work/src", &b, "sh", "-c", "exec sh -c \"$1\" >/tmp/build.log 2>&1", "build", &app.build], BUILD_SECS);
    if let Err(e) = ran {
        let log = text(&["exec", &b, "tail", "-c", "3000", "/tmp/build.log"], 30).unwrap_or_default();
        return Err(format!("Build gagal: {}", if log.is_empty() { e } else { log }));
    }
    docker(&["exec", "-w", "/work/src", &b, "tar", "cf", "/tmp/app.tar", "--", &app.result], 300).map_err(|e| format!("Hasil build {} tidak ada: {e}", app.result))?;
    docker(&["cp", &format!("{b}:/tmp/app.tar"), &tmp.join("app.tar").to_string_lossy()], 300).map(|_| ())
}

/// Copies the app into the VM and opens it, closing the one opened before.
fn open(vm: &str, app: &App, tmp: &Path) -> Result<(), String> {
    if !ours(vm) {
        return Err("nama VM tidak dikenal".into());
    }
    docker(&["cp", &tmp.join("app.tar").to_string_lossy(), &format!("{vm}:/tmp/app.tar")], 300)?;
    exec(vm, &["sh", "-c", "[ -f app.pid ] && kill $(cat app.pid) 2>/dev/null; rm -rf app app.exit && mkdir app && tar xf /tmp/app.tar -C app"])?;
    let program = format!("./{}", app.program);
    let mut run = vec!["exec", "-d", "-w", "/home/qa/app", vm, "sh", "-c", "\"$@\" >../app.log 2>&1 & echo $! >../app.pid; wait $!; echo $? >../app.exit", "app", &program];
    run.extend(app.args.iter().map(String::as_str));
    docker(&run, 30)?;
    std::thread::sleep(Duration::from_secs(5));
    // A desktop app that ended right away did not open.
    match exec(vm, &["cat", "app.exit"]) {
        Err(_) => Ok(()),
        Ok(code) => {
            let log = exec(vm, &["tail", "-c", "3000", "app.log"]).unwrap_or_default();
            Err(format!("App langsung tertutup (kode {}): {}", String::from_utf8_lossy(&code).trim(), String::from_utf8_lossy(&log).trim()))
        }
    }
}

/// The reply while it still builds.
pub(super) fn waiting(vm: &str) -> Value {
    let mins = match JOBS.lock().unwrap().as_ref().and_then(|j| j.get(vm)) {
        Some(Job::Running(since)) => since.elapsed().as_secs() / 60,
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
            match call(vm, &here, &a) {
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
