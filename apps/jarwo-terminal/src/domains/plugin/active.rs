//! The plugins in use: installed, on, and allowed by the owner. Only these
//! get panels, commands, events or a worker.

use std::path::PathBuf;

use serde_json::{json, Map, Value};

use super::model::{Fail, Manifest};
use super::{frames, host, store};

pub struct Active {
    pub id: String,
    pub dir: PathBuf,
    pub manifest: Manifest,
}

impl Active {
    pub fn can(&self, capability: &str) -> bool {
        self.manifest.capabilities.iter().any(|c| c == capability)
    }

    pub fn needs(&self, capability: &str) -> Result<(), Fail> {
        if self.can(capability) {
            return Ok(());
        }
        Err(Fail::new("capability_denied", format!("plugin ini tidak meminta izin {capability}")))
    }

    /// The manifest lists this event or hook.
    pub fn listens(&self, kind: &str, key: &str, name: &str) -> bool {
        self.manifest.list(kind).iter().any(|e| e[key] == name || e == name)
    }
}

fn active(p: store::Installed) -> Option<Active> {
    let dir = p.dir();
    let manifest = Manifest::load(&dir).ok()?;
    (p.enabled && p.allowed(&manifest)).then_some(Active { id: p.id, dir, manifest })
}

pub fn all() -> Vec<Active> {
    store::load().installed.into_iter().filter_map(active).collect()
}

pub fn one(id: &str) -> Result<Active, Fail> {
    let found = store::load().installed.into_iter().find(|p| p.id == id).and_then(active);
    found.ok_or_else(|| Fail::new("consent_required", "plugin ini mati, atau belum diizinkan"))
}

/// What the plugins in use add to the window.
pub fn contributions() -> Value {
    const KINDS: [&str; 6] = ["panels", "commands", "keybindings", "statusBarItems", "customEditors", "newFiles"];
    let one = |p: Active| {
        let lists: Map<String, Value> = KINDS.iter().map(|k| (k.to_string(), json!(p.manifest.list(k)))).collect();
        json!({
            "id": p.id,
            "name": p.manifest.name,
            "version": p.manifest.version,
            "origin": frames::origin(&p.id),
            "dir": p.dir,
            "worker": p.manifest.main.is_some(),
            "savesHook": p.listens("hooks", "event", "editor.save.before"),
            "contributes": lists,
        })
    };
    json!({ "plugins": all().into_iter().map(one).collect::<Vec<_>>(), "status": host::status() })
}
