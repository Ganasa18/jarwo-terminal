//! What the plugins in use put into the window: the chosen theme and file
//! icons, and the code languages of every plugin that is on.

use std::collections::{BTreeSet, HashMap};
use std::path::Path;

use serde::Serialize;
use serde_json::Value;

use super::model::{read, read_json, Manifest};
use super::store;

const MAX_THEME: u64 = 256 * 1024;
const MAX_GRAMMAR: u64 = 1024 * 1024;
const MAX_CONFIG: u64 = 64 * 1024;
const MAX_ICON: u64 = 64 * 1024;
const MAX_ICONS: usize = 600;

#[derive(Serialize)]
pub struct Theme {
    pub name: String,
    /// "light" or "dark".
    pub base: String,
    /// Orca's app theme file, or null when only the terminal is coloured.
    pub app: Value,
    /// Orca's terminal palette, or null.
    pub terminal: Value,
}

#[derive(Serialize)]
pub struct Icons {
    /// Orca's icon theme file: names and extensions to SVG paths.
    pub map: Value,
    /// SVG path → its text.
    pub files: HashMap<String, String>,
}

#[derive(Serialize)]
pub struct Syntax {
    /// Its plugin: a grammar includes only those of the same plugin.
    plugin: String,
    /// Unique among plugins.
    id: String,
    title: String,
    scope: String,
    grammar: Value,
    configuration: Value,
    extensions: Vec<String>,
    filenames: Vec<String>,
}

#[derive(Default, Serialize)]
pub struct Content {
    pub theme: Option<Theme>,
    pub icons: Option<Icons>,
    pub syntaxes: Vec<Syntax>,
}

fn entry<'a>(m: &'a Manifest, kind: &str, id: &str) -> Option<&'a Value> {
    m.list(kind).iter().find(|t| t["id"] == id)
}

fn title(v: &Value) -> String {
    v["title"].as_str().or(v["label"].as_str()).unwrap_or_default().to_string()
}

fn base(v: &Value) -> String {
    if v == "light" { "light" } else { "dark" }.into()
}

fn theme(dir: &Path, m: &Manifest, choice: &str) -> Option<Theme> {
    let load = |t: &Value| read_json(dir, t["path"].as_str()?, MAX_THEME).ok();
    if let Some(id) = choice.strip_prefix("term:") {
        let t = entry(m, "terminalThemes", id)?;
        let terminal = load(t)?;
        return Some(Theme { name: title(t), base: base(&terminal["mode"]), app: Value::Null, terminal });
    }
    let t = entry(m, "themes", choice.strip_prefix("app:")?)?;
    let app = load(t)?;
    // Its terminal palette: the one of the same id or name.
    let pair = m.list("terminalThemes").iter().find(|x| x["id"] == t["id"] || title(x) == title(t));
    Some(Theme { name: title(t), base: base(&app["base"]), terminal: pair.and_then(load).unwrap_or(Value::Null), app })
}

/// The SVG paths an icon theme names.
fn svg_paths(map: &Value) -> BTreeSet<String> {
    ["icons", "fileNames", "fileExtensions", "folderNames", "folderNamesExpanded"]
        .iter()
        .filter_map(|k| map[*k].as_object())
        .flat_map(|o| o.values())
        .filter_map(Value::as_str)
        .filter(|p| p.to_lowercase().ends_with(".svg"))
        .map(str::to_string)
        .collect()
}

fn icons(dir: &Path, m: &Manifest, id: &str) -> Option<Icons> {
    let map = read_json(dir, entry(m, "iconThemes", id)?["path"].as_str()?, MAX_THEME).ok()?;
    let text = |p: &str| String::from_utf8(read(dir, p, MAX_ICON).ok()?).ok();
    let files = svg_paths(&map).into_iter().take(MAX_ICONS).filter_map(|p| text(&p).map(|t| (p, t))).collect();
    Some(Icons { map, files })
}

fn words(v: &Value) -> Vec<String> {
    v.as_array().into_iter().flatten().filter_map(Value::as_str).map(str::to_lowercase).take(64).collect()
}

fn syntaxes(dir: &Path, m: &Manifest, plugin: &str) -> Vec<Syntax> {
    let one = |s: &Value| {
        Some(Syntax {
            plugin: plugin.into(),
            id: format!("{plugin}-{}", s["id"].as_str()?),
            title: title(s),
            scope: s["scopeName"].as_str()?.into(),
            grammar: read_json(dir, s["path"].as_str()?, MAX_GRAMMAR).ok()?,
            configuration: s["configuration"].as_str().and_then(|p| read_json(dir, p, MAX_CONFIG).ok()).unwrap_or(Value::Null),
            extensions: words(&s["extensions"]),
            filenames: words(&s["filenames"]),
        })
    };
    m.list("syntaxes").iter().take(16).filter_map(one).collect()
}

pub fn load() -> Content {
    let saved = store::load();
    let mut out = Content::default();
    for p in saved.installed.iter().filter(|p| p.enabled) {
        let dir = p.dir();
        let Ok(m) = Manifest::load(&dir) else { continue };
        let of = |choice: &str| choice.strip_prefix(&p.id).and_then(|r| r.strip_prefix('/')).map(str::to_string);
        if let Some(c) = of(&saved.theme) {
            out.theme = theme(&dir, &m, &c);
        }
        if let Some(c) = of(&saved.icons) {
            out.icons = icons(&dir, &m, &c);
        }
        out.syntaxes.extend(syntaxes(&dir, &m, &p.id));
    }
    out
}
