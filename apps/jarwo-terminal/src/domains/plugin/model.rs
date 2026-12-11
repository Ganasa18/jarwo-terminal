//! A plugin's manifest (`orca-plugin.json`) and how much of it Jarwo can use.

use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

pub const MANIFEST: &str = "orca-plugin.json";
const MAX_MANIFEST: u64 = 256 * 1024;
/// What Jarwo can use of a plugin, as `contributes` names it.
const USABLE: [&str; 14] = [
    "themes", "terminalThemes", "iconThemes", "syntaxes", "panels", "customEditors", "newFiles", "commands", "keybindings", "events", "hooks", "settings", "statusBarItems", "mcpServers",
];
/// The permissions whose calls Jarwo answers.
const ANSWERED: [&str; 12] = [
    "workspace:read", "workspace:write", "workspace:create", "agent:read", "agent:launch", "terminal:send", "terminal:read", "notifications:show", "storage:own", "secrets:own", "settings:own", "history:read",
];

/// What only changes how the window looks: used without asking.
const QUIET: [&str; 7] = ["themes", "terminalThemes", "iconThemes", "syntaxes", "fonts", "languagePacks", "vmRecipes"];

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Support {
    /// Everything it brings works.
    Ok,
    /// Some of it works.
    Part,
    /// Nothing of it works.
    No,
}

/// Why a plugin's call was refused: a code plugins know, and the reason.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Fail {
    pub code: String,
    pub message: String,
}

impl Fail {
    pub fn new(code: &str, message: impl Into<String>) -> Self {
        Fail { code: code.into(), message: message.into() }
    }
}

impl From<String> for Fail {
    fn from(message: String) -> Self {
        Fail::new("action_failed", message)
    }
}

/// Where a plugin comes from.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Origin {
    /// Orca's official catalog.
    Orca,
    /// Orca's community catalog.
    Community,
    /// A team's Git repo.
    Git,
    /// A folder on this PC, read in place.
    Folder,
}

/// A plugin as the interface lists it.
#[derive(Clone, Debug, Serialize)]
pub struct Item {
    pub id: String,
    pub name: String,
    pub description: String,
    pub version: String,
    pub origin: Origin,
    /// The repo's URL or the folder.
    pub source: String,
    /// What it brings ("themes", "panels"…).
    pub kinds: Vec<String>,
    /// The permissions it asks for ("agent:read"…).
    pub capabilities: Vec<String>,
    /// It runs code on this PC, outside the window.
    pub runs_code: bool,
    /// The part of `kinds` and `capabilities` Jarwo cannot use.
    pub missing: Vec<String>,
    pub support: Support,
    /// It has a picture (`plugin_cover`).
    pub cover: bool,
}

/// What a plugin's kinds and permissions leave for Jarwo to use.
pub fn support(kinds: &[String], capabilities: &[String], runs_code: bool) -> (Support, Vec<String>) {
    let mut missing: Vec<String> = kinds.iter().filter(|k| !USABLE.contains(&k.as_str())).cloned().collect();
    let usable = kinds.len() > missing.len() || runs_code;
    missing.extend(capabilities.iter().filter(|c| !ANSWERED.contains(&c.as_str())).cloned());
    let support = match (usable, missing.is_empty()) {
        (true, true) => Support::Ok,
        (true, false) => Support::Part,
        (false, _) => Support::No,
    };
    (support, missing)
}

/// A name that is safe as a folder: letters, digits, `.`, `-`, `_`, not leading with a dot.
pub fn safe_id(id: &str) -> bool {
    !id.is_empty() && id.len() <= 130 && !id.starts_with(['.', '-']) && !id.ends_with('.') && !id.contains("..") && id.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_'))
}

/// A path inside a plugin or a repo: relative, forward slashes, nothing climbing out.
pub fn safe_path(path: &str) -> bool {
    !path.is_empty() && path.len() <= 300 && !path.starts_with('-') && !path.contains(['\\', ':', '\0']) && path.split('/').all(|s| !s.is_empty() && !s.ends_with([' ', '.']))
}

/// A file of a plugin, at most `max` bytes, never outside its folder.
pub fn read(dir: &Path, path: &str, max: u64) -> Result<Vec<u8>, String> {
    if !safe_path(path) {
        return Err(format!("{path}: path tidak sah"));
    }
    let root = dir.canonicalize().map_err(|e| format!("folder plugin tidak terbaca: {e}"))?;
    let file = root.join(path).canonicalize().map_err(|_| format!("{path}: tidak ada"))?;
    if !file.starts_with(&root) {
        return Err(format!("{path}: di luar folder plugin"));
    }
    let meta = file.metadata().map_err(|e| e.to_string())?;
    if !meta.is_file() || meta.len() > max {
        return Err(format!("{path}: bukan file, atau terlalu besar"));
    }
    std::fs::read(&file).map_err(|e| format!("{path}: {e}"))
}

pub fn read_json(dir: &Path, path: &str, max: u64) -> Result<Value, String> {
    let bytes = read(dir, path, max)?;
    let bytes = bytes.strip_prefix(b"\xef\xbb\xbf").unwrap_or(&bytes);
    serde_json::from_slice(bytes).map_err(|e| format!("{path}: JSON rusak ({e})"))
}

/// A manifest, the parts Jarwo reads.
#[derive(Clone, Debug)]
pub struct Manifest {
    pub id: String,
    pub name: String,
    pub version: String,
    description: String,
    /// "data", "declarative", "sandboxed-ui" or "trusted-worker".
    execution: String,
    /// The worker's file, when it runs code.
    pub main: Option<String>,
    pub capabilities: Vec<String>,
    contributes: Value,
}

fn text(v: &Value, key: &str, max: usize) -> String {
    v[key].as_str().unwrap_or_default().trim().chars().take(max).collect()
}

impl Manifest {
    pub fn load(dir: &Path) -> Result<Self, String> {
        let v = read_json(dir, MANIFEST, MAX_MANIFEST)?;
        let id = text(&v, "id", 64);
        if !safe_id(&id) {
            return Err(format!("{MANIFEST}: id tidak sah"));
        }
        let name = text(&v, "name", 80);
        Ok(Manifest {
            name: if name.is_empty() { id.clone() } else { name },
            id,
            description: text(&v, "description", 300),
            version: text(&v, "version", 40),
            execution: text(&v, "execution", 40),
            main: v["main"].as_str().map(str::to_string),
            capabilities: v["capabilities"].as_array().into_iter().flatten().filter_map(|c| c["kind"].as_str().or(c.as_str())).map(str::to_string).collect(),
            contributes: v["contributes"].clone(),
        })
    }

    /// It runs code on this PC, outside the window.
    pub fn runs_code(&self) -> bool {
        self.execution == "trusted-worker" || self.main.is_some()
    }

    /// It needs the owner's permission: it is more than themes, icons and languages.
    pub fn asks(&self) -> bool {
        self.runs_code() || self.execution == "sandboxed-ui" || !self.capabilities.is_empty() || self.kinds().iter().any(|k| !QUIET.contains(&k.as_str()))
    }

    /// What the owner allowed, in short: an update that wants more asks again.
    pub fn fingerprint(&self) -> String {
        use sha2::{Digest, Sha256};
        let mut capabilities = self.capabilities.clone();
        capabilities.sort();
        let what = json!([self.execution, self.main, capabilities, self.contributes["mcpServers"], self.contributes["hooks"]]);
        Sha256::digest(what.to_string()).iter().map(|b| format!("{b:02x}")).collect()
    }

    /// What it brings: the lists in `contributes` that are not empty.
    pub fn kinds(&self) -> Vec<String> {
        let lists = self.contributes.as_object().into_iter().flatten();
        lists.filter(|(_, v)| v.as_array().is_some_and(|a| !a.is_empty())).map(|(k, _)| k.clone()).collect()
    }

    /// The entries of one list ("themes").
    pub fn list(&self, kind: &str) -> &[Value] {
        self.contributes[kind].as_array().map(Vec::as_slice).unwrap_or_default()
    }

    /// As the interface lists it. `id` is its id here, with who it is from.
    pub fn item(&self, id: String, origin: Origin, source: String) -> Item {
        let kinds = self.kinds();
        let (support, missing) = support(&kinds, &self.capabilities, self.runs_code());
        Item {
            id,
            name: self.name.clone(),
            description: self.description.clone(),
            version: self.version.clone(),
            origin,
            source,
            kinds,
            capabilities: self.capabilities.clone(),
            runs_code: self.runs_code(),
            missing,
            support,
            cover: false,
        }
    }
}

/// The plugins in a folder: itself, or up to three levels down. Each with its path from `root` ("" for itself).
pub fn find(root: &Path) -> Vec<(String, Manifest)> {
    const MAX_PLUGINS: usize = 200;
    const MAX_FOLDERS: usize = 5000;
    let mut out = Vec::new();
    let mut looked = 0;
    let mut queue: Vec<(PathBuf, String, u8)> = vec![(root.to_path_buf(), String::new(), 0)];
    while let Some((dir, rel, depth)) = queue.pop() {
        looked += 1;
        if out.len() >= MAX_PLUGINS || looked > MAX_FOLDERS {
            break;
        }
        if dir.join(MANIFEST).is_file() {
            if let Ok(m) = Manifest::load(&dir) {
                out.push((rel, m));
            }
            continue;
        }
        if depth == 3 {
            continue;
        }
        for entry in std::fs::read_dir(&dir).into_iter().flatten().flatten() {
            let name = entry.file_name().to_string_lossy().to_string();
            // DirEntry::file_type does not follow links: one is not a folder here.
            if entry.file_type().is_ok_and(|t| t.is_dir()) && !name.starts_with('.') && !matches!(name.as_str(), "node_modules" | "target" | "dist") {
                let rel = if rel.is_empty() { name } else { format!("{rel}/{name}") };
                queue.push((entry.path(), rel, depth + 1));
            }
        }
    }
    out.sort_by_key(|(_, m)| m.name.to_lowercase());
    out
}
