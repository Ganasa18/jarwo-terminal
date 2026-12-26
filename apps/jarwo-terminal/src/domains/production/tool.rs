//! `produksi_video` from the agents' tools (`JarwoFlow`): start a video, plan
//! its scenes, render, look at how it goes. An agent reaches only what its own
//! chat session started, and cannot say yes for the owner.

use std::path::Path;

use serde_json::{json, Value};

use super::abilities::{Allowed, RENDER, SOUND, STYLE, VIDEO};
use super::engine::{topics, Engine};
use super::model::{word, Production, State, RATES, SIZES};
use super::{render, store};
use crate::domains::{design, pipeline, session};
use crate::helpers::time::now_ms;

const RULES: &str = "Write the video in composition/index.html (HyperFrames: HTML with a paused GSAP timeline in window.__timelines[\"main\"]). Every timed element has class=\"clip\", a stable id, data-start and data-duration in seconds, data-track-index; animate a child, not the clip itself. An <audio> needs an id, a <video> is muted unless data-has-audio=\"true\". Everything shown is a function of the timeline: no clock, timer, unseeded random or endless repeat. Files go in composition/assets, copied there (never move or change the owner's originals); a render has no network and reads nothing outside composition/. GSAP comes from the script tag already in the file, fonts are Inter and the others HyperFrames brings, or a file with @font-face. The root's data-duration stays the plan's total.";

pub fn handle(payload: &Value) -> String {
    let done = design::tool::session_root(payload).and_then(|(caller, root)| {
        let agent = session::sessions::get(&caller).map(|s| s.agent).unwrap_or_default();
        run(&caller, &Allowed::of(&agent)?, &root, &payload["arguments"])
    });
    match done {
        Ok(text) => json!({ "ok": true, "text": text }),
        Err(error) => json!({ "ok": false, "error": error }),
    }.to_string()
}

fn run(caller: &str, may: &Allowed, root: &Path, a: &Value) -> Result<String, String> {
    if caller.is_empty() {
        return Err("Produksi video hanya dari sesi chat di Jarwo Terminal.".into());
    }
    let text = |key: &str| a[key].as_str().unwrap_or_default().trim().to_string();
    let aksi = text("aksi");
    // Looking and stopping are always open: an ability is switched off for what it makes.
    if !matches!(aksi.as_str(), "baca" | "batal") {
        may.need(VIDEO)?;
    }
    match aksi.as_str() {
        "mulai" => return begin(caller, may, root, a),
        "panduan" => return guide(&Engine::here(), may, &text("topik")),
        _ => {}
    }
    let id = text("id");
    if id.is_empty() && aksi == "baca" {
        let mine: Vec<String> = store::list(root).iter().filter(|p| p.session == caller).map(|p| format!("{} · {} · {}", p.id, p.title, word(p.state))).collect();
        return Ok(if mine.is_empty() { "No video productions in this chat yet.".into() } else { mine.join("\n") });
    }
    let p = store::open(root, &id)?;
    if p.session != caller {
        return Err("Produksi ini milik sesi lain.".into());
    }
    match aksi.as_str() {
        "baca" => Ok(marked(&id, &describe(root, &p))),
        "rencana" => plan(root, &id, a),
        "bunyi" => sound(&Engine::here(), may, root, &id, &text("nama")),
        "render" => {
            may.need(RENDER)?;
            let draft = match text("mutu").as_str() { "" | "draf" => true, "akhir" => false, _ => return Err("mutu: draf atau akhir".into()) };
            render::start(root, &id, draft)?;
            Ok(marked(&id, "Rendering in the background, usually a few times longer than the video itself. Call aksi baca for how it went; do not start it again meanwhile."))
        }
        "batal" => render::cancel(root, &id).map(|_| "Stopped.".into()),
        _ => Err("aksi: panduan, mulai, rencana, bunyi, render, baca atau batal".into()),
    }
}

/// The window finds the video's card in the chat by this (chat/parts/video-card.ts).
fn marked(id: &str, text: &str) -> String {
    format!("[video:{id}]\n{text}")
}

fn guide(engine: &Engine, may: &Allowed, topic: &str) -> Result<String, String> {
    if let Some(look) = topic.strip_prefix("gaya:") {
        may.need(STYLE)?;
        return engine.look(look);
    }
    if !topic.is_empty() {
        return engine.guide(topic);
    }
    let mut out = vec!["Topics, one per call:".to_string()];
    out.extend(topics().map(|(name, what)| format!("{name}: {what}")));
    if may.has(STYLE) {
        out.push(format!("Ready-made looks (use one only when the owner wants it), topik \"gaya:<name>\": {}", engine.looks().join(", ")));
    }
    if may.has(SOUND) {
        out.push("Sound effects on this PC, free to use: aksi bunyi.".into());
    }
    Ok(out.join("\n"))
}

fn sound(engine: &Engine, may: &Allowed, root: &Path, id: &str, name: &str) -> Result<String, String> {
    may.need(SOUND)?;
    if name.is_empty() {
        let all: Vec<String> = engine.sounds().iter().map(|(name, seconds, what)| format!("{name} ({seconds} s): {what}")).collect();
        return if all.is_empty() { Err("Bunyi ada setelah HyperFrames dipasang (Setelan › HyperFrames).".into()) } else { Ok(all.join("\n")) };
    }
    let file = engine.sound(name, &store::folder(root, id)?.join("composition").join("assets"))?;
    Ok(format!("Copied: use src=\"assets/{file}\" in an <audio> with an id."))
}

fn begin(caller: &str, may: &Allowed, root: &Path, a: &Value) -> Result<String, String> {
    let title: String = a["judul"].as_str().unwrap_or_default().trim().chars().take(80).collect();
    let ask: String = a["permintaan"].as_str().unwrap_or_default().trim().chars().take(4_000).collect();
    if title.is_empty() || ask.is_empty() {
        return Err("judul dan permintaan wajib diisi".into());
    }
    let size = a["ukuran"].as_str().unwrap_or("16:9");
    if !SIZES.iter().any(|(name, ..)| *name == size) {
        return Err(format!("ukuran: {}", SIZES.map(|(name, ..)| name).join(", ")));
    }
    let fps = a["fps"].as_u64().map_or(Some(30), |f| RATES.into_iter().find(|r| u64::from(*r) == f)).ok_or("fps: 24, 25, 30, 50 atau 60")?;
    let now = now_ms();
    let p = Production {
        id: session::launch::new_id(), title, ask, session: caller.into(), state: State::Draft, size: size.into(), fps,
        scenes: Vec::new(), versions: Vec::new(), problem: String::new(), created: now, updated: now,
    };
    let dir = store::create(root, &p)?;
    let engine = Engine::here().status().problem;
    let engine = if engine.is_empty() { String::new() } else { format!("\nIt cannot render yet: {engine} Tell the owner; you can plan and write meanwhile.") };
    let off: String = [(RENDER, "render"), (SOUND, "bunyi"), (STYLE, "ready-made looks")].iter().filter(|(ability, _)| !may.has(ability)).map(|(_, what)| format!("\nSwitched off for you by the owner: {what}.")).collect();
    Ok(marked(&p.id, &format!("id: {}\nfolder: {}\nNext: aksi panduan for how to make a good one, then aksi rencana with the scenes in order. {RULES}{off}{engine}", p.id, slashed(&dir))))
}

fn plan(root: &Path, id: &str, a: &Value) -> Result<String, String> {
    let scenes: Vec<(String, String, f64)> = a["adegan"].as_array().ok_or("adegan harus berupa daftar")?.iter()
        .map(|s| (s["nama"].as_str().unwrap_or_default().chars().take(80).collect(), s["isi"].as_str().unwrap_or_default().chars().take(600).collect(), s["detik"].as_f64().unwrap_or(0.0)))
        .collect();
    // In dark factory the storyboard goes straight on (DEC-008).
    let dark = pipeline::orchestration(root).mode == "dark";
    let p = store::edit(root, id, |p| {
        p.plan(&scenes)?;
        p.go(if dark { State::Building } else { State::Waiting })?;
        Ok(p.clone())
    })?;
    let page = store::folder(root, id)?.join("composition").join("index.html");
    let kept = page.exists();
    if !kept {
        std::fs::write(&page, skeleton(&p)).map_err(|e| e.to_string())?;
    }
    Ok(marked(id, &format!(
        "{}\n{}\n{}",
        describe(root, &p),
        if kept { "composition/index.html was already there: bring its scenes and the root's data-duration in line with this plan." } else { "composition/index.html now holds one empty clip per scene, with the right times: fill them." },
        if dark { "Go on: write the scenes, render mutu draf, look at frames of it, then render mutu akhir." } else { "The owner sees the storyboard in the chat with a button to start, and nobody else can press it. Stop here: a message comes when it is pressed, or says what to change." },
    )))
}

fn describe(root: &Path, p: &Production) -> String {
    let (w, h) = p.pixels();
    let mut out = vec![format!("{} · {} · {} · {w}×{h}, {} fps, {} s ({} frames)", p.id, p.title, word(p.state), p.fps, p.seconds(p.frames()), p.frames())];
    if !p.problem.is_empty() {
        out.push(format!("Problem: {}", p.problem));
    }
    out.extend(p.scenes.iter().enumerate().map(|(i, s)| format!("{}. {} · from {} s for {} s · {}", i + 1, s.name, p.seconds(s.from), p.seconds(s.frames), s.about)));
    let dir = store::folder(root, &p.id).unwrap_or_default();
    out.extend(p.versions.iter().rev().take(3).map(|v| format!("v{} {} · {} · {} frames, {} · rendered in {} s", v.n, if v.draft { "draft" } else { "final" }, slashed(&dir.join(&v.file)), v.frames, if v.sound { "with sound" } else { "no sound" }, v.took_ms / 1000)));
    out.join("\n")
}

/// One clip per scene at its place, so the length is right from the start.
fn skeleton(p: &Production) -> String {
    let (w, h) = p.pixels();
    let clips: String = p.scenes.iter().enumerate().map(|(i, s)| format!(
        "      <section id=\"scene-{n}\" class=\"clip\" data-start=\"{}\" data-duration=\"{}\" data-track-index=\"0\"><div id=\"scene-{n}-body\" class=\"body\"></div></section>\n",
        p.seconds(s.from), p.seconds(s.frames), n = i + 1,
    )).collect();
    format!(r#"<!doctype html>
<html>
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width={w}, height={h}" />
    <script src="https://cdn.jsdelivr.net/npm/gsap@3.15.0/dist/gsap.min.js"></script>
    <style>
      * {{ margin: 0; box-sizing: border-box; }}
      html, body, #root {{ width: {w}px; height: {h}px; overflow: hidden; background: #000; color: #fff; font-family: Inter, sans-serif; }}
      #root {{ position: relative; }}
      .clip, .body {{ position: absolute; inset: 0; }}
    </style>
  </head>
  <body>
    <div id="root" data-composition-id="main" data-start="0" data-duration="{}" data-width="{w}" data-height="{h}">
{clips}    </div>
    <script>
      window.__timelines = window.__timelines || {{}};
      const tl = gsap.timeline({{ paused: true }});
      window.__timelines["main"] = tl;
    </script>
  </body>
</html>
"#, p.seconds(p.frames()))
}

fn slashed(path: &Path) -> String {
    path.to_string_lossy().trim_start_matches(r"\\?\").replace('\\', "/")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_session_reaches_only_its_own_and_cannot_approve() {
        let root = store::temp_root("tool");
        let call = |who: &str, a: Value| run(who, &Allowed::without(&[]), &root, &a);
        assert!(call("", json!({ "aksi": "mulai", "judul": "a", "permintaan": "b" })).is_err());
        assert!(call("t1", json!({ "aksi": "mulai", "judul": "a", "permintaan": "b", "ukuran": "3:2" })).is_err());
        assert!(call("t1", json!({ "aksi": "mulai", "judul": "a", "permintaan": "b", "fps": 29 })).is_err());
        let text = call("t1", json!({ "aksi": "mulai", "judul": "Iklan", "permintaan": "Iklan tumbler", "ukuran": "9:16" })).unwrap();
        let id = text.lines().find_map(|l| l.strip_prefix("id: ")).unwrap().to_string();
        for aksi in ["baca", "rencana", "render", "batal"] {
            assert!(call("t2", json!({ "aksi": aksi, "id": id, "adegan": [{ "nama": "A", "detik": 1 }] })).unwrap_err().contains("sesi lain"), "{aksi}");
        }
        assert!(call("t2", json!({ "aksi": "baca" })).unwrap().starts_with("No video"));
        let plan = call("t1", json!({ "aksi": "rencana", "id": id, "adegan": [{ "nama": "Pembuka", "detik": 1.5 }, { "nama": "Penutup", "detik": 2 }] })).unwrap();
        assert!(plan.contains("Stop here"), "{plan}");
        assert_eq!(store::open(&root, &id).unwrap().state, State::Waiting);
        // Waiting for the yes, it does not render, whatever the engine says.
        assert!(call("t1", json!({ "aksi": "render", "id": id })).is_err());
        let page = std::fs::read_to_string(store::folder(&root, &id).unwrap().join("composition/index.html")).unwrap();
        assert!(page.contains("data-duration=\"3.5\" data-width=\"1080\" data-height=\"1920\"") && page.contains("id=\"scene-2\" class=\"clip\" data-start=\"1.5\" data-duration=\"2\""), "{page}");
        // A plan made anew leaves what the agent wrote.
        std::fs::write(store::folder(&root, &id).unwrap().join("composition/index.html"), "mine").unwrap();
        assert!(call("t1", json!({ "aksi": "rencana", "id": id, "adegan": [{ "nama": "Satu", "detik": 1 }] })).unwrap().contains("already there"));
        assert_eq!(std::fs::read_to_string(store::folder(&root, &id).unwrap().join("composition/index.html")).unwrap(), "mine");
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn what_is_switched_off_is_refused_and_looking_stays_open() {
        let root = store::temp_root("off");
        let call = |off: &[&str], a: Value| run("t1", &Allowed::without(off), &root, &a);
        let begin = json!({ "aksi": "mulai", "judul": "a", "permintaan": "b" });
        assert!(call(&[VIDEO], begin.clone()).unwrap_err().contains("Setelan"));
        let text = call(&[RENDER, STYLE], begin).unwrap();
        assert!(text.starts_with("[video:") && text.contains("by the owner: render") && !text.contains("by the owner: bunyi"), "{text}");
        let id = text.lines().find_map(|l| l.strip_prefix("id: ")).unwrap().to_string();
        assert!(call(&[RENDER], json!({ "aksi": "render", "id": id })).unwrap_err().contains("Render dan periksa"));
        assert!(call(&[SOUND], json!({ "aksi": "bunyi", "id": id })).unwrap_err().contains("suara"));
        assert!(call(&[STYLE], json!({ "aksi": "panduan", "topik": "gaya:capsule" })).unwrap_err().contains("Gaya siap pakai"));
        let topics = |off: &[&str]| call(off, json!({ "aksi": "panduan" })).unwrap();
        assert!(topics(&[]).contains("aksi bunyi") && !topics(&[SOUND, STYLE]).contains("bunyi") && !topics(&[STYLE]).contains("gaya:"));
        assert!(call(&[VIDEO, RENDER], json!({ "aksi": "baca", "id": id })).is_ok() && call(&[VIDEO], json!({ "aksi": "batal", "id": id })).is_ok());
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn dark_factory_goes_straight_on() {
        let root = store::temp_root("dark");
        std::fs::create_dir_all(root.join(".jarwo")).unwrap();
        std::fs::write(root.join(".jarwo/orchestration.json"), r#"{"mode":"dark"}"#).unwrap();
        let text = run("t1", &Allowed::without(&[]), &root, &json!({ "aksi": "mulai", "judul": "a", "permintaan": "b" })).unwrap();
        let id = text.lines().find_map(|l| l.strip_prefix("id: ")).unwrap().to_string();
        run("t1", &Allowed::without(&[]), &root, &json!({ "aksi": "rencana", "id": id, "adegan": [{ "nama": "A", "detik": 1 }] })).unwrap();
        assert_eq!(store::open(&root, &id).unwrap().state, State::Building);
        std::fs::remove_dir_all(root).unwrap();
    }

    /// A whole video the way an agent makes one, kept in JARWO_UJI_DIR for the owner to watch.
    #[test]
    #[ignore = "renders with HyperFrames (engine/tests.rs)"]
    fn hyperframes_live_4_a_video_from_the_request_to_the_file() {
        let root = store::temp_root("whole");
        std::fs::create_dir_all(root.join(".jarwo")).unwrap();
        std::fs::write(root.join(".jarwo/orchestration.json"), r#"{"mode":"dark"}"#).unwrap();
        let call = |a: Value| run("t1", &Allowed::without(&[]), &root, &a).unwrap();
        let id = call(json!({ "aksi": "mulai", "judul": "Tumbler uji", "permintaan": "Iklan pendek untuk tumbler contoh" })).lines().find_map(|l| l.strip_prefix("id: ")).unwrap().to_string();
        call(json!({ "aksi": "rencana", "id": id, "adegan": [{ "nama": "Pembuka", "detik": 3 }, { "nama": "Panas", "detik": 4 }, { "nama": "Penutup", "detik": 3 }] }));
        let dir = store::folder(&root, &id).unwrap().join("composition");
        let sound = crate::infra::shell::run(&dir.join("assets"), "ffmpeg -v error -f lavfi -i \"sine=frequency=220:duration=10\" -af \"volume=0.3,afade=t=in:d=1,afade=t=out:st=8:d=2\" nada.wav", std::time::Duration::from_secs(30)).unwrap();
        assert_eq!(sound.code, Some(0), "{}", sound.output);
        let mut page = std::fs::read_to_string(dir.join("index.html")).unwrap();
        for (n, body) in [(1, "<h1>Bawa hangatnya</h1>"), (2, "<div class=\"cup\"></div><h2>12 jam tetap panas</h2>"), (3, "<h1>Tumbler Uji</h1>")] {
            page = page.replace(&format!("<div id=\"scene-{n}-body\" class=\"body\">"), &format!("<div id=\"scene-{n}-body\" class=\"body\">{body}"));
        }
        page = page.replace("    </style>", "      h1, h2 { position: absolute; left: 160px; top: 440px; font-size: 150px; letter-spacing: -4px; } h2 { font-size: 96px; top: 480px; }\n      .cup { position: absolute; right: 260px; top: 240px; width: 300px; height: 600px; border-radius: 40px; background: #e8703a; }\n    </style>")
            .replace("    </div>\n    <script>", "      <audio id=\"music\" src=\"assets/nada.wav\" data-start=\"0\" data-duration=\"10\" data-track-index=\"1\"></audio>\n    </div>\n    <script>")
            .replace("      window.__timelines[\"main\"] = tl;", "      [0, 3, 7].forEach((at, i) => tl.fromTo(`#scene-${i + 1}-body`, { opacity: 0, y: 60 }, { opacity: 1, y: 0, duration: 0.6, ease: \"power3.out\" }, at));\n      tl.fromTo(\".cup\", { rotation: -8 }, { rotation: 8, duration: 4, ease: \"none\" }, 3);\n      window.__timelines[\"main\"] = tl;");
        std::fs::write(dir.join("index.html"), page).unwrap();
        for (quality, state) in [(true, State::Building), (false, State::Ready)] {
            render::start_live(&root, &id, quality);
            let p = store::open(&root, &id).unwrap();
            assert_eq!((p.state, p.problem.as_str()), (state, ""));
            let v = p.versions.last().unwrap();
            assert_eq!((v.width, v.height, v.frames, v.sound), (1920, 1080, 300, true));
            println!("PASS | {} | {} frames, {} KB, {} s", if quality { "Draf" } else { "Akhir" }, v.frames, v.bytes / 1024, v.took_ms / 1000);
            if let Some(kept) = std::env::var_os("JARWO_UJI_DIR") {
                std::fs::copy(store::folder(&root, &id).unwrap().join(&v.file), Path::new(&kept).join(if quality { "draf.mp4" } else { "video.mp4" })).unwrap();
            }
        }
        let text = call(json!({ "aksi": "baca", "id": id }));
        assert!(text.contains("v2 final") && text.contains("with sound"), "{text}");
        std::fs::remove_dir_all(root).unwrap();
    }
}
