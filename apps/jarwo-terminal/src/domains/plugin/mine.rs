//! Plugin saya: what is installed, and what the team's repos and folders hold
//! that could be.

use std::collections::HashMap;
use std::path::{Path, PathBuf};

use serde::Serialize;

use super::install::{pull, source_dir};
use super::model::{find, Item, Manifest, Origin, Support};
use super::{catalog, store};

/// An installed plugin.
#[derive(Serialize)]
pub struct Mine {
    #[serde(flatten)]
    item: Item,
    enabled: bool,
    /// It waits for the owner's permission.
    asks: bool,
    /// A newer version, "" when there is none.
    update: String,
    /// Its files cannot be read.
    error: String,
    /// What can be chosen of it: ["app:dusk", "Dusk"].
    themes: Vec<(String, String)>,
    icons: Vec<(String, String)>,
}

/// A team's repo or folder, and the plugins in it that are not installed.
#[derive(Serialize)]
pub struct Place {
    origin: Origin,
    source: String,
    error: String,
    plugins: Vec<Item>,
}

#[derive(Serialize)]
pub struct Overview {
    installed: Vec<Mine>,
    places: Vec<Place>,
    /// The theme and the file icons in use (store.rs).
    theme: String,
    icons: String,
}

/// "acme" of https://github.com/acme/plugins: who a Git plugin is from.
fn publisher(url: &str) -> String {
    let path = url.trim_end_matches('/').replace(':', "/");
    let name: String = path.rsplit('/').nth(1).unwrap_or_default().chars().take(60).map(|c| if c.is_ascii_alphanumeric() { c.to_ascii_lowercase() } else { '-' }).collect();
    let name = name.trim_matches('-');
    if name.is_empty() { "tim".into() } else { name.into() }
}

/// A plugin's id here: who it is from, then its own id.
fn full_id(origin: Origin, source: &str, id: &str) -> String {
    if origin == Origin::Folder {
        format!("local.{id}")
    } else {
        format!("{}.{id}", publisher(source))
    }
}

fn place_dir(origin: Origin, source: &str) -> PathBuf {
    if origin == Origin::Folder {
        PathBuf::from(source)
    } else {
        source_dir(source)
    }
}

/// Where a plugin is in a source, and its manifest.
pub(super) fn locate(origin: Origin, source: &str, id: &str) -> Result<(String, Manifest), String> {
    find(&place_dir(origin, source)).into_iter().find(|(_, m)| full_id(origin, source, &m.id) == id).ok_or_else(|| "Plugin ini sudah tidak ada di sumbernya".into())
}

/// The entries of a list as choices: its id after `prefix`, and its title.
fn choices(m: &Manifest, kind: &str, prefix: &str) -> Vec<(String, String)> {
    m.list(kind)
        .iter()
        .filter_map(|t| {
            let id = t["id"].as_str()?;
            let title = t["title"].as_str().or(t["label"].as_str()).unwrap_or(id);
            Some((format!("{prefix}{id}"), title.to_string()))
        })
        .collect()
}

fn mine(p: &store::Installed, newest: Option<&String>) -> Mine {
    match Manifest::load(&p.dir()) {
        Ok(m) => {
            let mut themes = choices(&m, "themes", "app:");
            // A terminal theme that goes with an app theme comes along with it (content.rs).
            let alone: Vec<_> = choices(&m, "terminalThemes", "term:").into_iter().filter(|t| !themes.iter().any(|a| a.0[4..] == t.0[5..] || a.1 == t.1)).collect();
            themes.extend(alone);
            Mine {
                enabled: p.enabled,
                asks: !p.allowed(&m),
                update: newest.filter(|v| **v != m.version).cloned().unwrap_or_default(),
                error: String::new(),
                themes,
                icons: choices(&m, "iconThemes", ""),
                item: m.item(p.id.clone(), p.origin, p.source.clone()),
            }
        }
        Err(error) => Mine {
            item: Item { id: p.id.clone(), name: p.id.clone(), description: String::new(), version: String::new(), origin: p.origin, source: p.source.clone(), kinds: vec![], capabilities: vec![], runs_code: false, missing: vec![], support: Support::No, cover: false },
            enabled: p.enabled,
            asks: false,
            update: String::new(),
            error,
            themes: vec![],
            icons: vec![],
        },
    }
}

/// Everything on the Plugin saya tab. `again` reads the team's repos anew first.
pub fn overview(again: bool) -> Overview {
    let _guard = store::lock();
    let saved = store::load();
    let mut places = Vec::new();
    let mut newest = HashMap::new();
    for (origin, source) in saved.sources.iter().map(|s| (Origin::Git, s)).chain(saved.folders.iter().map(|s| (Origin::Folder, s))) {
        let dir = place_dir(origin, source);
        let mut error = String::new();
        if origin == Origin::Git && again {
            error = pull(source).err().unwrap_or_default();
        } else if !dir.is_dir() {
            error = if origin == Origin::Git { "Belum diambil. Tekan Pindai ulang." } else { "Folder tidak ada" }.into();
        }
        let mut plugins = Vec::new();
        for (_, m) in find(&dir) {
            let id = full_id(origin, source, &m.id);
            if saved.installed.iter().any(|p| p.id == id) {
                newest.insert(id, m.version.clone());
            } else {
                plugins.push(m.item(id, origin, source.clone()));
            }
        }
        places.push(Place { origin, source: source.clone(), error, plugins });
    }
    let from_orca = saved.installed.iter().any(|p| matches!(p.origin, Origin::Orca | Origin::Community));
    let listed = if from_orca { catalog::known_versions() } else { HashMap::new() };
    let installed = saved.installed.iter().map(|p| mine(p, if matches!(p.origin, Origin::Git | Origin::Folder) { newest.get(&p.id) } else { listed.get(&p.id) })).collect();
    Overview { installed, places, theme: saved.theme, icons: saved.icons }
}

/// Only addresses git fetches over the network, with nothing that reads as an option or a login.
pub(super) fn valid_url(url: &str) -> bool {
    let ok = url.starts_with("https://") || url.starts_with("ssh://") || (url.starts_with("git@") && url.contains(':'));
    // A password in the address would be kept in plain text.
    let host = url.strip_prefix("https://").and_then(|r| r.split('/').next()).unwrap_or_default();
    ok && !host.contains('@') && url.len() < 300 && !url.chars().any(|c| c.is_whitespace() || c.is_control())
}

/// Adds a team's Git repo; it has to hold at least one plugin.
pub fn add_source(url: &str) -> Result<(), String> {
    let url = url.trim().trim_end_matches('/');
    if !valid_url(url) {
        return Err("Tulis alamat Git yang diawali https:// atau git@, tanpa kata sandi di dalamnya.".into());
    }
    let _guard = store::lock();
    let mut saved = store::load();
    if saved.sources.iter().any(|s| s == url) {
        return Ok(());
    }
    pull(url).map_err(|e| format!("Repo tidak bisa diambil: {e}"))?;
    if find(&source_dir(url)).is_empty() {
        let _ = std::fs::remove_dir_all(source_dir(url));
        return Err("Tidak ada plugin (orca-plugin.json) di repo ini.".into());
    }
    saved.sources.push(url.into());
    store::save(&saved)
}

/// Adds a folder on this PC; it has to hold at least one plugin.
pub fn add_folder(path: &str) -> Result<(), String> {
    let path = crate::domains::workspace::files::plain_path(path.trim());
    if find(Path::new(&path)).is_empty() {
        return Err("Tidak ada plugin (orca-plugin.json) di folder ini.".into());
    }
    let _guard = store::lock();
    let mut saved = store::load();
    if !saved.folders.contains(&path) {
        saved.folders.push(path);
    }
    store::save(&saved)
}

/// Forgets a repo or folder. What was installed from a repo stays; a folder's plugins are read in place, so they go.
pub fn remove_source(source: &str) -> Result<(), String> {
    let _guard = store::lock();
    let mut saved = store::load();
    if saved.sources.iter().any(|s| s == source) {
        saved.sources.retain(|s| s != source);
        let _ = std::fs::remove_dir_all(source_dir(source));
    }
    if saved.folders.iter().any(|s| s == source) {
        saved.folders.retain(|s| s != source);
        let gone: Vec<String> = saved.installed.iter().filter(|p| p.origin == Origin::Folder && p.source == source).map(|p| p.id.clone()).collect();
        saved.installed.retain(|p| !gone.contains(&p.id));
        for id in gone {
            store::drop_choices(&mut saved, &id);
        }
    }
    store::save(&saved)
}
