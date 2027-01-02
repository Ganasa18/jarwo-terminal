//! `jarwo-terminal-hook mcp-design`: an MCP server on stdin/stdout (one JSON-RPC
//! message per line), each tool handed to Jarwo Buddy over the same pipe as the
//! hook events. Design happens on the canvas: kanvas_baca, kanvas_tulis,
//! kanvas_lihat, kanvas_ekspor (HTML and React are only what it exports).
//! tampilkan_desain shows the owner screens as PNGs, also on the phone.
//! rencana_spec, tanya_pengguna and gaya_desain are for a project blueprint (Spec); the
//! question waits for the owner's answer in Jarwo Terminal. When Buddy is closed
//! every call answers with an error text and the agent carries on.

mod tools;

pub use tools::tools;

use std::io::{BufRead, Read, Write};
use std::sync::mpsc;
use std::time::Duration;

use serde_json::{json, Value};

/// A capture of a long page at desktop width takes a few seconds.
const CALL_BUDGET: Duration = Duration::from_secs(60);
/// dev_cleanup: index, walk fallback (20 s) and measuring (40 s).
const SCAN_BUDGET: Duration = Duration::from_secs(120);
/// A question waits for the owner (Buddy gives up after 30 minutes).
const ASK_BUDGET: Duration = Duration::from_secs(31 * 60);
const SPEC_TOOLS: [&str; 3] = ["rencana_spec", "tanya_pengguna", "gaya_desain"];
/// Pipeline (review gates, issues, Kanban): JarwoFlow.
/// And the QA tester's computer tools (qa_layar, qa_aksi, qa_app) in its Docker VM, and qa_lapor on the playground.
/// And Pengetahuan produk: pengetahuan_cari, pengetahuan_usul. And uji_fitur: a test on this PC, with its proof. And produksi_video: a video made on this PC.
const FLOW_TOOLS: [&str; 13] = ["uji_fitur", "produksi_video", "review_kirim", "issue_tulis", "kanban_baca", "kanban_lapor", "qa_layar", "qa_aksi", "qa_app", "qa_lapor", "qa_uji", "pengetahuan_cari", "pengetahuan_usul"];
/// The Diagram view's flows and sequence diagrams: JarwoDiagram.
const DIAGRAM_TOOLS: [&str; 2] = ["diagram_baca", "diagram_tulis"];
const DRAW_TOOLS: [&str; 8] = ["kanvas_baca", "kanvas_tulis", "kanvas_lihat", "kanvas_ekspor", "kanvas_gaya", "kanvas_referensi", "kanvas_nilai", "jev_putuskan"];
const MAX_REPLY: usize = 48 * 1024 * 1024;
const PROTOCOL: &str = "2025-06-18";

pub fn run() {
    let stdin = std::io::stdin();
    let mut out = std::io::stdout();
    for line in stdin.lock().lines() {
        let Ok(line) = line else { break };
        if line.trim().is_empty() {
            continue;
        }
        // Windows PowerShell puts a BOM before text it pipes in (the build script's check).
        let Ok(message) = serde_json::from_str::<Value>(line.trim_start_matches('\u{feff}')) else {
            send(&mut out, &json!({ "jsonrpc": "2.0", "id": null, "error": { "code": -32700, "message": "parse error" } }));
            continue;
        };
        // Notifications (no id) need no answer.
        let Some(id) = message.get("id").cloned() else { continue };
        let reply = match message["method"].as_str().unwrap_or_default() {
            "initialize" => Ok(json!({
                "protocolVersion": message["params"]["protocolVersion"].as_str().unwrap_or(PROTOCOL),
                "capabilities": { "tools": {} },
                "serverInfo": { "name": "jarwo-terminal", "version": env!("CARGO_PKG_VERSION") },
                "instructions": "All UI design happens on the canvas; never write HTML or React mockups by hand. Design skills you have still apply here (ui-craft, frontend-design, a brand or design-system skill, any the owner names): load the one that fits before the first screen and follow its rules for type, colour, spacing, hierarchy and what to avoid; the canvas replaces only its output, so build with these tools instead of writing the HTML or React the skill would. Pick the concept card closest to the skill's direction, then change its tokens and fonts (op tokens) where the skill or the owner says otherwise. When the owner calls a design generic or asks for a skill, load one before changing anything. kanvas_baca shows what a design has. kanvas_tulis creates tokens and components first, then each screen: its boxes (op layout), then what goes in them (op fill), one batch per screen so the owner watches it being built. kanvas_lihat checks a screen as a picture. Work only on what was asked: read and look at just the screens you change, never every screen, and do not open old pictures. Keep content inside its parent: let frames hug their content instead of giving them a fixed height; when kanvas_tulis reports OVERFLOW, OVERLAP or LOOKS (contrast, same colour as behind), fix just those layers. Asked to fix one thing, change that one thing: do not improve other layers or screens unless asked. Never remove or shorten parts you were not asked about to make room: a screen scrolls and grows taller to fit what is added (kanvas_tulis says so when it does). The owner may not know design words: a plain request (an app for my shop, make it nicer, tidy this up) asks for a finished product, so make the design decisions yourself and hold every screen to these principles without asking the owner about them: balance (weight spread evenly, or one deliberate asymmetry), contrast and emphasis (one focal point per screen, everything else quieter), hierarchy (what matters most is first and biggest), alignment (every edge lines up with another), proximity (related things close, groups clearly apart), repetition (the same kind of thing looks and behaves the same on every screen), proportion (sizes in steps of one scale), white space (room around the focal point; a crowded row is the first sign of an amateur screen), movement (the eye travels from the focal point to the main action in one path), rhythm (even spacing and repeated intervals, broken once on purpose) and unity (one concept, palette and type family, so the screens read as one product). Simplify: show each thing once (a name, status, number or action appears in one place on a screen, not again as a badge, a caption and a tooltip), drop a label the content already says, merge controls that do the same job, give a row room rather than squeezing a second line or extra chips into it, and remove what serves no goal of the screen; when in doubt, leave it out. When the owner names a look (Swiss, brutalism, glassmorphism, bento grid, Y2K, wabi sabi…), read it with kanvas_gaya gaya and carry it out: their word wins over the concept card. When a new design starts and the owner named no look and did not say to just go ahead, ask once before the first screen: kanvas_gaya with gaya \"\" and produk gives 3-4 looks that suit the product; offer them in your reply in the owner's language, each said in plain words (what it looks and feels like, with its name in brackets), your advice first, and \"up to you\" last, then stop and wait; an answer of \"up to you\" or none means your advice. Tell the owner what you made in plain words (what each screen is for and what to do on it), not design terms. Design for use before looks: for each screen first say what it is for with op intent (type from kanvas_gaya pola, user, goal, primary = the main action's words, priority = what must be seen first, in order), then build it so that order is what the eye sees: one main action that stands out most (role=\"primary\", or <Button kind=\"primary\">), placed where the pattern says (a phone's pay or add button stuck to the bottom with <StickyAction>), the key information biggest and highest, labels above fields (<Field>), button words that say what happens, and the states people meet (empty, error, success: op states). kanvas_nilai checks use first (main action, placement, priority, choices, targets, states, flow, forms, labels, readability) and look second. Start a new design with kanvas_referensi (with produk, platform, mood): it gives the references and three concept cards (a colour strategy, a type character, a density, one signature element and a layout each, kept apart from each other and from the last designs in this workspace). Write op brief, then pick ONE card with {op:\"concept\",pick:\"A|B|C\",why}: it applies its tokens and gives its layout, and kanvas_nilai holds every screen to it. Start from the card the tool suggests unless the owner's words point to another; the calmest card is not the default. Pass gelap:true to kanvas_referensi only when the owner asks for a dark look; otherwise no card has a dark ground. Carry the concept out fully: a dark or full-colour concept fills the whole screen with $bg (never a white page with one dark card), a giant number is really giant, an overlap really overlaps; use <StatusBar>, <Icon>, <Chart>, art stand-ins or src pictures instead of drawing them by hand; to offer options, copy a screen and vary it side by side. Finish every screen with kanvas_nilai and fix what it flags. The bar is a finished, high-fidelity product a team could ship, never a wireframe: a phone screen has a status bar (9:41, signal, battery); one clear type scale (a display number or headline, titles, 14-16 body, 12-13 meta; the golden scale, tokens scale \"golden 16\", gives sizes and spacing that relate by 1.618) in one or two Google fonts (a poster face such as Anton, Bowlby One or Shrikhand for the one big word, a hand such as Caveat for a note, may join them); spacing on a 4/8 grid, margins as airy or as dense as the concept says; colours as tokens with ONE value each, every text colour a token too (no dark version unless the owner asks for one; then it is a SCREEN of its own, never a toggle: give the colour tokens [light, dark] pairs, {op:\"copy\",name,as:\"<name> dark\"} beside the light one, and {op:\"set\",id:\"<the copy>\",props:{mode:\"dark\"}}); real, specific content (names, amounts, dates in the product's language), not lorem ipsum, but sample content: never report invented numbers, names or testimonials as facts; the design's name (desain) is only a file name: never use it as the brand or product name, invent a fitting one; consumer products (food, travel, shopping, media, health) live on pictures: a photo hero (full-bleed, a sheet rising over it with a negative gap), 3D objects in coloured tiles for categories, a promo banner with an object; detail that makes it real: icons, avatars, chips, small meta text, charts, photos or stand-ins, a texture, glow or glass where it helps; with a photo or illustration, follow the subject's direction: the way it looks or moves leads into the layout (headline and buttons on the side it faces, diagonals along its motion, focus on its face), never facing out of the frame or away from the text, and crop with room in front of it; one or two hand-made touches lift a screen above the generic look (a brushed underline, a torn paper label, duo noise on a hero card, progressive blur behind text on a photo, refracting glass on a card) but never all of them on one screen; a modern, sculptural moment is built from parts, not picked: layers in 3D (depth), filter steps (blur and threshold for shapes that melt into a glossy liquid, displace for water, dither for print, glow for neon), particles as a <Repeat mode=\"sphere|scatter\"> of small shapes, and keyframes with eases (bounce, elastic, ease-out; z on scroll takes a stack apart, y on scroll is parallax), one such moment per screen, carried out fully; for a hero graphic, emblem, badge or ornament, build it from primitives in a Group (layered Ellipses and Rects, a thick dash ring, Star and Polygon, a Vector path, rotation, booleans) rather than leaving a plain block or reaching for a stock icon; colour follows the concept's colour strategy (one accent on a neutral ground is only one of five: a deep dark ground, a full colour ground, two contrasting colours, black and white with one block of colour). A design is boring when it lacks decisions, not decoration: one clear hierarchy (the headline or key number about 2× the body or more), contrast (bold with regular, large with small, light with dark), one strong typeface varied by weight and letter spacing, related things grouped with clear space between sections, something to look at (a relevant picture, close-up crop, chart or graphic, not only text and boxes), and one intentional break of the pattern (an oversized element, a crop off the edge, a breakout from its card, an asymmetric layout). Avoid the generic look: no purple-blue gradients by default, no emoji, no sparkle icons. Lay a screen out before you draw it. First op layout: its parts as named boxes placed by hand on the screen's column guides (x, y, w, h; kind, rank = what is seen first), no colour and no content yet. Arrange them for this screen's own job and subject, not as one column of equal cards, and differently from your last designs. Every screen made to be looked at gets ONE main object or scene out of its own subject (the receipt of a payment, the cup of a coffee, the platform of a train app; a real picture or something you build, never decoration), and that box may leave the grid: free \"tilt\", \"overlap\" and \"edge\" with a rotate of a few degrees; the other boxes stay tidy, and text and buttons stay readable. Settings, forms and plain lists need no such object. Before the first layout of a design read one worked screen in full (kanvas_gaya with contoh) to see how far this goes: an object built or cut out as layers, a poster face for the one big word, curved grounds, things in front of and behind each other; take the way of working, not its look. Then look at your boxes once (kanvas_lihat), show them with tampilkan_desain (jenis rancangan) and stop: the owner approves them on the canvas or in chat (op approve with their words in said). When nobody is there to approve, kanvas_tulis says so and you go on at once. After that op fill puts the content in each box by name. Content never moves the layout: when a text is too long, shorten it or make its box bigger with op layout, and say so. A picture or screen the owner sends as an example shows a way of working or a quality to reach: do not copy its colours or composition unless they ask for that. Work in few big batches: fill a whole screen, look at it once, run kanvas_nilai once, fix what it flags in one batch with set or replace by id (never the whole screen again: that changes parts that already pass), then stop and report; do not look again after every small change, and do not polish further once kanvas_nilai says it is good enough. For a hand-drawn touch (an arrow pointing at a button, an underline under a word, a doodle), op pencil {op:\"pencil\",parent:\"<frame or screen id>\",points:[[x,y],…],stroke,width,smooth} draws it as a smooth vector. Never replace a whole screen to make another version: copy it ({op:\"copy\",name,as,page}) and change the copy, so the owner keeps both. kanvas_ekspor turns a design into HTML or React: that is the only way a design becomes code. To show the owner screens on their phone and PC, pass the pages kanvas_lihat names to tampilkan_desain (jenis rancangan before implementing, then wait for approval; jenis hasil after). For a project blueprint (Spec): report your plan with rencana_spec and ask the owner with tanya_pengguna — one question per call, never in chat. Pipeline: a reviewer session votes once with review_kirim; the issue generator sends all issues at once with issue_tulis; an agent working a Kanban card reports with kanban_lapor (dikerjakan first, selesai or terblokir last). A QA tester sees its Docker VM with qa_layar and acts on it with qa_aksi, one step at a time, then reports with kanban_lapor (selesai, or revisi with its findings). On the QA playground an agent reports each try with qa_lapor. Every feature test or benchmark you run on this PC to check your work goes through uji_fitur, so the owner can watch it and open its proof.",
            })),
            "ping" => Ok(json!({})),
            "tools/list" => Ok(json!({ "tools": tools() })),
            "tools/call" => Ok(call(&message["params"])),
            other => Err(json!({ "code": -32601, "message": format!("method not found: {other}") })),
        };
        let response = match reply {
            Ok(result) => json!({ "jsonrpc": "2.0", "id": id, "result": result }),
            Err(error) => json!({ "jsonrpc": "2.0", "id": id, "error": error }),
        };
        send(&mut out, &response);
    }
}

fn send(out: &mut impl Write, message: &Value) {
    let _ = writeln!(out, "{message}");
    let _ = out.flush();
}

/// One tool call, answered by Buddy. Never an Err: a failed call is a tool
/// result with isError, which the agent reads and works around.
fn call(params: &Value) -> Value {
    let name = params["name"].as_str().unwrap_or_default().to_string();
    let spec = SPEC_TOOLS.contains(&name.as_str());
    let draw = DRAW_TOOLS.contains(&name.as_str());
    let flow = FLOW_TOOLS.contains(&name.as_str());
    let diagram = DIAGRAM_TOOLS.contains(&name.as_str());
    let pc = name == "dev_cleanup" || name == "disk_usage";
    if !spec && !draw && !pc && !flow && !diagram && name != "tampilkan_desain" {
        return failed(&format!("alat tidak dikenal: {name}"));
    }
    let request = json!({
        "hook_event_name": if spec { "JarwoSpec" } else if flow { "JarwoFlow" } else if draw { "JarwoDraw" } else if diagram { "JarwoDiagram" } else if pc { "JarwoPc" } else { "JarwoDesign" },
        "tool": name,
        "arguments": params.get("arguments").cloned().unwrap_or(json!({})),
        "cwd": std::env::current_dir().map(|p| p.to_string_lossy().to_string()).unwrap_or_default(),
        "jarwo_terminal": std::env::var("JARWO_TERMINAL_SESSION").unwrap_or_default(),
    });
    let line = format!("{request}\n");
    let (tx, rx) = mpsc::channel();
    std::thread::spawn(move || {
        let _ = tx.send(ask(&line));
    });
    let budget = match name.as_str() {
        "tanya_pengguna" => ASK_BUDGET,
        "dev_cleanup" | "disk_usage" => SCAN_BUDGET,
        _ => CALL_BUDGET,
    };
    match rx.recv_timeout(budget) {
        Ok(Some(reply)) => result(&reply),
        Ok(None) => failed("Jarwo Terminal tidak aktif di PC ini, jadi alat ini tidak bisa dipakai. Lanjutkan tanpa alat ini."),
        Err(_) => failed("Jarwo Terminal tidak menjawab tepat waktu."),
    }
}

/// Buddy's reply line → MCP content: the picture first, then the text.
pub fn result(reply: &str) -> Value {
    let Ok(v) = serde_json::from_str::<Value>(reply) else { return failed("Jarwo Terminal's reply was cut off or unreadable. Try this call again; do not work around it with your own screenshots or exports.") };
    if v["ok"] != true {
        return failed(v["error"].as_str().unwrap_or("gagal"));
    }
    let mut content = Vec::new();
    if let Some(png) = v["image"].as_str().filter(|s| !s.is_empty()) {
        content.push(json!({ "type": "image", "data": png, "mimeType": "image/png" }));
    }
    for p in v["images"].as_array().into_iter().flatten() {
        if let (Some(data), Some(mime)) = (p["data"].as_str(), p["mime"].as_str()) {
            content.push(json!({ "type": "image", "data": data, "mimeType": mime }));
        }
    }
    content.push(json!({ "type": "text", "text": v["text"].as_str().unwrap_or_default() }));
    json!({ "content": content, "isError": false })
}

fn failed(text: &str) -> Value {
    json!({ "content": [{ "type": "text", "text": text }], "isError": true })
}

/// Over the pipe: the request line out, Buddy's one reply line back.
fn ask(line: &str) -> Option<String> {
    let mut pipe = crate::connect()?;
    pipe.write_all(line.as_bytes()).ok()?;
    let _ = pipe.flush();
    let mut buf = Vec::new();
    let mut chunk = vec![0u8; 64 * 1024];
    loop {
        match pipe.read(&mut chunk) {
            Ok(0) => break,
            Ok(n) => {
                buf.extend_from_slice(&chunk[..n]);
                if buf.ends_with(b"\n") || buf.len() > MAX_REPLY {
                    break;
                }
            }
            Err(_) => break,
        }
    }
    let text = String::from_utf8_lossy(&buf).trim().to_string();
    (!text.is_empty()).then_some(text)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pictures_from_the_board_come_with_their_type() {
        let v = result(r#"{"ok":true,"text":"2 references","images":[{"data":"AAA","mime":"image/jpeg"},{"data":"BBB","mime":"image/webp"}]}"#);
        assert_eq!(v["content"][0]["mimeType"], "image/jpeg");
        assert_eq!(v["content"][1]["mimeType"], "image/webp");
        assert_eq!(v["content"][2]["text"], "2 references");
    }

    #[test]
    fn the_picture_comes_before_the_text() {
        let v = result(r#"{"ok":true,"image":"iVBOR","text":"web/a.html · 390 × 900"}"#);
        assert_eq!(v["content"][0]["type"], "image");
        assert_eq!(v["content"][1]["text"], "web/a.html · 390 × 900");
        assert_eq!(v["isError"], false);
    }

    #[test]
    fn a_refusal_is_a_tool_error_not_a_protocol_error() {
        let v = result(r#"{"ok":false,"error":"di luar workspace"}"#);
        assert_eq!(v["isError"], true);
        assert_eq!(v["content"][0]["text"], "di luar workspace");
    }

    #[test]
    fn the_design_show_the_spec_pair_and_the_canvas_tools() {
        let t = tools();
        let t = t.as_array().unwrap();
        assert_eq!(t.len(), 29);
        let names: Vec<&str> = t.iter().filter_map(|x| x["name"].as_str()).collect();
        assert!(names.contains(&"dev_cleanup"));
        for n in SPEC_TOOLS {
            assert!(names.contains(&n), "{n}");
        }
        for n in DRAW_TOOLS {
            assert!(names.contains(&n), "{n}");
        }
        assert_eq!(t[0]["name"], "tampilkan_desain");
        assert_eq!(t[1]["name"], "rencana_spec");
        assert_eq!(t[2]["name"], "tanya_pengguna");
        for n in FLOW_TOOLS {
            assert!(names.contains(&n), "{n}");
        }
        for n in DIAGRAM_TOOLS {
            assert!(names.contains(&n), "{n}");
        }
        assert_eq!(t[9]["name"], "kanvas_baca");
        assert_eq!(t[10]["name"], "kanvas_tulis");
    }
}
