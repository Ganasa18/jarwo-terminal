//! "Buat plugin": a folder with a working plugin of the parts the owner
//! picked, added as one of their folders and installed, so it can be changed
//! and tried right away.

use std::path::{Path, PathBuf};

use serde::Deserialize;
use serde_json::{json, Map, Value};

use super::model::{safe_id, Origin, MANIFEST};
use super::{install, mine, store};
use crate::domains::workspace::worktrees::slug;

#[derive(Deserialize)]
pub struct New {
    name: String,
    /// The folder the plugin's own folder goes into.
    folder: String,
    /// "theme", "icons", "panel", "mcp" or "worker".
    parts: Vec<String>,
}

const PANEL: &str = include_str!("template/panel.html");
const WORKER: &str = include_str!("template/main.mjs");
const MCP: &str = include_str!("template/server.mjs");
const THEME: &str = include_str!("template/theme.json");
const TERMINAL: &str = include_str!("template/terminal.json");
const README: &str = include_str!("template/README.md");

fn manifest(id: &str, n: &New, dir: &Path) -> (Value, Vec<(&'static str, String)>) {
    let has = |part: &str| n.parts.iter().any(|p| p == part);
    let (mut contributes, mut files, mut capabilities) = (Map::new(), Vec::new(), Vec::new());
    if has("theme") {
        contributes.insert("themes".into(), json!([{ "id": "main", "title": n.name, "path": "themes/main.json" }]));
        contributes.insert("terminalThemes".into(), json!([{ "id": "main", "title": n.name, "path": "themes/terminal.json" }]));
        files.extend([("themes/main.json", THEME.to_string()), ("themes/terminal.json", TERMINAL.to_string())]);
    }
    if has("icons") {
        let icon = |color: &str| format!(r#"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><path fill="{color}" d="M3 1h7l3 3v11H3z"/></svg>"#);
        contributes.insert("iconThemes".into(), json!([{ "id": "main", "title": n.name, "path": "icons/icons.json" }]));
        let map = json!({ "icons": { "file": "icons/file.svg" }, "fileExtensions": { "md": "icons/doc.svg" } });
        files.extend([("icons/icons.json", serde_json::to_string_pretty(&map).unwrap_or_default()), ("icons/file.svg", icon("#8a93a3")), ("icons/doc.svg", icon("#5aa2ff"))]);
    }
    if has("panel") {
        contributes.insert("panels".into(), json!([{ "id": "main", "title": n.name, "icon": "blocks", "entry": "panel/index.html" }]));
        capabilities.extend(["workspace:read", "notifications:show"]);
        files.push(("panel/index.html", PANEL.replace("__NAME__", &escape(&n.name))));
    }
    if has("worker") {
        contributes.insert("commands".into(), json!([{ "id": "hello", "title": format!("{}: halo", n.name) }]));
        contributes.insert("statusBarItems".into(), json!([{ "id": "main", "text": n.name, "icon": "puzzle", "command": "hello" }]));
        contributes.insert("events".into(), json!([{ "on": "agent.status.changed" }]));
        capabilities.extend(["agent:read", "notifications:show"]);
        files.push(("main.mjs", WORKER.to_string()));
    }
    if has("mcp") {
        // An agent starts it from any folder, so its place is written in full.
        let server = dir.join("mcp").join("server.mjs").display().to_string();
        contributes.insert("mcpServers".into(), json!([{ "name": "tools", "command": "node", "args": [server] }]));
        files.push(("mcp/server.mjs", MCP.to_string()));
    }
    let execution = match () {
        _ if has("worker") => "trusted-worker",
        _ if has("panel") => "sandboxed-ui",
        _ if has("mcp") => "declarative",
        _ => "data",
    };
    capabilities.sort();
    capabilities.dedup();
    let mut m = json!({
        "manifestVersion": 2,
        "pluginApi": 1,
        "id": id,
        "name": n.name,
        "version": "0.1.0",
        "description": format!("Plugin {} untuk Jarwo Terminal.", n.name),
        "execution": execution,
        "capabilities": capabilities.iter().map(|c| json!({ "kind": c })).collect::<Vec<_>>(),
        "contributes": contributes,
    });
    if has("worker") {
        m["main"] = json!("main.mjs");
    }
    files.push(("README.md", README.replace("__NAME__", &n.name)));
    (m, files)
}

fn escape(text: &str) -> String {
    text.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;")
}

/// Writes the plugin and installs it; its folder.
pub fn create(new: New) -> Result<PathBuf, String> {
    let name: String = new.name.trim().chars().take(60).collect();
    let new = New { name, ..new };
    let id = slug(&new.name).replace('/', "-");
    if new.name.is_empty() || !safe_id(&id) {
        return Err("Beri nama plugin dengan huruf atau angka.".into());
    }
    if new.parts.is_empty() {
        return Err("Pilih paling tidak satu isi plugin.".into());
    }
    let parent = Path::new(new.folder.trim());
    if !parent.is_absolute() || !parent.is_dir() {
        return Err("Pilih folder tempat plugin disimpan.".into());
    }
    let dir = parent.join(&id);
    if dir.exists() {
        return Err(format!("Folder {} sudah ada.", dir.display()));
    }
    let (manifest, mut files) = manifest(&id, &new, &dir);
    files.push((MANIFEST, serde_json::to_string_pretty(&manifest).map_err(|e| e.to_string())?));
    for (path, text) in files {
        let file = dir.join(path);
        std::fs::create_dir_all(file.parent().unwrap_or(&dir)).map_err(|e| e.to_string())?;
        std::fs::write(file, text).map_err(|e| e.to_string())?;
    }
    let source = crate::domains::workspace::files::plain_path(&dir.display().to_string());
    mine::add_folder(&source)?;
    let full = format!("local.{id}");
    install::install(Origin::Folder, &full, &source, None)?;
    // The owner's own plugin, from Jarwo's own template.
    store::allow(&full)?;
    Ok(PathBuf::from(source))
}

/// What an agent is told when it is asked to build the plugin.
pub fn task(dir: &Path, wish: &str) -> String {
    format!(
        "Buat plugin Jarwo Terminal di folder {}. Kerangkanya sudah ada; baca README.md dan orca-plugin.json di sana dulu. Yang diminta: {}. Ubah hanya file di folder itu, dan jangan commit.",
        dir.display(),
        wish.split_whitespace().collect::<Vec<_>>().join(" ")
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_new_plugin_has_the_parts_picked() {
        let new = New { name: "Alat Tim".into(), folder: String::new(), parts: vec!["panel".into(), "worker".into()] };
        let (m, files) = manifest("alat-tim", &new, Path::new("C:/x"));
        assert_eq!(m["execution"], "trusted-worker");
        assert_eq!(m["main"], "main.mjs");
        assert!(m["contributes"]["panels"].is_array() && m["contributes"]["themes"].is_null());
        assert!(files.iter().any(|(p, _)| *p == "panel/index.html"));
        assert!(serde_json::from_str::<Value>(THEME).is_ok() && serde_json::from_str::<Value>(TERMINAL).is_ok());
    }
}
