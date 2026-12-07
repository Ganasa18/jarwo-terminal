use std::path::PathBuf;
use std::sync::Mutex;

use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Default, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Language {
    #[default]
    Id,
    En,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum AgentLanguage {
    Follow,
    Id,
    En,
}

#[derive(Deserialize, Serialize)]
struct Preferences {
    ui: Language,
    agent: AgentLanguage,
}

impl Preferences {
    fn agent_language(&self) -> Language {
        match self.agent {
            AgentLanguage::Follow => self.ui,
            AgentLanguage::Id => Language::Id,
            AgentLanguage::En => Language::En,
        }
    }
}

static WRITE: Mutex<()> = Mutex::new(());

fn path() -> PathBuf {
    crate::infra::platform::config_dir().join("terminal-language.json")
}

pub fn save(ui: Language, agent: AgentLanguage) -> Result<(), String> {
    let _guard = WRITE.lock().unwrap();
    let file = path();
    if let Some(dir) = file.parent() {
        std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    let bytes = serde_json::to_vec(&Preferences { ui, agent }).map_err(|e| e.to_string())?;
    crate::infra::platform::atomic_write(&file, &bytes, "terminal-language")
}

pub fn agent_language() -> Language {
    std::fs::read(path())
        .ok()
        .and_then(|bytes| serde_json::from_slice::<Preferences>(&bytes).ok())
        .map_or(Language::default(), |prefs| prefs.agent_language())
}

impl Language {
    pub fn english(self) -> bool {
        matches!(self, Self::En)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn agent_language_follows_the_interface_or_uses_an_explicit_choice() {
        for (ui, agent, english) in [
            (Language::Id, AgentLanguage::Follow, false),
            (Language::En, AgentLanguage::Follow, true),
            (Language::En, AgentLanguage::Id, false),
            (Language::Id, AgentLanguage::En, true),
        ] {
            let bytes = serde_json::to_vec(&Preferences { ui, agent }).unwrap();
            let prefs: Preferences = serde_json::from_slice(&bytes).unwrap();
            assert_eq!(prefs.agent_language().english(), english);
        }
    }
}
