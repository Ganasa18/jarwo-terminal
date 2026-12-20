//! Picture cards in the conversation, for the PC chat and the phone alike: a
//! diagram an agent wrote (diagram_tulis answers with a `[diagram:…]` marker)
//! and the spec documents it wrote in a turn (`docs/spec/<slug>/*.md`). The
//! card goes on the step that made it, as `card`:
//!
//! ```json
//! { "kind": "diagram" | "spec", "title": "…", "name": "…", "root": "<workspace>",
//!   "images": [{ "path": "<absolute .png>", "name": "PRD.md" }], "pending": 0,
//!   "shapes": 8, "lines": 7, "sequence": false,        // diagram
//!   "stage": "menulis", "docs": ["PRD.md", "USER_FLOW.md"] }  // spec
//! ```
//!
//! `pending` counts pictures the window is still drawing; they come in a
//! later transcript (its version follows `previews::generation()`).
//!
//! `open_card` (the phone's "Buka di PC") opens a card's page in the window.

use std::collections::HashMap;
use std::path::Path;

use serde_json::{json, Value};

use crate::domains::spec;
use crate::domains::workspace::docs::{self, DIAGRAM};
use crate::domains::workspace::files::plain_path;

/// The phone's "Buka di PC": `{ kind, name, root, doc? }` → the window shows
/// that diagram or blueprint (and document) on its page.
pub fn open(req: &super::Request) -> Value {
    let (kind, name, root, doc) = (req.text("kind"), req.text("name"), req.text("root"), req.text("doc"));
    let known = crate::domains::workspace::projects::workspaces().iter().any(|w| same_path(&w.path, &root));
    let doc_ok = doc.is_empty() || (doc.to_lowercase().ends_with(".md") && !doc.contains(['/', '\\']) && !doc.contains(".."));
    if !matches!(kind.as_str(), "diagram" | "spec") || !docs::valid_name(&name) || !known || !doc_ok {
        return super::error(&req.request_id, "kartu tidak dikenal di PC ini");
    }
    crate::domains::session::sessions::to_window("open-card", json!({ "kind": kind, "name": name, "root": root, "docs": if doc.is_empty() { vec![] } else { vec![doc] } }));
    json!({ "type": "open_card", "request_id": req.request_id, "ok": true })
}

fn same_path(a: &str, b: &str) -> bool {
    let norm = |p: &str| p.replace('\\', "/").trim_end_matches('/').to_lowercase();
    !b.is_empty() && norm(a) == norm(b)
}

/// At most this many documents' pictures on one spec card.
const MAX_DOCS: usize = 4;

pub fn attach(items: &mut [Value], root: &Path) {
    let root_text = plain_path(&root.display().to_string());
    // Spec documents written in the current turn: slug → (step that wrote last, files).
    let mut turn: Vec<(String, usize, Vec<String>)> = Vec::new();
    let finish = |items: &mut [Value], turn: &mut Vec<(String, usize, Vec<String>)>| {
        for (slug, at, files) in turn.drain(..) {
            if let Some(card) = spec_card(root, &root_text, &slug, &files) {
                items[at]["card"] = card;
            }
        }
    };
    for i in 0..items.len() {
        if items[i]["k"] == "user" {
            finish(items, &mut turn);
            continue;
        }
        if items[i]["k"] != "tool" {
            continue;
        }
        if let Some((name, picture)) = diagram_marker(items[i]["result"].as_str().unwrap_or_default()) {
            items[i]["card"] = diagram_card(root, &root_text, &name, &picture);
            continue;
        }
        if !writes(items[i]["name"].as_str().unwrap_or_default()) {
            continue;
        }
        for (slug, file) in spec_docs(items[i]["text"].as_str().unwrap_or_default()) {
            match turn.iter_mut().find(|(s, _, _)| *s == slug) {
                Some(entry) => {
                    entry.1 = i;
                    if !entry.2.contains(&file) {
                        entry.2.push(file);
                    }
                }
                None => turn.push((slug, i, vec![file])),
            }
        }
    }
    finish(items, &mut turn);
}

/// `[diagram:<name> @ <workspace-relative .png>]` in diagram_tulis's answer.
fn diagram_marker(result: &str) -> Option<(String, String)> {
    let rest = &result[result.find("[diagram:")? + "[diagram:".len()..];
    let inner = &rest[..rest.find(']')?];
    let (name, picture) = inner.split_once(" @ ")?;
    let (name, picture) = (name.trim(), picture.trim());
    if !docs::valid_name(name) || !picture.ends_with(".png") || picture.contains("..") {
        return None;
    }
    Some((name.to_string(), picture.to_string()))
}

fn diagram_card(root: &Path, root_text: &str, name: &str, picture: &str) -> Value {
    let doc = docs::load(root, &DIAGRAM, name).unwrap_or(Value::Null);
    let path = root.join(picture);
    let images: Vec<Value> = if path.is_file() {
        vec![json!({ "path": path.to_string_lossy(), "name": format!("{name}.diag") })]
    } else {
        Vec::new()
    };
    json!({
        "kind": "diagram", "title": name, "name": name, "root": root_text, "images": images, "pending": 0,
        "shapes": doc["nodes"].as_array().map_or(0, Vec::len),
        "lines": doc["edges"].as_array().map_or(0, Vec::len),
        "sequence": doc["sequence"].is_string(),
    })
}

fn spec_card(root: &Path, root_text: &str, slug: &str, files: &[String]) -> Option<Value> {
    let state: Value = serde_json::from_str(&std::fs::read_to_string(root.join("docs/spec").join(slug).join("spec.json")).ok()?).ok()?;
    let title = state["name"].as_str().filter(|s| !s.is_empty()).unwrap_or(slug).to_string();
    let mut images = Vec::new();
    let mut pending = 0;
    for file in files.iter().take(MAX_DOCS) {
        match spec::preview::picture(root, slug, file, &title) {
            Some(path) => images.push(json!({ "path": path.to_string_lossy(), "name": file })),
            None if root.join("docs/spec").join(slug).join(file).is_file() => pending += 1,
            None => {}
        }
    }
    Some(json!({
        "kind": "spec", "title": title, "name": title, "root": root_text, "images": images, "pending": pending,
        "stage": state["stage"].as_str().unwrap_or_default(), "docs": files,
    }))
}

/// A step that writes files (each CLI's names; MCP prefixes aside).
fn writes(name: &str) -> bool {
    let name = name.to_lowercase();
    let name = name.rsplit("__").next().unwrap_or(&name);
    matches!(name, "write" | "edit" | "multiedit" | "file_change" | "apply_patch" | "patch" | "create_file" | "str_replace_based_edit_tool" | "write_file" | "edit_file")
}

/// The spec documents a step's input names: `docs/spec/<slug>/<FILE>.md`, any separator.
fn spec_docs(text: &str) -> Vec<(String, String)> {
    let text = text.replace("\\\\", "/").replace('\\', "/");
    let mut out: Vec<(String, String)> = Vec::new();
    let mut seen: HashMap<(String, String), ()> = HashMap::new();
    let mut rest = text.as_str();
    while let Some(at) = rest.find("docs/spec/") {
        rest = &rest[at + "docs/spec/".len()..];
        let Some((slug, after)) = rest.split_once('/') else { break };
        let file: String = after.chars().take_while(|c| !matches!(c, '"' | '\'' | '`' | ' ' | '\n' | '\r' | ',' | '}' | ')' | '/' | ':')).collect();
        let valid_slug = !slug.is_empty() && !slug.contains(['"', ' ', '\n']) && slug != "." && slug != "..";
        if valid_slug && file.len() > 3 && file.to_lowercase().ends_with(".md") && seen.insert((slug.to_string(), file.clone()), ()).is_none() {
            out.push((slug.to_string(), file));
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_the_diagram_marker() {
        let r = "Saved \"alur backup\" as a flow. [diagram:alur backup @ .jarwo/previews/diagram-alur-backup-1.png]";
        assert_eq!(diagram_marker(r), Some(("alur backup".into(), ".jarwo/previews/diagram-alur-backup-1.png".into())));
        assert_eq!(diagram_marker("Saved \"x\"."), None);
        assert_eq!(diagram_marker("[diagram:x @ ../../secret.png]"), None);
        assert_eq!(diagram_marker("[diagram:{id}]"), None);
    }

    #[test]
    fn finds_spec_documents_in_inputs() {
        let claude = r#"{"file_path":"D:\\Dev\\app\\docs\\spec\\backup-dlmodule\\PRD.md","content":"PRD body"}"#;
        assert_eq!(spec_docs(claude), vec![("backup-dlmodule".into(), "PRD.md".into())]);
        let codex = r#"{"path":"docs/spec/crm/USER_FLOW.md","add":3,"del":0}"#;
        assert_eq!(spec_docs(codex), vec![("crm".into(), "USER_FLOW.md".into())]);
        assert!(spec_docs(r#"{"file_path":"docs/spec/crm/spec.json"}"#).is_empty());
        assert!(spec_docs(r#"{"file_path":"src/main.rs"}"#).is_empty());
    }

    #[test]
    fn workspace_paths_match_whatever_the_separator() {
        assert!(same_path(r"D:\Dev\my-app", "d:/dev/my-app/"));
        assert!(!same_path(r"D:\Dev\my-app", ""));
        assert!(!same_path(r"D:\Dev\my-app", r"D:\Dev\other"));
    }

    #[test]
    fn only_writing_steps_count() {
        assert!(writes("Write") && writes("file_change") && writes("mcp__x__edit"));
        assert!(!writes("Read") && !writes("Grep") && !writes("Bash"));
    }

    #[test]
    fn spec_card_goes_on_the_last_write_of_the_turn() {
        let root = std::env::temp_dir().join(format!("jarwo-cards-{}", std::process::id()));
        let dir = root.join("docs/spec/backup");
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("spec.json"), r#"{"name":"Backup","stage":"menulis"}"#).unwrap();
        std::fs::write(dir.join("PRD.md"), "# PRD").unwrap();
        let mut items = vec![
            json!({ "k": "user", "text": "tulis PRD" }),
            json!({ "k": "tool", "name": "Write", "text": r#"{"file_path":"docs/spec/backup/PRD.md"}"#, "result": "" }),
            json!({ "k": "tool", "name": "Read", "text": r#"{"file_path":"docs/spec/backup/PRD.md"}"#, "result": "" }),
            json!({ "k": "tool", "name": "Write", "text": r#"{"file_path":"docs/spec/backup/USER_FLOW.md"}"#, "result": "" }),
            json!({ "k": "agent", "text": "selesai" }),
        ];
        attach(&mut items, &root);
        assert!(items[1].get("card").is_none() && items[2].get("card").is_none());
        let card = &items[3]["card"];
        assert_eq!(card["kind"], "spec");
        assert_eq!(card["title"], "Backup");
        assert_eq!(card["docs"], json!(["PRD.md", "USER_FLOW.md"]));
        // PRD.md is asked of the window (no picture yet); USER_FLOW.md does not exist.
        assert_eq!(card["pending"], 1);
        let _ = std::fs::remove_dir_all(root);
    }
}
