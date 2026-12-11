//! Orca's two public catalogs (github.com/stablyai): what they list, what of
//! it Jarwo can use, and the exact commit each release is pinned to. Read from
//! raw.githubusercontent.com, kept a day.

use std::collections::HashMap;
use std::path::PathBuf;
use std::time::Duration;

use serde::{Deserialize, Serialize};

use super::model::{safe_id, safe_path, support, Item, Origin};
use super::store;
use crate::domains::design::assets;
use crate::infra::platform;

const MAX_CATALOG: usize = 24 * 1024 * 1024;
const KEEP: Duration = Duration::from_secs(24 * 60 * 60);

#[derive(Deserialize)]
struct File {
    plugins: Vec<serde_json::Value>,
}

#[derive(Deserialize)]
pub struct Entry {
    pub id: String,
    pub source: Source,
    #[serde(default)]
    description: String,
    /// Newest first.
    releases: Vec<Release>,
}

#[derive(Deserialize)]
pub struct Source {
    pub url: String,
    #[serde(default)]
    pub path: String,
}

#[derive(Deserialize)]
pub struct Release {
    pub version: String,
    pub commit: String,
    #[serde(default)]
    name: String,
    execution: String,
    #[serde(default)]
    contributes: Vec<Contribution>,
    #[serde(default)]
    capabilities: Vec<String>,
    #[serde(default)]
    images: Images,
}

#[derive(Deserialize)]
struct Contribution {
    kind: String,
}

#[derive(Default, Deserialize)]
struct Images {
    cover: Option<Image>,
}

#[derive(Deserialize)]
struct Image {
    path: String,
}

impl Entry {
    pub fn release(&self) -> Option<&Release> {
        self.releases.first()
    }

    /// Its picture's path in the catalog's repo.
    fn picture(&self) -> Option<&str> {
        let path = self.release()?.images.cover.as_ref()?.path.as_str();
        (safe_path(path) && path.chars().all(|c| c.is_ascii_alphanumeric() || "._-/".contains(c))).then_some(path)
    }

    /// What can be fetched: a plain id and path, a full commit, an https address.
    fn sound(&self) -> bool {
        safe_id(&self.id)
            && self.source.url.starts_with("https://")
            && (self.source.path.is_empty() || safe_path(&self.source.path))
            && self.release().is_some_and(|r| r.commit.len() == 40 && r.commit.chars().all(|c| c.is_ascii_hexdigit()))
    }

    fn item(&self, origin: Origin) -> Option<Item> {
        let r = self.release()?;
        let mut kinds: Vec<String> = r.contributes.iter().map(|c| c.kind.clone()).collect();
        kinds.sort();
        kinds.dedup();
        let runs_code = r.execution == "trusted-worker";
        let (support, missing) = support(&kinds, &r.capabilities, runs_code);
        Some(Item {
            id: self.id.clone(),
            name: if r.name.is_empty() { self.id.clone() } else { r.name.clone() },
            description: self.description.chars().take(300).collect(),
            version: r.version.clone(),
            origin,
            source: self.source.url.clone(),
            kinds,
            capabilities: r.capabilities.clone(),
            runs_code,
            missing,
            support,
            cover: self.picture().is_some(),
        })
    }
}

fn repo(origin: Origin) -> &'static str {
    if origin == Origin::Community {
        "orca-community-plugins"
    } else {
        "orca-plugins"
    }
}

fn cache(origin: Origin) -> PathBuf {
    store::root().join(format!("{}.json", repo(origin)))
}

fn fresh(origin: Origin) -> bool {
    cache(origin).metadata().and_then(|m| m.modified()).is_ok_and(|t| t.elapsed().is_ok_and(|age| age < KEEP))
}

fn fetch(origin: Origin) -> Result<(), String> {
    let client = reqwest::blocking::Client::builder().user_agent("jarwo-terminal").connect_timeout(Duration::from_secs(8)).timeout(Duration::from_secs(60)).build().map_err(|e| e.to_string())?;
    let url = format!("https://raw.githubusercontent.com/stablyai/{}/main/orca-catalog.json", repo(origin));
    let bytes = client.get(url).send().and_then(|r| r.error_for_status()).and_then(|r| r.bytes()).map_err(|e| format!("Daftar plugin Orca tidak bisa diambil: {e}"))?;
    if bytes.len() > MAX_CATALOG {
        return Err("Daftar plugin Orca terlalu besar".into());
    }
    parse(&bytes)?;
    std::fs::create_dir_all(store::root()).map_err(|e| e.to_string())?;
    platform::atomic_write(&cache(origin), &bytes, "catalog")
}

/// The entries of a catalog's JSON; one that cannot be read is left out.
pub fn parse(bytes: &[u8]) -> Result<Vec<Entry>, String> {
    let file: File = serde_json::from_slice(bytes).map_err(|e| format!("Daftar plugin Orca tidak terbaca: {e}"))?;
    Ok(file.plugins.into_iter().filter_map(|v| serde_json::from_value::<Entry>(v).ok()).filter(Entry::sound).collect())
}

fn entries(origin: Origin) -> Result<Vec<Entry>, String> {
    parse(&std::fs::read(cache(origin)).map_err(|_| "Daftar plugin Orca belum diambil".to_string())?)
}

pub fn entry(origin: Origin, id: &str) -> Result<Entry, String> {
    entries(origin)?.into_iter().find(|e| e.id == id).ok_or_else(|| format!("{id} tidak ada di daftar Orca"))
}

/// The newest version the lists kept on this PC name, for the update mark. Nothing is fetched.
pub fn known_versions() -> HashMap<String, String> {
    let mut out = HashMap::new();
    for origin in [Origin::Community, Origin::Orca] {
        for e in entries(origin).unwrap_or_default() {
            if let Some(r) = e.release() {
                out.insert(e.id.clone(), r.version.clone());
            }
        }
    }
    out
}

#[derive(Serialize)]
pub struct Listing {
    pub plugins: Vec<Item>,
    /// When the lists were fetched (ms): the older of the two.
    pub at: u64,
    /// Why a list could not be fetched; an older copy is shown then.
    pub error: String,
}

/// Both catalogs, fetched when they are a day old or `again` is asked.
pub fn list(again: bool) -> Result<Listing, String> {
    let mut out = Listing { plugins: Vec::new(), at: 0, error: String::new() };
    for origin in [Origin::Orca, Origin::Community] {
        if again || !fresh(origin) {
            if let Err(e) = fetch(origin) {
                out.error = e;
            }
        }
        let Ok(entries) = entries(origin) else { continue };
        out.plugins.extend(entries.iter().filter_map(|e| e.item(origin)));
        let at = cache(origin).metadata().and_then(|m| m.modified()).ok().and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok());
        let at = at.map(|d| d.as_millis() as u64).unwrap_or(0);
        out.at = if out.at == 0 { at } else { out.at.min(at) };
    }
    if out.plugins.is_empty() && !out.error.is_empty() {
        return Err(out.error);
    }
    Ok(out)
}

/// A plugin's picture as a data URL (the window's CSP allows no outside pictures).
pub fn cover(origin: Origin, id: &str) -> Result<String, String> {
    let entry = entry(origin, id)?;
    let path = entry.picture().ok_or("tanpa gambar")?;
    let url = format!("https://raw.githubusercontent.com/stablyai/{}/main/{path}", repo(origin));
    assets::picture(std::slice::from_ref(&url), &url)
}
