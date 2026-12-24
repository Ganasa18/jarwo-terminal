//! A QA VM: one Docker container per run, from the QA desktop image, apart
//! from the owner's PC. Nothing of the PC is mounted, it runs as its own
//! user without Linux capabilities, its RAM, CPUs and disk are capped, and it
//! reaches the PC only as host.docker.internal (the app under test). The live
//! view (noVNC) is published on 127.0.0.1 only.

use std::path::Path;
use std::sync::Mutex;
use std::time::{Duration, Instant};

use serde_json::{json, Value};

use super::docker::{docker, text};
use super::image::{self, IMAGE};

/// Every QA container carries this label: listed, and cleaned up, by it.
pub const LABEL: &str = "jarwo.qa=1";
const PREFIX: &str = "jarwo-qa-";
/// The live view's port inside the VM.
const VIEW: &str = "6080/tcp";

/// A VM's size and what it opens first.
#[derive(Clone, Debug, PartialEq)]
pub struct VmSpec {
    pub ram_gb: u32,
    pub cpus: u32,
    pub disk_gb: u32,
    /// "1280x800"
    pub screen: String,
    pub url: String,
}

/// Docker answers (checked at most every few seconds: the queue asks each tick).
static UP: Mutex<Option<(Instant, Result<(), String>)>> = Mutex::new(None);

fn docker_up() -> Result<(), String> {
    let mut up = UP.lock().unwrap();
    if let Some((at, r)) = &*up {
        if at.elapsed() < Duration::from_secs(10) {
            return r.clone();
        }
    }
    let r = text(&["version", "--format", "{{.Server.Version}}"], 15).map(|_| ());
    *up = Some((Instant::now(), r.clone()));
    r
}

/// A VM can start: Docker runs and the image is built (a build is started when it is missing).
pub fn ready() -> Result<(), String> {
    docker_up()?;
    image::ensure()
}

/// Docker's and the image's state, for the QA page.
pub fn status() -> Value {
    match docker_up() {
        Ok(()) => json!({ "docker": "jalan", "image": image::state() }),
        Err(e) => json!({ "docker": e, "image": "belum" }),
    }
}

/// The container name for a card's run: the workspace, the blueprint and the card.
pub fn name_for(root: &Path, blueprint: &str, card: &str) -> String {
    let mut hash: u32 = 2166136261;
    for b in root.to_string_lossy().bytes().chain(blueprint.bytes()) {
        hash = (hash ^ u32::from(b)).wrapping_mul(16777619);
    }
    format!("{PREFIX}{hash:08x}-{}", slug(card))
}

pub(super) fn slug(s: &str) -> String {
    let s: String = s.to_lowercase().chars().map(|c| if c.is_ascii_alphanumeric() { c } else { '-' }).collect();
    s.trim_matches('-').chars().take(40).collect()
}

/// Only our own containers are touched.
pub(super) fn ours(name: &str) -> bool {
    name.starts_with(PREFIX) && name.len() > PREFIX.len() && name.chars().all(|c| c.is_ascii_alphanumeric() || c == '-')
}

/// The `docker run` arguments for a VM (without the image).
pub(super) fn run_args(name: &str, spec: &VmSpec, disk: bool) -> Vec<String> {
    let mut a: Vec<String> = [
        "run", "-d", "--name", name, "--label", LABEL, "--hostname", "qa-vm",
        "--cap-drop", "ALL", "--security-opt", "no-new-privileges", "--pids-limit", "1024", "--shm-size", "512m",
        "--add-host", "host.docker.internal:host-gateway", "-p", "127.0.0.1::6080",
    ].iter().map(|s| s.to_string()).collect();
    a.extend([format!("--memory={}g", spec.ram_gb), format!("--memory-swap={}g", spec.ram_gb), format!("--cpus={}", spec.cpus)]);
    if disk {
        a.extend(["--storage-opt".into(), format!("size={}G", spec.disk_gb)]);
    }
    a.extend(["-e".into(), format!("SCREEN={}", spec.screen), "-e".into(), format!("START_URL={}", spec.url)]);
    a
}

pub(super) fn capture(name: &str) -> Result<Vec<u8>, String> {
    let png = exec(name, &["import", "-window", "root", "-strip", "png:-"])?;
    if !png.starts_with(b"\x89PNG\r\n\x1a\n") || !png.ends_with(b"IEND\xaeB`\x82") {
        return Err("Tangkapan layar VM kosong atau tidak lengkap.".into());
    }
    Ok(png)
}

/// Starts a VM and waits until its screen answers.
pub fn start(name: &str, spec: &VmSpec) -> Result<(), String> {
    if !ours(name) {
        return Err("nama VM tidak dikenal".into());
    }
    let _ = docker(&["rm", "-f", name], 30);
    let run = |disk: bool| {
        let mut args = run_args(name, spec, disk);
        args.push(IMAGE.into());
        let refs: Vec<&str> = args.iter().map(String::as_str).collect();
        text(&refs, 120)
    };
    // A disk cap needs overlay on xfs; Docker Desktop has none, so the VM runs without it.
    if let Err(e) = run(true) {
        if !e.contains("storage-opt") && !e.contains("storage driver") {
            return Err(e);
        }
        let _ = docker(&["rm", "-f", name], 30);
        run(false)?;
    }
    for _ in 0..40 {
        if exec(name, &["xdotool", "getdisplaygeometry"]).is_ok() {
            return capture(name).map(|_| ()).map_err(|why| {
                let _ = docker(&["rm", "-f", name], 30);
                format!("Display aktif tetapi tangkapan layar gagal: {why}")
            });
        }
        std::thread::sleep(Duration::from_millis(300));
    }
    let _ = docker(&["rm", "-f", name], 30);
    Err("Layar VM tidak siap dalam 12 detik.".into())
}

/// Stops a VM. With `save`, its recording is copied there first. True when it was saved.
pub fn stop(name: &str, save: Option<&Path>) -> bool {
    if !ours(name) {
        return false;
    }
    // The app's build first: an open in flight finishes and none starts after,
    // before the name is free for the next VM.
    super::app::forget(name);
    let mut saved = false;
    if let Some(to) = save {
        // ffmpeg ends its file on SIGINT; the fragments are playable even when it does not.
        let _ = exec(name, &["pkill", "-INT", "ffmpeg"]);
        std::thread::sleep(Duration::from_millis(800));
        if let Some(dir) = to.parent() {
            let _ = std::fs::create_dir_all(dir);
        }
        let from = format!("{name}:/home/qa/rec/run.mp4");
        saved = docker(&["cp", &from, &to.to_string_lossy()], 120).is_ok() && to.exists();
    }
    if let Some(to) = save.filter(|_| saved) {
        super::page::save(name, to);
    }
    let _ = docker(&["rm", "-f", name], 30);
    super::tool::unbind_vm(name);
    saved
}

/// Runs a program in the VM as its user.
pub(super) fn exec(name: &str, args: &[&str]) -> Result<Vec<u8>, String> {
    if !ours(name) {
        return Err("nama VM tidak dikenal".into());
    }
    let mut all = vec!["exec", name];
    all.extend_from_slice(args);
    docker(&all, 30)
}

/// The live view in a browser: noVNC on the published port. `control`: the owner may click.
pub fn live_url(name: &str, control: bool) -> Option<String> {
    let port = text(&["port", name, VIEW], 10).ok()?;
    let port = port.lines().find(|l| l.starts_with("127.0.0.1:"))?.rsplit(':').next()?.trim().to_string();
    Some(format!("http://127.0.0.1:{port}/vnc.html?autoconnect=1&reconnect=1&resize=scale&view_only={}", if control { 0 } else { 1 }))
}

/// The running QA VMs: name, how long, its size.
pub fn list() -> Vec<Value> {
    let format = "{{.Names}}\t{{.RunningFor}}\t{{.Status}}";
    let Ok(out) = text(&["ps", "--filter", &format!("label={LABEL}"), "--format", format], 15) else { return Vec::new() };
    out.lines()
        .filter_map(|l| {
            let mut f = l.split('\t');
            let name = f.next()?.trim().to_string();
            Some(json!({ "name": name, "since": f.next().unwrap_or_default(), "status": f.next().unwrap_or_default() }))
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn spec() -> VmSpec {
        VmSpec { ram_gb: 4, cpus: 2, disk_gb: 10, screen: "1280x800".into(), url: "http://host.docker.internal:3000".into() }
    }

    #[test]
    fn a_vm_is_capped_and_apart_from_the_pc() {
        let a = run_args("jarwo-qa-1-iss-007", &spec(), true).join(" ");
        for part in ["--memory=4g", "--memory-swap=4g", "--cpus=2", "size=10G", "--cap-drop ALL", "no-new-privileges", "127.0.0.1::6080", "--label jarwo.qa=1"] {
            assert!(a.contains(part), "{part} in {a}");
        }
        // Nothing of the PC is mounted, and nothing listens beyond this PC.
        assert!(!a.contains("-v ") && !a.contains("--mount") && !a.contains("--privileged") && !a.contains("0.0.0.0"));
        assert!(!run_args("jarwo-qa-1-x", &spec(), false).join(" ").contains("storage-opt"));
    }

    #[test]
    fn only_our_containers_are_touched() {
        let n = name_for(Path::new("D:/Dev/my-app"), "OfficeHub", "ISS-007");
        assert!(ours(&n) && n.ends_with("-iss-007"), "{n}");
        assert_ne!(n, name_for(Path::new("D:/Dev/other"), "OfficeHub", "ISS-007"));
        assert!(!ours("postgres") && !ours("jarwo-qa-") && !ours("jarwo-qa-x;rm -rf"));
    }

    /// Needs Docker and the QA image: `cargo test a_started_vm_gives_a_whole_screenshot -- --ignored`
    #[test]
    #[ignore]
    fn a_started_vm_gives_a_whole_screenshot() {
        let vm = "jarwo-qa-test-capture";
        ready().unwrap();
        let started = start(vm, &VmSpec { url: "about:blank".into(), ..spec() });
        let shot = capture(vm);
        stop(vm, None);
        started.unwrap();
        // capture() already checks the PNG's start and end; a blank screen is a tiny PNG.
        shot.unwrap();
    }
}
