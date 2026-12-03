//! `jarwo-terminal-hook mcp-design`: an MCP server on stdin/stdout (one JSON-RPC
//! message per line), each tool handed to Jarwo Buddy over the same pipe as the
//! hook events. Design happens on the canvas: kanvas_baca, kanvas_tulis,
//! kanvas_lihat, kanvas_ekspor (HTML and React are only what it exports).
//! tampilkan_desain shows the owner screens as PNGs, also on the phone.
//! rencana_spec and tanya_pengguna are for a project blueprint (Spec); the
//! question waits for the owner's answer in Jarwo Terminal. When Buddy is closed
//! every call answers with an error text and the agent carries on.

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
const SPEC_TOOLS: [&str; 2] = ["rencana_spec", "tanya_pengguna"];
/// Pipeline (review gates, issues, Kanban): JarwoFlow.
const FLOW_TOOLS: [&str; 4] = ["review_kirim", "issue_tulis", "kanban_baca", "kanban_lapor"];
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
        let Ok(message) = serde_json::from_str::<Value>(&line) else {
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
                "instructions": "All UI design happens on the canvas; never write HTML or React mockups by hand. Design skills you have still apply here (ui-craft, frontend-design, a brand or design-system skill, any the owner names): load the one that fits before the first screen and follow its rules for type, colour, spacing, hierarchy and what to avoid; the canvas replaces only its output, so build with these tools instead of writing the HTML or React the skill would. Pick the concept card closest to the skill's direction, then change its tokens and fonts (op tokens) where the skill or the owner says otherwise. When the owner calls a design generic or asks for a skill, load one before changing anything. kanvas_baca shows what a design has. kanvas_tulis creates tokens and components first, then screens from them, one batch per screen so the owner watches it being built. kanvas_lihat checks a screen as a picture. Work only on what was asked: read and look at just the screens you change, never every screen, and do not open old pictures. Keep content inside its parent: let frames hug their content instead of giving them a fixed height; when kanvas_tulis reports OVERFLOW, OVERLAP or LOOKS (contrast, same colour as behind), fix just those layers. Asked to fix one thing, change that one thing: do not improve other layers or screens unless asked. Never remove or shorten parts you were not asked about to make room: a screen scrolls and grows taller to fit what is added (kanvas_tulis says so when it does). Design for use before looks: for each screen first say what it is for with op intent (type from kanvas_gaya pola, user, goal, primary = the main action's words, priority = what must be seen first, in order), then build it so that order is what the eye sees: one main action that stands out most (role=\"primary\", or <Button kind=\"primary\">), placed where the pattern says (a phone's pay or add button stuck to the bottom with <StickyAction>), the key information biggest and highest, labels above fields (<Field>), button words that say what happens, and the states people meet (empty, error, success: op states). kanvas_nilai checks use first (main action, placement, priority, choices, targets, states, flow, forms, labels, readability) and look second. Start a new design with kanvas_referensi (with produk, platform, mood): it gives the references and three concept cards (a colour strategy, a type character, a density, one signature element and a layout each, kept apart from each other and from the last designs in this workspace). Write op brief, then pick ONE card with {op:\"concept\",pick:\"A|B|C\",why}: it applies its tokens and gives its layout, and kanvas_nilai holds every screen to it. Start from the card the tool suggests unless the owner's words point to another; the calmest card is not the default. Pass gelap:true to kanvas_referensi only when the owner asks for a dark look; otherwise no card has a dark ground. Carry the concept out fully: a dark or full-colour concept fills the whole screen with $bg (never a white page with one dark card), a giant number is really giant, an overlap really overlaps; use <StatusBar>, <Icon>, <Chart>, art stand-ins or src pictures instead of drawing them by hand; to offer options, copy a screen and vary it side by side. Finish every screen with kanvas_nilai and fix what it flags. The bar is a finished, high-fidelity product a team could ship, never a wireframe: a phone screen has a status bar (9:41, signal, battery); one clear type scale (a display number or headline, titles, 14-16 body, 12-13 meta; the golden scale, tokens scale \"golden 16\", gives sizes and spacing that relate by 1.618) in one or two Google fonts; spacing on a 4/8 grid, margins as airy or as dense as the concept says; colours as tokens with ONE value each, every text colour a token too (no dark version unless the owner asks for one; then it is a SCREEN of its own, never a toggle: give the colour tokens [light, dark] pairs, {op:\"copy\",name,as:\"<name> dark\"} beside the light one, and {op:\"set\",id:\"<the copy>\",props:{mode:\"dark\"}}); real, specific content (names, amounts, dates in the product's language), not lorem ipsum, but sample content: never report invented numbers, names or testimonials as facts; the design's name (desain) is only a file name: never use it as the brand or product name, invent a fitting one; consumer products (food, travel, shopping, media, health) live on pictures: a photo hero (full-bleed, a sheet rising over it with a negative gap), 3D objects in coloured tiles for categories, a promo banner with an object; detail that makes it real: icons, avatars, chips, small meta text, charts, photos or stand-ins, a texture, glow or glass where it helps; with a photo or illustration, follow the subject's direction: the way it looks or moves leads into the layout (headline and buttons on the side it faces, diagonals along its motion, focus on its face), never facing out of the frame or away from the text, and crop with room in front of it; one or two hand-made touches lift a screen above the generic look (a brushed underline, a torn paper label, duo noise on a hero card, progressive blur behind text on a photo, refracting glass on a card) but never all of them on one screen; for a hero graphic, emblem, badge or ornament, build it from primitives in a Group (layered Ellipses and Rects, a thick dash ring, Star and Polygon, a Vector path, rotation, booleans) rather than leaving a plain block or reaching for a stock icon; colour follows the concept's colour strategy (one accent on a neutral ground is only one of five: a deep dark ground, a full colour ground, two contrasting colours, black and white with one block of colour). A design is boring when it lacks decisions, not decoration: one clear hierarchy (the headline or key number about 2× the body or more), contrast (bold with regular, large with small, light with dark), one strong typeface varied by weight and letter spacing, related things grouped with clear space between sections, something to look at (a relevant picture, close-up crop, chart or graphic, not only text and boxes), and one intentional break of the pattern (an oversized element, a crop off the edge, a breakout from its card, an asymmetric layout). Avoid the generic look: no purple-blue gradients by default, no emoji, no sparkle icons. Work in few big batches: write a whole screen, look at it once, run kanvas_nilai once, fix what it flags in one batch with set or replace by id (never the whole screen again: that changes parts that already pass), then stop and report; do not look again after every small change, and do not polish further once kanvas_nilai says it is good enough. For a hand-drawn touch (an arrow pointing at a button, an underline under a word, a doodle), op pencil {op:\"pencil\",parent:\"<frame or screen id>\",points:[[x,y],…],stroke,width,smooth} draws it as a smooth vector. Never replace a whole screen to make another version: copy it ({op:\"copy\",name,as,page}) and change the copy, so the owner keeps both. kanvas_ekspor turns a design into HTML or React: that is the only way a design becomes code. To show the owner screens on their phone and PC, pass the pages kanvas_lihat names to tampilkan_desain (jenis rancangan before implementing, then wait for approval; jenis hasil after). For a project blueprint (Spec): report your plan with rencana_spec and ask the owner with tanya_pengguna — one question per call, never in chat. Pipeline: a reviewer session votes once with review_kirim; the issue generator sends all issues at once with issue_tulis; an agent working a Kanban card reports with kanban_lapor (dikerjakan first, selesai or terblokir last).",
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

pub fn tools() -> Value {
    json!([
        {
            "name": "tampilkan_desain",
            "description": "Show the owner a UI design as PNG images on their phone and PC (Jarwo), like sending them screenshots. Use it EVERY time you work on UI: first jenis \"rancangan\" with each screen from the canvas BEFORE implementing (then stop and wait for the owner's approval or revision request in their next message), and jenis \"hasil\" with screenshots AFTER implementing so the owner can compare. Each screen is the page kanvas_lihat names (rendered by Jarwo at lebar px) or a .png file you made. Follow the project's existing design.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "judul": { "type": "string", "description": "Name of what is designed, e.g. Kartu approval. Same title again = next version." },
                    "jenis": { "type": "string", "enum": ["rancangan", "hasil"], "description": "rancangan = before implementing (default); hasil = screenshots of the built result." },
                    "layar": {
                        "type": "array",
                        "minItems": 1,
                        "maxItems": 8,
                        "description": "The screens, in order.",
                        "items": {
                            "type": "object",
                            "properties": {
                                "nama": { "type": "string", "description": "Screen name, e.g. Izin perintah." },
                                "file": { "type": "string", "description": "Workspace-relative .html page or .png image." },
                                "lebar": { "type": "integer", "minimum": 320, "maximum": 2560, "description": "Width for an .html page. Default 390 (phone)." },
                                "tema": { "type": "string", "enum": ["gelap", "terang", "keduanya"], "description": "Colour scheme(s) to render an .html page in. Default gelap." },
                            },
                            "required": ["file"],
                            "additionalProperties": false,
                        },
                    },
                    "catatan": { "type": "string", "description": "One or two sentences for the owner: what to look at or decide." },
                },
                "required": ["judul", "layar"],
                "additionalProperties": false,
            },
            "annotations": { "readOnlyHint": false, "destructiveHint": false },
        },
        {
            "name": "rencana_spec",
            "description": "Project blueprint (Spec, docs/spec/<blueprint>/): report what you understood and what you will write, so the owner sees it in Jarwo. Call it after analysing the description (peran, fitur, kerumitan, dokumen), whenever the plan changes (a document added because of an answer), when moving to another stage, and after each document is written. Only what you pass is changed.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "blueprint": { "type": "string", "description": "Blueprint name as given by the owner, e.g. OfficeHub." },
                    "tahap": { "type": "string", "enum": ["analisis", "interview", "stack", "menulis", "selesai"] },
                    "peran": { "type": "array", "items": { "type": "string" }, "description": "User roles found, e.g. Karyawan, Manager." },
                    "fitur": { "type": "array", "items": { "type": "string" }, "description": "Main features found." },
                    "kerumitan": { "type": "string", "description": "e.g. sederhana, menengah, tinggi." },
                    "stack": { "type": "array", "items": { "type": "string" }, "description": "Recommended stack, once agreed." },
                    "dokumen": {
                        "type": "array",
                        "description": "Documents to write, in order (file names only, Markdown), e.g. PRD.md, USER_FLOW.md, DECISIONS.md.",
                        "items": { "type": "object", "properties": { "file": { "type": "string" }, "catatan": { "type": "string", "description": "Why it is there, e.g. karena import Excel." } }, "required": ["file"], "additionalProperties": false },
                    },
                },
                "required": ["blueprint"],
                "additionalProperties": false,
            },
            "annotations": { "readOnlyHint": false, "destructiveHint": false },
        },
        {
            "name": "tanya_pengguna",
            "description": "Ask the owner ONE multiple-choice question in Jarwo (Spec view) and wait for the answer (can take minutes). Use it for every interview question of a blueprint instead of asking in chat. Give 2-4 options, mark one disarankan; the owner may also type their own answer. Record each answer as a numbered decision in DECISIONS.md.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "blueprint": { "type": "string" },
                    "pertanyaan": { "type": "string", "description": "The question, short and concrete." },
                    "topik": { "type": "string", "description": "A few words, e.g. Approval cuti." },
                    "pilihan": {
                        "type": "array",
                        "minItems": 2,
                        "maxItems": 4,
                        "items": { "type": "object", "properties": { "teks": { "type": "string" }, "keterangan": { "type": "string" }, "disarankan": { "type": "boolean" } }, "required": ["teks"], "additionalProperties": false },
                    },
                    "nomor": { "type": "integer", "minimum": 1 },
                    "total": { "type": "integer", "minimum": 1, "description": "How many questions you expect in all." },
                },
                "required": ["blueprint", "pertanyaan", "pilihan"],
                "additionalProperties": false,
            },
            "annotations": { "readOnlyHint": true },
        },
        {
            "name": "review_kirim",
            "description": "Pipeline review gate (PRD, alur, UI): send your vote as one of the independent AI reviewers Jarwo Terminal started. Call it exactly once, after reading the material named in your task; do not change files and do not wait for other reviewers. The majority decides; a tie goes to the owner.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "blueprint": { "type": "string" },
                    "tahap": { "type": "string", "enum": ["prd", "alur", "ui"] },
                    "reviewer": { "type": "string", "description": "The reviewer ID from your review task. Include it so your vote can be recorded even if the CLI does not pass the terminal session environment." },
                    "keputusan": { "type": "string", "enum": ["setuju", "revisi", "tolak"], "description": "setuju = ready to move on; revisi = needs fixes; tolak = wrong direction." },
                    "catatan": { "type": "string", "description": "1-3 sentences: the overall judgement." },
                    "temuan": { "type": "array", "items": { "type": "string" }, "description": "Concrete problems to fix, one per item. Empty when setuju." },
                },
                "required": ["blueprint", "tahap", "keputusan", "catatan"],
                "additionalProperties": false,
            },
            "annotations": { "readOnlyHint": false, "destructiveHint": false },
        },
        {
            "name": "issue_tulis",
            "description": "Issue generator: put the technical issues of a blueprint whose PRD, flows and UI passed review into its Kanban board, all in one call. Each issue is one unit of work one agent finishes in one session. Dependencies must name other issues' codes and must not loop.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "blueprint": { "type": "string" },
                    "generator": { "type": "string", "description": "The generator session ID included in your task prompt." },
                    "issues": {
                        "type": "array",
                        "minItems": 1,
                        "maxItems": 80,
                        "items": {
                            "type": "object",
                            "properties": {
                                "kode": { "type": "string", "description": "e.g. ISS-001" },
                                "judul": { "type": "string" },
                                "deskripsi": { "type": "string", "description": "Technical description: modules and files touched." },
                                "kriteria": { "type": "array", "items": { "type": "string" }, "description": "Testable acceptance criteria." },
                                "prioritas": { "type": "string", "enum": ["P0", "P1", "P2", "P3"], "description": "P0 = foundation that blocks others." },
                                "tergantung": { "type": "array", "items": { "type": "string" }, "description": "Codes of issues that must be done first." },
                                "label": { "type": "array", "items": { "type": "string" } },
                                "perkiraan": { "type": "string", "description": "e.g. 2 jam, 1 hari" },
                            },
                            "required": ["judul"],
                            "additionalProperties": false,
                        },
                    },
                },
                "required": ["blueprint", "issues"],
                "additionalProperties": false,
            },
            "annotations": { "readOnlyHint": false, "destructiveHint": false },
        },
        {
            "name": "kanban_baca",
            "description": "Read a blueprint's Kanban: every card with priority, status and dependencies, or one card in full with kode.",
            "inputSchema": { "type": "object", "properties": { "blueprint": { "type": "string" }, "kode": { "type": "string" } }, "required": ["blueprint"], "additionalProperties": false },
            "annotations": { "readOnlyHint": true },
        },
        {
            "name": "kanban_lapor",
            "description": "Report on the Kanban card you were given by the orchestrator: dikerjakan when you start, selesai when its acceptance criteria pass (with a short note of what changed), terblokir with the reason when you cannot finish, review when the owner must check it first.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "blueprint": { "type": "string" },
                    "worker": { "type": "string", "description": "The worker session ID included in your task prompt." },
                    "kode": { "type": "string" },
                    "status": { "type": "string", "enum": ["dikerjakan", "review", "selesai", "terblokir"] },
                    "catatan": { "type": "string" },
                },
                "required": ["blueprint", "kode", "status"],
                "additionalProperties": false,
            },
            "annotations": { "readOnlyHint": false, "destructiveHint": false },
        },
        {
            "name": "kanvas_baca",
            "description": "Read the workspace's design documents (the Desain canvas). No arguments: the designs. With desain: its screens, components with their properties, and colour tokens. With layar too (name or id): that screen as markup with ids, which is what kanvas_tulis writes. Read before changing.",
            "inputSchema": { "type": "object", "properties": {
                "desain": { "type": "string" },
                "layar": { "type": "string" },
                "kedalaman": { "type": "integer", "description": "How many levels down. Default all." },
            }, "additionalProperties": false },
            "annotations": { "readOnlyHint": true },
        },
        {
            "name": "kanvas_tulis",
            "description": "Change a design: a list of operations applied together as one undo step, all or none; the owner sees them built on the canvas. An error names the operation and what is valid. The design is created if missing. Define repeated parts once with \"component\" and use them by tag, instead of repeating layers.\n\nMarkup: <Row|Col|Grid|Frame|Group|Rect|Image|Ellipse|Star|Polygon|Arrow|Vector|Line|Text>. <Slice name=\"hero\" x y w h export=\"png 2\"/> marks an area of a screen to export as a picture (png, jpg or svg at 1-4x); it never shows in pages. <Repeat> copies its one child instead of writing it again: mode=\"radial\" count=\"60\" radius=\"118\" (start, arc in degrees; copies face outward) for dial ticks, rays, teeth, a ring of dots; mode=\"linear\" count dx dy; cols=\"6\" gap=\"14 14\" for a grid; scale=\"1 0.4\" and opacity=\"1 0.2\" step from the first copy to the last, spin adds degrees per copy. <Ring radius=\"240\" start=\"-90\" ring=\"$gold 1\" spokes=\"$gold 1 from 120\"> places DIFFERENT children evenly round a circle (seven elements, a skill wheel, a zodiac, a team round a logo), each child an item such as <Col gap=\"10\" align=\"center\"><Frame w=\"96\" h=\"96\" radius=\"48\">icon</Frame><Text>label</Text></Col> whose first shape sits on the circle and its label hangs below; the ring line and one spoke per item are drawn to match (arc=\"180\" for a half circle, cell=\"140\" the room per item); never compute positions round a circle by hand. Built in, use them instead of drawing: <Icon name=\"bell\" size=\"20\" color=\"$ink\"/> (Lucide names: house, search, heart, user, settings, chevron-right, arrow-up-right, credit-card, calendar, map-pin, star, bell, …; a wrong name lists close ones), <StatusBar color=\"$ink\"/> on top of every phone screen, <HomeIndicator color=\"$ink\"/>, <Button kind=\"primary|secondary|ghost|destructive\" label=\"Bayar sekarang\" icon=\"arrow-right\" w=\"fill\" color=\"$accent\" ink=\"#fff\" link=\"Lacak\"/> (carries its role, hover and press), <Field label=\"Email\" placeholder=\"nama@contoh.com\" help error/> (label above the box), <EmptyState object=\"notebook\" title=\"Belum ada catatan\" body=\"…\" action=\"Tulis catatan\" link/>, <StickyAction label=\"Bayar sekarang\" note=\"Total\" total=\"Rp 80.400\" screen=\"844\" w=\"390\"/> (the main action stuck to a phone's bottom), <TabBar items=\"Beranda:house:Home Catatan:book-open:Diary Profil:user:Me\" active=\"1\" color=\"$accent\" screen=\"844\"/> (Label:icon:Screen), <CategoryTile object=\"pizza\" label=\"Pizza\" tint=\"#fde7d6\" size=\"72\"/> (a 3D object on a soft tile with its label, shape square|circle|plain: the category row of shopping, food and service apps), <Chart type=\"donut\" data=\"38 24 21 17\" colors=\"$a $b $c $d\" size=\"180\" thickness=\"20\" label=\"Okt\" value=\"Rp 2,3 jt\"/>, type ring (data=\"72\"), bar (data, labels=\"S S R K J S M\", highlight=\"5\", h), line, area, spark (data, w, h, dot=\"index\"), progress (data=\"64\", w). Attributes: name x y w h (number, fill, hug, $var) fill gradient (\"linear 135 $a #b\", \"radial at 30 20 #fff #fff0\" for a glow, \"angular 0 #a@0 #a@40 #b@40 #b@100\" for a ring chart with a smaller Ellipse over it; @n places a colour; #rrggbbaa for see-through; on a Text, gradient and fills paint the letters: a gradient title with a pattern over it; shadow on a Text glows along its letters, stack them: shadow=\"0 0 40 0 #7c5cffcc, 0 0 8 0 #ffffff99\") src (a picture file in the workspace: src=\"assets/hero.jpg\"; on <Image> or any shape; or fetched by name: src=\"photo:latte art cup\" a real photo (Openverse, licensed for commercial use; English words; the credit comes back to put in a footer), src=\"object:croissant\" a 3D object (Fluent Emoji 3D: food, drinks, things, vehicles, people, nature; shown whole) for category tiles, promo banners, empty states and hero accents) art (a stand-in where a photo will go: \"portrait 3\", \"product 1\", \"landscape 2\", \"abstract 4\", \"drink 1\" (a cup from above, for coffee and drinks), \"food 2\" (a plate from above); the number picks colours) focus (\"60 35\": the point kept in view) fit (cover contain; \"crop 180\" zooms the picture to 180% around focus; \"tile 25\" repeats it at 25% of the width) adjust (picture colour: \"exposure -10 contrast 20 saturation -100 temperature 30 tint 0 highlights 10 shadows -20\", each -100..100; saturation -100 is black and white) fills (more fills over fill, top first, each with % and a blend: \"noise 12% overlay; radial at 80 10 #d4f36b66 #d4f36b00 screen; #ffffff 20%\"; a repeated tile: \"pattern watercolor #e0607e scale 120 seed 3 90% multiply\" (watercolor halftone stipple paper grid waves wood; wood is grain for a table or a frame, dark hex over a warm fill; or a tile of your own: draw a few shapes in a component (thin rotated ellipses, stars, lines) and use \"pattern source <its name> scale 60 40% screen\", for scratches, sparkles or a motif; scale %, gap x y %, align center, hex colour) for painted or printed surfaces) texture (a pattern fill: \"grain 10%\", \"dots 10 #ffffff 20%\", \"lines 120 #ffffff 15%\", \"mesh #a #b #c\"; or the edge itself torn, wrinkled or rough like paper: \"torn 22 18\" (bite size, depth), \"wrinkled 88 8\", \"rough 6 3\", add clip to keep it inside; \"brush 22 seed 4\" frays the edge like a dry brush stroke while the picture inside stays sharp (a portrait or photo painted onto paper), \"stamp 16 4\" bites round holes along every side like a postage stamp (spacing, hole radius); it cuts the layer's own shadow, so put the shadow on a parent Frame with no fill: a frame with nothing painted casts a shadow shaped like what is in it) noise (grain over the layer: \"mono 0.8 45%\", \"duo #f5a341 0.8 55%\" in one colour, \"multi 0.8 50%\"; size, density) shader (colour that flows inside the shape: \"liquid #ff6b6b #845ef7 #339af0\", aurora, plasma, waves, with scale and seed; or halftone dots from the layer's own light and dark, for a printed or comic look on photos and gradients: \"halftone #000000 on #ffffff dot 12 angle 45 contrast 120\", add square or line for other dots, invert to swap) profile (Line or Vector width: taper, start, end) join (Vector corners: miter round bevel) dash (custom dashes on stroke: \"14 10\" length and gap, add butt, round or square for the ends; on a Rect or Ellipse they spread evenly round it, so a few primitives make an ornament: a thick short dash on a circle gives ticks, a dial or teeth, \"0 10 round\" gives dots, a second ring inside closes it into a badge or seal) ends (a bar's ends cut: \"notch 18\" a ribbon with notched tails, \"point 22\" a pointed game button, \"flag 16\" one notch; with stroke the outline follows the cut) light (ambient light over a Frame, falling on everything in it and fading out inside it: \"#ffe4b0 70% at 35 0 size 85 vignette 45\", colour or $token, strength, where in %, how far it reaches, darker corners; use it instead of a glow Rect, whose box edges show) animate (how a layer comes in or keeps moving, in the canvas and exported HTML/React: \"fade-up 450 delay 120\", fade, fade-down, slide-left, slide-right, scale-in, pop, blur-in; loops float, pulse, spin, shimmer, wiggle; stagger=\"80\" on a Col or Row plays its animate on each child in turn, 80 ms apart; one loop per screen at most) motion (a named keyframe animation from the design's motion list, which the owner edits on a timeline: motion=\"Card in\" delay=\"120\" plays=\"loop|once\" start=\"load|view|scroll\" (view: as it scrolls into sight; scroll: follows the page scroll, for parallax); built-in names work too (\"Fade up\", \"Float\"); kanvas_baca lists the motions: use one that exists before making a new one. Define it with op motion: <Motion name=\"Card in\" ms=\"600\" loop=\"false\"><Track prop=\"y\" ease=\"spring\">0%:24 100%:0</Track><Track prop=\"opacity\">0%:0 100%:1</Track></Motion>; props x y scale rotate opacity blur fill active, keys at%:value with ~ease (linear smooth snappy spring hold) for how it arrives; on=\"dots\" makes a track move only the layer of that name. A carousel: <Motion name=\"Promo carousel\" carousel=\"3 hold 2500 move 500\"/>, motion=\"Promo carousel\" on the Row of slides (fixed-width children, inside a Frame with clip) and on <Dots count=\"3\" color=\"$accent\"/> under it; the keyframes follow the slides' width) <Dots count active color size> (a carousel's page dots) role (what a layer is for, so checks can judge it: primary (the one main action), secondary, tertiary, destructive, nav, title, key (what people look for: a price, a total, a balance), meta, status, input, media) sprite (a picture strip of frames side by side played in place: \"8 frames 12 fps\" on an Image or Rect with src) hover and press (how a button or card answers the pointer in the exported product: hover=\"lift|glow|scale|darken|underline\", press=\"shrink|darken\"; on everything that can be clicked) link and transition (a clickable prototype: link=\"Detail menu\" on a card or button goes to that screen, link=\"back\" to the one before, transition=\"slide|fade|none\"; kanvas_ekspor format prototype makes the page) onPath (a Text set along a path inside its w and h: \"circle\" round a seal or badge, \"arc 200\" a title on an arc, \"arc -200\" sagging, \"wave 10\", or path data) dynamic (the outline wobbles: \"7 30 50\" frequency, wiggle %, smoothen %; with stroke the colour of the fill a shape turns fluffy, like a soft toy) brush (Line or Vector strokes drawn by hand: honky-tonk, screamo, chalk, spray, taper, then a seed: brush=\"honky-tonk 3\" for an underline or a circled word) strokes (more strokes as rings: \"#ffffff40 1 inside; $line 2 outside\") blend (multiply screen overlay soft-light …) smooth (corner smoothing 0..1) glass (blur px: frosted glass with grain and a light edge; or \"refract 40 frost 6 disperse 0.3 light 45\" so what is behind bends at the edges, splits colour at the rim and catches light) mask (true: crops the layers after it, placed by hand, to its shape) layoutGrid (\"columns 4 16 20\": count gutter margin; shown on the canvas) stroke strokeW strokeSides (\"t r b l\") strokeStyle (solid dashed dotted) strokeAlign (inside outside) radius opacity rotation hidden clip mode shadow (\"x y blur spread color\") blur (px, or \"progressive 0 14 35% 180\": sharp at the top, blurred to 14 px from 35% down, for text over a photo) bgblur sides (Star, Polygon) path viewBox (Vector: an SVG path and the box it was drawn in, viewBox=\"24 24\"; it scales to w,h; a Frame of only shapes scales its contents when resized) minW maxW minH maxH constraints (\"left|right|both|center top|bottom|both|center\") dir cols (Grid) gap pad (1, 2 or 4 numbers) align (start center end stretch) justify (start center end space-between) wrap; Text: size weight color textAlign lineHeight (a multiplier like 1.4, or px from 4 up) letterSpacing family italic underline case (upper lower title) textStyle, its text inside, <Span bold italic color size> for a part. A colour may be a token, a number a variable: fill=\"$surface\" radius=\"$rad\". absolute=\"true\" takes a child out of the auto layout and places it by x,y (for decorations and bars over the content; x,y are otherwise ignored there). An instance takes the x,y of its component unless given. Row, Col and Grid have auto layout; with it, children are placed by the layout and take no x or y. A component is a tag of its name with no spaces (\"Kartu pesanan\" is <KartuPesanan>): its properties are attributes, Layer.prop changes one of its layers.\n\nOperations: {op:\"tokens\",tokens:{surface:\"#ffffff\",muted:\"#6b6f7c\"},numbers:{rad:12},styles:{judul:{fontSize:24,fontWeight:700}},modes:[\"merek\"]} (one value; a [light, dark] pair or {mode:value} only when the owner asked for dark mode or other modes). {op:\"component\",name,markup,properties:[{name,type:\"text\",layer,default},{name,type:\"bool\",layer,default},{name,type:\"variant\",default,variants:{Value:{Layer:{fill:\"#fff\",text:\"x\"}}}}]} (the same name again replaces it: every instance follows). {op:\"screen\",name,page,w,h,mode,markup} (the same name again replaces it in place; a single Row or Col is the screen itself). {op:\"add\",parent,index,markup} (parent: id, or name: a screen's name). {op:\"set\",id,props:{fill:\"$x\",text:\"y\",judul:\"z\"}} (id \"instance/layer\" changes that layer on that instance only). {op:\"replace\",id,markup}. {op:\"remove\",id}. {op:\"make_component\",id,name}. {op:\"detach\",id}. {op:\"section\",name,screens:[names]} (a named area around screens; no screens removes it). {op:\"comment\",name,x,y,text,author}. {op:\"resolve\",id}. {op:\"motion\",markup:\"<Motion …>…</Motion>\"} (into the motion list; the same name again replaces it, every layer using it follows). {op:\"intent\",screen:\"Keranjang\",type:\"checkout\",user:\"pembeli dengan 2 minuman\",goal:\"yakin totalnya benar lalu bayar\",primary:\"Bayar sekarang\",priority:[\"Total bayar\",\"Daftar item\",\"Metode bayar\"]} (what the screen is for; also intent:{…} inside op screen; a screen without one gets a guess from its name). {op:\"states\",screen:\"Keranjang\",make:[\"empty\",\"error\",\"success\"]} (copies named \"Keranjang · empty\" to turn into each state). {op:\"copy\",name,as,page,x,y} (a copy of a screen beside it, or on another page when page is given: copy, then change the copy; for options side by side make 2 or 3 and let the owner choose; a new version never replaces the old screen). {op:\"concept\",pick:\"B\",why:\"…\"} picks one of the concept cards kanvas_referensi (or kanvas_gaya with konsep) dealt: its tokens are applied and its layout skeleton comes back; a new design needs it before its first screen. {op:\"tokens\",direction:\"editorial\"} applies a kanvas_gaya direction. {op:\"tokens\",from:\"<reference name>\"} takes the palette measured from a reference picture as the tokens. {op:\"tokens\",scale:\"golden 16\"} sets a golden-ratio scale: text styles meta 13, body 16, subtitle 20, title 26, headline 33, display 42 (each two steps ×1.618) and spacing $space1..$space7 = 3, 5, 8, 13, 21, 34, 55 (Fibonacci); kanvas_nilai then checks type against the scale and spacing against Fibonacci. {op:\"brief\",from:[{ref:\"Neobank home\",take:\"palette: deep green, lime accent\"}],skip:\"its two-column layout\",own:\"a weight dial for the kilo price\"} (required before the first screen when kanvas_referensi gave pictures: one dimension from each reference, what you leave out, one idea of the product's own; shown to the owner as a note). References the owner marked cannot be changed or copied.",
            "inputSchema": { "type": "object", "properties": {
                "desain": { "type": "string" },
                "ops": { "type": "array", "items": { "type": "object" } },
            }, "required": ["desain", "ops"], "additionalProperties": false },
        },
        {
            "name": "kanvas_lihat",
            "description": "A picture of one screen of a design, as it is drawn, to check your work.",
            "inputSchema": { "type": "object", "properties": {
                "desain": { "type": "string" },
                "layar": { "type": "string", "description": "Name or id." },
                "tema": { "type": "string", "enum": ["terang", "gelap"], "description": "not needed: a dark version is its own screen (a copy with mode=dark); look at that screen" },
            }, "required": ["desain", "layar"], "additionalProperties": false },
            "annotations": { "readOnlyHint": true },
        },
        {
            "name": "kanvas_ekspor",
            "description": "Write a design out to jarwo-export/ in the workspace. html: one file with every screen. react: a file per component taking its properties as parameters, a file per screen using them, the colour tokens in one stylesheet. presentasi: the screens (layar, or the first four of the page) in phone frames on a background colour, as one PNG, for the owner to see the set. Returns the folder and files, for you to read and bring into the project's code.",
            "inputSchema": { "type": "object", "properties": {
                "desain": { "type": "string" },
                "format": { "type": "string", "enum": ["html", "react", "presentasi", "prototype"] },
                "layar": { "type": "array", "items": { "type": "string" }, "description": "presentasi: which screens, in order." },
                "tema": { "type": "string", "enum": ["terang", "gelap"] },
                "latar": { "type": "string", "description": "presentasi: background colour, e.g. #e7e2d8." },
            }, "required": ["desain", "format"], "additionalProperties": false },
        },
        {
            "name": "kanvas_gaya",
            "description": "Concepts, style directions and screen patterns, so designs differ from each other. With desain and konsep (the kind of screen: dashboard, landing, home…): three concept cards for that design, dealt again each time it is asked (other cards when the owner wants another direction); pick one with the op {\"op\":\"concept\",\"pick\":\"B\"}. No arguments: the list of style directions (each with its colour strategy, type character and boldness). With arah: that direction in full; apply it with the op {\"op\":\"tokens\",\"direction\":\"<name>\"}, then adjust. With pola (home, list, detail, checkout, form, onboarding, dashboard, landing, status, settings, empty; empty string for the list): how that kind of screen is laid out: where the main action goes, what is seen first, which states it needs, a skeleton and the other layouts it has; with arketipe too, that layout's skeleton. With produk (food, shopping, travel, finance, dashboard, health, game, media, social, diary, education): the canvas features that suit it, with markup.",
            "inputSchema": { "type": "object", "properties": { "desain": { "type": "string" }, "konsep": { "type": "string" }, "gelap": { "type": "boolean", "description": "with konsep: the owner asked for a dark look" }, "platform": { "type": "string" }, "arah": { "type": "string" }, "pola": { "type": "string" }, "arketipe": { "type": "string" }, "produk": { "type": "string" } }, "additionalProperties": false },
            "annotations": { "readOnlyHint": true },
        },
        {
            "name": "kanvas_referensi",
            "description": "Reference pictures for a design, in this order: what the owner marked in it (with their notes), screenshots in the project's references/ folder, then the owner's library on this PC picked by tags (product 0.5 + platform 0.3 + mood 0.2, at least 0.6), equal scores in a different order each time with a bold picture among them; when nothing fits it gives no pictures, only the bar to meet in words. For a design with no screens yet it also deals three concept cards (pola names the kind of the first screen: dashboard, landing, home…). Call it before the first screen, with produk, platform and mood from the lists: product finance|health|shopping|services|food|travel|media|social|education|productivity|dashboard|other; platform phone|tablet|web|desktop; mood calm|warm|playful|premium|bold|friendly|serious|minimal. Then write op brief in kanvas_tulis: main = the one reference you follow strongly (palette, type character, hero composition), from = one detail from each of the others; never copy a layout whole, a brand or content; a note from the owner wins. beri_tag [{id, product, platform, mood, style, density, boldness (1 calm to 5 loud), archetype (the layout it shows)}] suggests tags for library pictures that have none (the owner confirms).",
            "inputSchema": { "type": "object", "properties": {
                "desain": { "type": "string" },
                "produk": { "type": "string" },
                "platform": { "type": "string" },
                "mood": { "type": "string", "description": "one or two, comma separated" },
                "pola": { "type": "string", "description": "the kind of the first screen, for the concept cards" },
                "gelap": { "type": "boolean", "description": "only when the owner asked for a dark look or dark mode: then concept cards may have a dark ground" },
                "beri_tag": { "type": "array", "items": { "type": "object" } },
            }, "required": ["desain"], "additionalProperties": false },
            "annotations": { "readOnlyHint": true },
        },
        {
            "name": "kanvas_nilai",
            "description": "A measured review of one screen: type sizes used, spacing off the 4/8 grid, colours not from tokens, small tap targets, ragged left edges, text contrast; and, for a bold concept, whether the screen carries it out (colour over the first viewport, the size of the biggest type, overlaps, weight to one side). Fix what it flags before calling the screen done.",
            "inputSchema": { "type": "object", "properties": {
                "desain": { "type": "string" },
                "layar": { "type": "string" },
            }, "required": ["desain", "layar"], "additionalProperties": false },
            "annotations": { "readOnlyHint": true },
        },
        {
            "name": "dev_cleanup",
            "description": "Disk clean-up for developers on the owner's Windows PC: finds EVERY rebuildable build/dependency folder (node_modules, Rust target, .venv/venv, __pycache__, .next, .gradle …) under root at any depth through Jarwo's MFT index, measures each, and advises hapus/pertimbangkan/simpan from when its project was last touched; also global caches (npm, pip, cargo …) when root covers them. Read-only and much faster than walking the disk yourself: use it instead of shell scans for this. For a whole drive pass root \"D:\\\\\". Show the result as one buddy-ui card: each folder the owner may move to the Recycle Bin gets \"path\" (exactly as returned) and \"recycle\":true; the owner presses the button, never delete these folders yourself. Give caches their clean command instead.",
            "inputSchema": { "type": "object", "properties": {
                "root": { "type": "string", "description": "a drive or folder, e.g. D:\\\\ or C:\\\\Users\\\\name" },
                "min_idle_days": { "type": "integer", "description": "days untouched before 'pertimbangkan', default 60" },
            }, "required": ["root"], "additionalProperties": false },
            "annotations": { "readOnlyHint": true },
        },
        {
            "name": "disk_usage",
            "description": "What fills a drive or folder on the owner's Windows PC: the biggest folders two levels down, the biggest files, big files untouched for over a year, and space per file type. One parallel walk, at most 60 s. Read-only. Use it instead of PowerShell Get-ChildItem -Recurse or any shell scan, which takes many minutes on a big drive; for build/dependency folders use dev_cleanup. Show the result as a buddy-ui card without recycle.",
            "inputSchema": { "type": "object", "properties": {
                "root": { "type": "string", "description": "a drive or folder, e.g. D:\\\\ or C:\\\\Users\\\\name" },
            }, "required": ["root"], "additionalProperties": false },
            "annotations": { "readOnlyHint": true },
        },
        {
            "name": "jev_putuskan",
            "description": "Ask Jev to pick one of your choices when you cannot decide from what you have (for example which product category a vague request is). Works only when the owner switched on Use Jev decisions for the design; otherwise it says so and you decide yourself. Jev only picks; an answer under 0.6 confidence is reported as ignored. Do not call it for every step.",
            "inputSchema": { "type": "object", "properties": {
                "desain": { "type": "string" },
                "pertanyaan": { "type": "string" },
                "pilihan": { "description": "the choices: a list of names, or {name: what it means}" },
                "konteks": { "type": "string" },
            }, "required": ["desain", "pertanyaan", "pilihan"], "additionalProperties": false },
            "annotations": { "readOnlyHint": true },
        },
    ])
}

/// One tool call, answered by Buddy. Never an Err: a failed call is a tool
/// result with isError, which the agent reads and works around.
fn call(params: &Value) -> Value {
    let name = params["name"].as_str().unwrap_or_default().to_string();
    let spec = SPEC_TOOLS.contains(&name.as_str());
    let draw = DRAW_TOOLS.contains(&name.as_str());
    let flow = FLOW_TOOLS.contains(&name.as_str());
    let pc = name == "dev_cleanup" || name == "disk_usage";
    if !spec && !draw && !pc && !flow && name != "tampilkan_desain" {
        return failed(&format!("alat tidak dikenal: {name}"));
    }
    let request = json!({
        "hook_event_name": if spec { "JarwoSpec" } else if flow { "JarwoFlow" } else if draw { "JarwoDraw" } else if pc { "JarwoPc" } else { "JarwoDesign" },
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
        assert_eq!(t.len(), 17);
        let names: Vec<&str> = t.iter().filter_map(|x| x["name"].as_str()).collect();
        assert!(names.contains(&"dev_cleanup"));
        for n in DRAW_TOOLS {
            assert!(names.contains(&n), "{n}");
        }
        assert_eq!(t[0]["name"], "tampilkan_desain");
        assert_eq!(t[1]["name"], "rencana_spec");
        assert_eq!(t[2]["name"], "tanya_pengguna");
        for n in FLOW_TOOLS {
            assert!(names.contains(&n), "{n}");
        }
        assert_eq!(t[7]["name"], "kanvas_baca");
        assert_eq!(t[8]["name"], "kanvas_tulis");
    }
}
