use super::*;

/// The engine the live tests use, installed there once by `installs_from_the_lock_file`:
/// JARWO_HYPERFRAMES_DIR=<empty folder> cargo test hyperframes_live -- --ignored --test-threads=1
pub(in crate::domains::production) fn live() -> Engine {
    Engine { dir: std::env::var_os("JARWO_HYPERFRAMES_DIR").expect("JARWO_HYPERFRAMES_DIR").into() }
}

#[test]
fn the_version_is_the_one_in_the_lock_file() {
    let (package, lock): (Value, Value) = (serde_json::from_str(PACKAGE).unwrap(), serde_json::from_str(LOCK).unwrap());
    assert_eq!(package["dependencies"]["hyperframes"], VERSION);
    assert_eq!(lock["packages"]["node_modules/hyperframes"]["version"], VERSION);
    for (name, p) in lock["packages"].as_object().unwrap().iter().filter(|(name, _)| !name.is_empty()) {
        assert!(p["resolved"].as_str().is_some_and(|u| u.starts_with("https://registry.npmjs.org/")) && p["integrity"].is_string(), "{name}");
    }
}

#[test]
fn not_installed_is_said_and_renders_nothing() {
    let engine = Engine { dir: std::env::temp_dir().join("jt-no-hyperframes") };
    assert!(!engine.status().installed && !engine.status().problem.is_empty());
    let here = std::env::temp_dir();
    assert!(engine.render(&Job { composition: &here, out: &here.join("x.mp4"), fps: 30, draft: true }, &AtomicBool::new(false)).is_err());
}

#[test]
fn what_a_page_tried_is_said_in_plain_words() {
    let line = |l: &str| refused(&["[INFO] ok".to_string(), l.to_string()]);
    assert!(line("[WARN] ok").is_none());
    assert!(line(r#"[WARN] [Render] Media "g" source is missing: it is outside the project folder {"src":"../../a.png"}"#).unwrap().ends_with("../../a.png"));
    assert!(line("[jarwo] refused cdn.example").unwrap().contains("(cdn.example)"));
    assert!(line("[jarwo] refused fonts.googleapis.com").is_none(), "asked first, for bundled fonts too");
    assert!(line(r"[WARN] [Compiler] No deterministic font mapping for: Caveat\x0a  Mapped fonts: inter").unwrap().starts_with("Huruf Caveat tidak ada di PC ini"));
    assert!(line("[CaptureProxy:REFUSED] class=private").is_some());
}

#[test]
fn a_path_with_spaces_stays_one_option() {
    assert_eq!(file_url(Path::new(r"C:\Users\a b\guard.mjs")), "file:///C:/Users/a%20b/guard.mjs");
}

#[test]
#[ignore = "downloads HyperFrames and its browser (about 400 MB)"]
fn hyperframes_live_0_installs_from_the_lock_file() {
    let engine = live();
    if !engine.installed() { engine.fetch().unwrap(); }
    assert_eq!(engine.status().problem, "");
    // The commands this module builds on answer as it expects.
    assert_eq!(engine.doctor().unwrap()["renderReady"], true);
    let help = engine.run(&["render", "--help"], &engine.dir, false, Duration::from_secs(60), &AtomicBool::new(false)).unwrap().out;
    for option in ["--output", "--fps", "--quality", "--workers", "--format", "--sdr", "--json", "--strict", "--no-best-effort", "--refuse-outside-files", "draft", "delivery"] {
        assert!(help.contains(option), "{option}");
    }
}
