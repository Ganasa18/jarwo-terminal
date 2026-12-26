//! What each agent may do with HyperFrames (Setelan › HyperFrames). The owner
//! switches it; `produksi_video` asks here before every step, so an ability
//! that is off is refused whatever an agent has read. Only what is switched
//! off is kept: a CLI installed later starts with everything on.

use std::collections::{BTreeMap, BTreeSet};
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde::Serialize;

use crate::domains::agent::skills;
use crate::infra::platform;

pub const VIDEO: &str = "video";
pub const RENDER: &str = "render";
pub const SOUND: &str = "media";
pub const STYLE: &str = "gaya";

/// Id, name for the owner, HyperFrames' own name for it, and whether Jarwo can do it yet.
const ALL: [(&str, &str, &str, bool); 6] = [
    (VIDEO, "Membuat video", "hyperframes", true),
    (RENDER, "Render dan periksa", "hyperframes-cli", true),
    ("komponen", "Komponen siap pakai", "hyperframes-registry", false),
    (SOUND, "Gambar, suara, dan musik", "media-use", true),
    ("contoh", "Pelajari video contoh", "reverse-any-video", false),
    (STYLE, "Gaya siap pakai", "style-sampling", true),
];

type Off = BTreeMap<String, BTreeSet<String>>;
static WRITING: Mutex<()> = Mutex::new(());

#[derive(Serialize)]
pub struct Row {
    pub id: &'static str,
    pub name: &'static str,
    pub skill: &'static str,
    pub ready: bool,
    /// The agents it is on for.
    pub on: Vec<&'static str>,
}

#[derive(Serialize)]
pub struct Table {
    pub agents: Vec<skills::AgentInfo>,
    pub rows: Vec<Row>,
}

fn file() -> PathBuf {
    platform::state_dir().join("hyperframes").join("abilities.json")
}

/// A file that cannot be read is an error, not "everything on".
fn read(file: &Path) -> Result<Off, String> {
    match std::fs::read(file) {
        Ok(bytes) => serde_json::from_slice(&bytes).map_err(|_| "Setelan HyperFrames tidak terbaca. Atur lagi di Setelan › HyperFrames.".into()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(Off::new()),
        Err(e) => Err(e.to_string()),
    }
}

/// "opencode@20.18.1" and "opencode" are the same agent here.
fn base(agent: &str) -> &str {
    agent.split('@').next().unwrap_or(agent)
}

pub fn table() -> Result<Table, String> {
    Ok(table_of(skills::installed(), &read(&file())?))
}

fn table_of(agents: Vec<skills::AgentInfo>, off: &Off) -> Table {
    let rows = ALL.iter().map(|(id, name, skill, ready)| Row {
        id, name, skill, ready: *ready,
        on: agents.iter().map(|a| a.id).filter(|a| *ready && !off.get(*id).is_some_and(|o| o.contains(*a))).collect(),
    }).collect();
    Table { agents, rows }
}

pub fn set(agent: &str, ability: &str, on: bool) -> Result<Table, String> {
    set_in(&file(), agent, ability, on)?;
    table()
}

fn set_in(file: &Path, agent: &str, ability: &str, on: bool) -> Result<(), String> {
    if !ALL.iter().any(|(id, .., ready)| *id == ability && *ready) {
        return Err("Kemampuan ini belum tersedia.".into());
    }
    if agent.is_empty() || agent.len() > 60 {
        return Err("Agen tidak dikenal.".into());
    }
    let _one = WRITING.lock().unwrap_or_else(|e| e.into_inner());
    // The owner sets it anew when the file was damaged: every ability starts off then.
    let mut off = read(file).unwrap_or_else(|_| ALL.iter().map(|(id, ..)| (id.to_string(), skills::known().into_iter().map(str::to_string).collect())).collect());
    let agents = off.entry(ability.to_string()).or_default();
    if on { agents.remove(base(agent)); } else { agents.insert(base(agent).to_string()); }
    let bytes = serde_json::to_vec_pretty(&off).map_err(|e| e.to_string())?;
    std::fs::create_dir_all(file.parent().unwrap_or(file)).map_err(|e| e.to_string())?;
    platform::atomic_write(file, &bytes, "abilities")
}

/// What one agent may do, read once for one call of the tool.
pub struct Allowed {
    agent: String,
    off: Off,
}

impl Allowed {
    pub fn of(agent: &str) -> Result<Allowed, String> {
        Allowed::read(&file(), agent)
    }

    fn read(file: &Path, agent: &str) -> Result<Allowed, String> {
        if agent.is_empty() {
            return Err("Sesi ini tidak dikenal Jarwo.".into());
        }
        Ok(Allowed { agent: base(agent).to_string(), off: read(file)? })
    }

    pub fn has(&self, ability: &str) -> bool {
        !self.off.get(ability).is_some_and(|o| o.contains(&self.agent))
    }

    pub fn need(&self, ability: &str) -> Result<(), String> {
        if self.has(ability) {
            return Ok(());
        }
        let name = ALL.iter().find(|(id, ..)| *id == ability).map_or(ability, |(_, name, ..)| name);
        Err(format!("\"{name}\" dimatikan untuk agen ini di Setelan › HyperFrames. Beri tahu pemilik, jangan cari jalan lain."))
    }

    #[cfg(test)]
    pub fn without(off: &[&str]) -> Allowed {
        Allowed { agent: "claude".into(), off: off.iter().map(|a| (a.to_string(), BTreeSet::from(["claude".to_string()]))).collect() }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn off_is_kept_per_agent_and_a_damaged_file_lets_nothing_through() {
        let dir = std::env::temp_dir().join(format!("jt-abilities-{}", std::process::id()));
        let file = dir.join("a/abilities.json");
        let may = |agent: &str, what: &str| Allowed::read(&file, agent).unwrap().has(what);
        assert!(may("claude", RENDER) && may("something-new", RENDER));
        set_in(&file, "opencode@20.18.1", RENDER, false).unwrap();
        assert!(!may("opencode", RENDER) && !may("opencode@22", RENDER) && may("opencode", VIDEO) && may("claude", RENDER));
        let why = Allowed::read(&file, "opencode").unwrap().need(RENDER).unwrap_err();
        assert!(why.contains("Render dan periksa"), "{why}");
        set_in(&file, "opencode", RENDER, true).unwrap();
        assert!(may("opencode", RENDER));
        assert!(set_in(&file, "claude", "contoh", true).is_err() && set_in(&file, "", VIDEO, true).is_err());
        assert!(Allowed::read(&file, "").is_err());
        std::fs::write(&file, "{ broken").unwrap();
        assert!(Allowed::read(&file, "claude").is_err());
        set_in(&file, "claude", VIDEO, true).unwrap();
        assert!(may("claude", VIDEO) && !may("claude", RENDER) && !may("codex", VIDEO), "set anew one by one");
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn what_jarwo_cannot_do_yet_is_on_for_nobody() {
        let agents = || vec![skills::AgentInfo { id: "claude", name: "Claude Code" }, skills::AgentInfo { id: "pi", name: "Pi" }];
        let t = table_of(agents(), &Off::from([(SOUND.to_string(), BTreeSet::from(["pi".to_string()]))]));
        let on = |id: &str| t.rows.iter().find(|r| r.id == id).unwrap().on.clone();
        assert_eq!((on(VIDEO), on(SOUND)), (vec!["claude", "pi"], vec!["claude"]));
        assert!(on("contoh").is_empty() && on("komponen").is_empty());
    }
}
