//! What a plugin keeps of its own: storage, settings, secrets (encrypted for
//! this Windows user) and the state of its panels, each a JSON file in
//! `plugins/data/<id>`.

use std::path::PathBuf;
use std::sync::{Mutex, MutexGuard};

use base64::Engine as _;
use serde_json::{json, Map, Value};

use super::active::Active;
use super::{events, store};
use crate::domains::jev::{protect, unprotect};
use crate::infra::platform;

const MAX_BYTES: usize = 8 * 1024 * 1024;

#[derive(Clone, Copy, PartialEq)]
pub enum Kind {
    Storage,
    Settings,
    Secrets,
    /// Panels' persisted atoms.
    Atoms,
}

impl Kind {
    pub fn name(self) -> &'static str {
        match self {
            Kind::Storage => "storage",
            Kind::Settings => "settings",
            Kind::Secrets => "secrets",
            Kind::Atoms => "atoms",
        }
    }
}

fn file(id: &str, kind: Kind) -> PathBuf {
    store::data_dir(id).join(format!("{}.json", kind.name()))
}

fn lock() -> MutexGuard<'static, ()> {
    static LOCK: Mutex<()> = Mutex::new(());
    LOCK.lock().unwrap_or_else(|e| e.into_inner())
}

fn load(id: &str, kind: Kind) -> Map<String, Value> {
    std::fs::read(file(id, kind)).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default()
}

/// One kind's values as they are kept (secrets stay sealed).
pub fn all(id: &str, kind: Kind) -> Map<String, Value> {
    let _guard = lock();
    load(id, kind)
}

pub fn get(id: &str, kind: Kind, key: &str) -> Value {
    all(id, kind).remove(key).unwrap_or(Value::Null)
}

/// Keeps a value, or forgets the key (`None`); the plugin's other parts hear of it.
pub fn put(id: &str, kind: Kind, key: &str, value: Option<Value>) -> Result<(), String> {
    if key.is_empty() || key.len() > 256 {
        return Err("key: 1 sampai 256 huruf".into());
    }
    {
        let _guard = lock();
        let mut map = load(id, kind);
        match value {
            Some(v) => drop(map.insert(key.into(), v)),
            None => drop(map.remove(key)),
        }
        let bytes = serde_json::to_vec(&map).map_err(|e| e.to_string())?;
        if bytes.len() > MAX_BYTES {
            return Err("penyimpanan plugin penuh (8 MB)".into());
        }
        std::fs::create_dir_all(store::data_dir(id)).map_err(|e| e.to_string())?;
        platform::atomic_write(&file(id, kind), &bytes, "plugin-data")?;
    }
    if kind != Kind::Atoms {
        events::data_changed(id, kind, key);
    }
    Ok(())
}

pub fn secret(id: &str, key: &str) -> Result<Value, String> {
    let Value::String(sealed) = get(id, Kind::Secrets, key) else { return Ok(Value::Null) };
    let bytes = base64::engine::general_purpose::STANDARD.decode(sealed).map_err(|e| e.to_string())?;
    String::from_utf8(unprotect(&bytes)?).map(Value::String).map_err(|e| e.to_string())
}

pub fn set_secret(id: &str, key: &str, value: &str) -> Result<(), String> {
    let sealed = base64::engine::general_purpose::STANDARD.encode(protect(value.as_bytes())?);
    put(id, Kind::Secrets, key, Some(Value::String(sealed)))
}

fn declared<'a>(p: &'a Active, key: &str) -> Option<&'a Value> {
    p.manifest.list("settings").iter().find(|s| s["key"] == key)
}

/// Every setting of a plugin: what was set, else its default.
pub fn settings(p: &Active) -> Map<String, Value> {
    let mut out = all(&p.id, Kind::Settings);
    for s in p.manifest.list("settings") {
        if let Some(key) = s["key"].as_str() {
            if !out.get(key).is_some_and(|v| fits(s, v)) {
                out.insert(key.into(), s["default"].clone());
            }
        }
    }
    out
}

/// A value is what its setting says it can be.
fn fits(s: &Value, v: &Value) -> bool {
    let kind = match s["type"].as_str().unwrap_or("string") {
        "boolean" => v.is_boolean(),
        "integer" => v.is_i64() || v.is_u64(),
        "number" => v.is_number(),
        _ => v.as_str().is_some_and(|t| s["maxLength"].as_u64().is_none_or(|max| t.chars().count() as u64 <= max)),
    };
    let bound = |k: &str, ok: fn(f64, f64) -> bool| match (v.as_f64(), s[k].as_f64()) {
        (Some(v), Some(b)) => ok(v, b),
        _ => true,
    };
    let choice = s["enum"].as_array().is_none_or(|list| list.contains(v));
    kind && choice && bound("minimum", |v, b| v >= b) && bound("maximum", |v, b| v <= b)
}

pub fn set_setting(p: &Active, key: &str, value: Value) -> Result<(), String> {
    if declared(p, key).is_some_and(|s| !fits(s, &value)) {
        return Err(format!("{key}: nilai tidak sesuai"));
    }
    put(&p.id, Kind::Settings, key, Some(value))
}

/// The settings form: what the plugin declares, and the values now.
pub fn form(p: &Active) -> Value {
    json!({ "fields": p.manifest.list("settings"), "values": settings(p) })
}
