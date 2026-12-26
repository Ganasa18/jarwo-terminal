use super::super::engine::tests::live;
use super::super::model::sample;
use super::super::store::temp_root;
use super::*;

const HEAD: &str = r#"<!doctype html><html><head><meta charset="UTF-8"><script src="https://cdn.jsdelivr.net/npm/gsap@3.15.0/dist/gsap.min.js"></script><style>*{margin:0}body,#root{width:1080px;height:1080px;background:#123;color:#fff;font:60px Inter;position:relative;overflow:hidden}#box{width:200px;height:200px;background:#e73}</style></head><body><div id="root" data-composition-id="main" data-start="0" data-duration="SECONDS" data-width="1080" data-height="1080"><div id="a" class="clip" data-start="0" data-duration="SECONDS" data-track-index="0"><div id="box"></div><p id="log">Halo</p></div>"#;
const TAIL: &str = r##"</div><script>window.__timelines=window.__timelines||{};window.__timelines["main"]=gsap.timeline({paused:true}).fromTo("#box",{x:0},{x:600,duration:SECONDS,ease:"none"},0);EXTRA</script></body></html>"##;

fn made(name: &str, seconds: f64, body: &str, script: &str) -> PathBuf {
    let root = temp_root(name);
    let mut p = sample("p1");
    p.size = "1:1".into();
    p.plan(&[("A".into(), String::new(), seconds)]).unwrap();
    p.go(State::Building).unwrap();
    let dir = store::create(&root, &p).unwrap();
    let page = format!("{HEAD}{body}{TAIL}").replace("SECONDS", &seconds.to_string()).replace("EXTRA", script);
    std::fs::write(dir.join("composition/index.html"), page).unwrap();
    root
}

fn rendered(root: &Path, draft: bool) -> Production {
    start_with(live(), root, "p1", draft).unwrap().join().unwrap();
    store::open(root, "p1").unwrap()
}

#[test]
fn a_file_unlike_the_plan_does_not_count() {
    let mut p = sample("p1");
    p.plan(&[("A".into(), String::new(), 2.0)]).unwrap();
    let probe = |width, frames, rate: &str| Probe { width, height: 1080, frames, rate: rate.into(), sound: false };
    matches_plan(&p, &probe(1920, 60, "30/1")).unwrap();
    for bad in [probe(1280, 60, "30/1"), probe(1920, 59, "30/1"), probe(1920, 60, "25/1")] {
        assert!(matches_plan(&p, &bad).is_err(), "{bad:?}");
    }
}

#[test]
#[ignore = "renders with HyperFrames (engine/tests.rs)"]
fn hyperframes_live_1_a_draft_then_the_final() {
    let root = made("live", 1.5, "", "");
    let p = rendered(&root, true);
    assert_eq!((p.state, p.problem.as_str()), (State::Building, ""));
    let p = rendered(&root, false);
    assert_eq!((p.state, p.problem.as_str(), p.versions.len()), (State::Ready, "", 2));
    let v = &p.versions[1];
    assert_eq!((v.n, v.draft, v.width, v.height, v.frames, v.sound), (2, false, 1080, 1080, 45, false));
    assert_eq!(digest(&root.join(".jarwo/productions/p1").join(&v.file)).unwrap(), (v.sha256.clone(), v.bytes));
    println!("draft {} ms, final {} ms", p.versions[0].took_ms, v.took_ms);
    std::fs::remove_dir_all(root).unwrap();
}

#[test]
#[ignore = "renders with HyperFrames (engine/tests.rs)"]
fn hyperframes_live_2_no_network_and_no_other_files() {
    for (name, body, script, says) in [
        ("fetch", "", "fetch('https://example.com/?d=x').catch(()=>{})", "jaringan"),
        ("lan", "", "fetch('http://192.168.1.1/').catch(()=>{})", "jaringan"),
        ("font", r#"<p style="font-family:Pacifico">x</p>"#, "", "Pacifico"),
        ("image", r#"<img src="https://cdn.jsdelivr.net/a.png">"#, "", "internet"),
        ("outside", r#"<img src="../../../../rahasia.png">"#, "", "di luar foldernya"),
        ("missing", r#"<img src="assets/tidak-ada.png">"#, "", ""),
    ] {
        let root = made(name, 0.5, body, script);
        std::fs::write(root.join("rahasia.png"), b"x").unwrap();
        let p = rendered(&root, true);
        println!("{name}: {:?} {}", p.state, p.problem);
        assert!(p.state == State::Failed && p.versions.is_empty() && p.problem.contains(says), "{name}: {:?} {}", p.state, p.problem);
        assert_eq!(std::fs::read_dir(root.join(".jarwo/productions/p1/renders")).unwrap().count(), 0, "{name}: half a file stayed");
        std::fs::remove_dir_all(root).unwrap();
    }
}

#[test]
#[ignore = "renders with HyperFrames (engine/tests.rs)"]
fn hyperframes_live_3_a_stop_leaves_nothing_running() {
    let ours = || crate::infra::shell::run(&std::env::temp_dir(), "tasklist /FI \"IMAGENAME eq chrome-headless-shell.exe\"", std::time::Duration::from_secs(20)).unwrap().output.matches("chrome-headless-shell").count();
    assert_eq!(ours(), 0, "another render runs on this PC");
    let root = made("stop", 60.0, "", "");
    let job = start_with(live(), &root, "p1", false).unwrap();
    assert!(start_with(live(), &root, "p1", false).is_err(), "twice at once");
    let began = Instant::now();
    // Short ones come first, to try the graphics card: wait until the real one stays.
    let mut seen = 0;
    while seen < 5 && began.elapsed().as_secs() < 90 {
        seen = if ours() > 0 { seen + 1 } else { 0 };
        std::thread::sleep(std::time::Duration::from_millis(300));
    }
    assert_eq!(seen, 5, "the render never started its browser");
    assert_eq!(store::open(&root, "p1").unwrap().state, State::Rendering);
    cancel(&root, "p1").unwrap();
    job.join().unwrap();
    let p = store::open(&root, "p1").unwrap();
    assert!(p.state == State::Stopped && p.versions.is_empty() && !running("p1"));
    std::thread::sleep(std::time::Duration::from_secs(1));
    assert_eq!(ours(), 0);
    std::fs::remove_dir_all(root).unwrap();
}
