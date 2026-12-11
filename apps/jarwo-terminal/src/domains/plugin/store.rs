//! What is kept: the installed plugins, the team's sources, and the theme and
//! icons in use (`plugins.json`). Installed files live in `plugins/installed/<id>`,
//! copies of the team's repos in `plugins/sources/<name>`.

use std::path::PathBuf;
use std::sync::{Mutex, MutexGuard};

use serde::{Deserialize, Serialize};

use super::model::{Manifest, Origin};
use crate::infra::platform;

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Installed {
    pub id: String,
    pub origin: Origin,
    /// The repo's URL or the folder.
    pub source: String,
    /// Where it is inside `source` ("" at its root).
    #[serde(default)]
    pub path: String,
    #[serde(default)]
    pub commit: String,
    #[serde(default = "yes")]
    pub enabled: bool,
    /// What the owner allowed it (`Manifest::fingerprint`), "" for nothing yet.
    #[serde(default)]
    pub consent: String,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
pub struct Saved {
    #[serde(default)]
    pub installed: Vec<Installed>,
    /// The team's Git repos.
    #[serde(default)]
    pub sources: Vec<String>,
    /// Folders on this PC that hold plugins.
    #[serde(default)]
    pub folders: Vec<String>,
    /// The theme in use: "<plugin>/app:<theme>" or "<plugin>/term:<theme>", "" for Jarwo's own.
    #[serde(default)]
    pub theme: String,
    /// The file icons in use: "<plugin>/<theme>".
    #[serde(default)]
    pub icons: String,
}

fn yes() -> bool {
    true
}

impl Installed {
    /// Its files: a folder's own place, or the copy Jarwo made.
    pub fn dir(&self) -> PathBuf {
        match self.origin {
            Origin::Folder if self.path.is_empty() => PathBuf::from(&self.source),
            Origin::Folder => PathBuf::from(&self.source).join(&self.path),
            _ => installed_dir().join(&self.id),
        }
    }

    /// The owner allowed what it asks for now.
    pub fn allowed(&self, m: &Manifest) -> bool {
        !m.asks() || self.consent == m.fingerprint()
    }
}

pub fn root() -> PathBuf {
    platform::state_dir().join("plugins")
}

/// What a plugin keeps of its own (data.rs).
pub fn data_dir(id: &str) -> PathBuf {
    root().join("data").join(id)
}

pub fn installed_dir() -> PathBuf {
    root().join("installed")
}

pub fn sources_dir() -> PathBuf {
    root().join("sources")
}

/// One change at a time, installs included.
pub fn lock() -> MutexGuard<'static, ()> {
    static LOCK: Mutex<()> = Mutex::new(());
    LOCK.lock().unwrap_or_else(|e| e.into_inner())
}

fn file() -> PathBuf {
    platform::config_dir().join("plugins.json")
}

pub fn load() -> Saved {
    std::fs::read(file()).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default()
}

/// Writes it; call with `lock()` held.
pub fn save(saved: &Saved) -> Result<(), String> {
    let file = file();
    if let Some(dir) = file.parent() {
        std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    platform::atomic_write(&file, &serde_json::to_vec_pretty(saved).map_err(|e| e.to_string())?, "plugins")
}

/// The plugin a choice ("<plugin>/…") names.
fn owner(choice: &str) -> &str {
    choice.split('/').next().unwrap_or_default()
}

/// Forgets a theme or icons of a plugin that is off or gone.
pub fn drop_choices(saved: &mut Saved, id: &str) {
    if owner(&saved.theme) == id {
        saved.theme.clear();
    }
    if owner(&saved.icons) == id {
        saved.icons.clear();
    }
}

pub fn enable(id: &str, on: bool) -> Result<(), String> {
    let _guard = lock();
    let mut saved = load();
    saved.installed.iter_mut().find(|p| p.id == id).ok_or("Plugin ini tidak terpasang")?.enabled = on;
    if !on {
        drop_choices(&mut saved, id);
    }
    save(&saved)
}

/// The owner allows what a plugin asks for now.
pub fn allow(id: &str) -> Result<(), String> {
    let _guard = lock();
    let mut saved = load();
    let p = saved.installed.iter_mut().find(|p| p.id == id).ok_or("Plugin ini tidak terpasang")?;
    p.consent = Manifest::load(&p.dir())?.fingerprint();
    p.enabled = true;
    save(&saved)
}

/// The theme ("theme") or the file icons ("icons") to use; "" goes back to Jarwo's own.
pub fn choose(what: &str, choice: &str) -> Result<(), String> {
    let _guard = lock();
    let mut saved = load();
    if !choice.is_empty() && !saved.installed.iter().any(|p| p.enabled && p.id == owner(choice)) {
        return Err("Plugin ini tidak terpasang atau sedang mati".into());
    }
    match what {
        "theme" => saved.theme = choice.into(),
        "icons" => saved.icons = choice.into(),
        _ => return Err("pilihan tidak dikenal".into()),
    }
    save(&saved)
}
