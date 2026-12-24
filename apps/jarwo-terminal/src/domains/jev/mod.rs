//! Jev (TypeSafe System One) from Setelan › Model & kunci: one API key for the features that
//! switch it on, the design canvas's `jev_putuskan` first. Ported from Jarwo
//! Buddy's domains/jev so the standalone app has it too.
//!
//! The key is encrypted with DPAPI for the current Windows user
//! (`jev.key` in the config folder), never shown again, never logged, and never
//! given to the page or an agent. A daily token cap: past it Jev is skipped and
//! the caller decides alone — running out is never an error.

use std::path::PathBuf;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};

const DEFAULT_URL: &str = "https://api.typesafe.ai/v1/systemone";
const MODEL: &str = "jev-latest";
const DEFAULT_CAP: u64 = 20_000;
const TIMEOUT: Duration = Duration::from_secs(8);

#[derive(Serialize, Deserialize)]
struct Settings {
    #[serde(default = "cap")]
    cap_tokens: u64,
    #[serde(default)]
    used_today: u64,
    /// Days since 1970 (UTC) the count is for.
    #[serde(default)]
    day: u64,
    #[serde(default = "untested")]
    status: String,
    /// Where the key is sent; https only.
    #[serde(default = "default_url")]
    base_url: String,
    /// Design agents may ask jev_putuskan (one switch on the Agen page, for every design).
    #[serde(default = "yes")]
    use_in_design: bool,
}

fn yes() -> bool {
    true
}
fn default_url() -> String {
    DEFAULT_URL.into()
}
fn cap() -> u64 {
    DEFAULT_CAP
}
fn untested() -> String {
    "untested".into()
}

impl Default for Settings {
    fn default() -> Self {
        Settings { cap_tokens: DEFAULT_CAP, used_today: 0, day: 0, status: untested(), base_url: default_url(), use_in_design: true }
    }
}

/// What the page may know: never the key.
#[derive(Serialize)]
pub struct Status {
    has_key: bool,
    cap_tokens: u64,
    used_today: u64,
    status: String,
    base_url: String,
    use_in_design: bool,
}

fn settings_file() -> PathBuf {
    crate::infra::platform::config_dir().join("jev.json")
}

fn key_file() -> PathBuf {
    crate::infra::platform::config_dir().join("jev.key")
}

fn today() -> u64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs() / 86_400).unwrap_or(0)
}

fn load() -> Settings {
    let mut s: Settings = std::fs::read_to_string(settings_file()).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default();
    if s.day != today() {
        s.day = today();
        s.used_today = 0;
    }
    s
}

fn save(s: &Settings) -> Result<(), String> {
    let f = settings_file();
    if let Some(dir) = f.parent() {
        std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    crate::infra::platform::atomic_write(&f, serde_json::to_string_pretty(s).map_err(|e| e.to_string())?.as_bytes(), "jev")
}

fn read_key() -> Option<String> {
    let sealed = std::fs::read(key_file()).ok()?;
    String::from_utf8(unprotect(&sealed).ok()?).ok().filter(|k| !k.is_empty())
}

fn view(s: &Settings) -> Status {
    Status { has_key: key_file().is_file(), cap_tokens: s.cap_tokens, used_today: s.used_today, status: s.status.clone(), base_url: s.base_url.clone(), use_in_design: s.use_in_design }
}

pub fn status() -> Status {
    view(&load())
}

/// A key that looks like one: no spaces, a sane length.
fn valid_key(key: &str) -> bool {
    (8..=512).contains(&key.len()) && !key.chars().any(|c| c.is_whitespace() || c.is_control())
}

pub fn save_key(key: &str) -> Result<Status, String> {
    let key = key.trim();
    if !valid_key(key) {
        return Err("API key tidak valid".into());
    }
    let f = key_file();
    if let Some(dir) = f.parent() {
        std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    crate::infra::platform::atomic_write(&f, &protect(key.as_bytes())?, "jev-key")?;
    let mut s = load();
    s.status = untested();
    save(&s)?;
    Ok(view(&s))
}

pub fn remove() -> Result<Status, String> {
    match std::fs::remove_file(key_file()) {
        Ok(()) => {}
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
        Err(e) => return Err(e.to_string()),
    }
    let mut s = load();
    s.status = untested();
    save(&s)?;
    Ok(view(&s))
}

/// Whether design agents may ask Jev (the Agen page's switch).
pub fn set_use(on: bool) -> Result<Status, String> {
    let mut s = load();
    s.use_in_design = on;
    save(&s)?;
    Ok(view(&s))
}

pub fn set_cap(cap_tokens: u64) -> Result<Status, String> {
    let mut s = load();
    s.cap_tokens = cap_tokens.min(10_000_000);
    save(&s)?;
    Ok(view(&s))
}

fn valid_url(url: &str) -> bool {
    let host = url.strip_prefix("https://").unwrap_or_default().split('/').next().unwrap_or_default();
    !host.is_empty() && url.len() <= 300 && !url.chars().any(|c| c.is_whitespace() || c.is_control())
}

/// The address, https only: the key goes there. A new address is untested.
pub fn set_url(url: &str) -> Result<Status, String> {
    let url = url.trim().trim_end_matches('/');
    if !valid_url(url) {
        return Err("Alamat harus https://…".into());
    }
    let mut s = load();
    if s.base_url != url {
        s.base_url = url.to_owned();
        s.status = untested();
        save(&s)?;
    }
    Ok(view(&s))
}

/// One request to Jev; the reply body, with the budget charged and the status kept.
fn post(questions: Value, state: Value) -> Result<Value, String> {
    post_as(MODEL, questions, state)
}

fn post_as(model: &str, questions: Value, state: Value) -> Result<Value, String> {
    let key = read_key().ok_or("no_key")?;
    let mut s = load();
    if s.cap_tokens == 0 || s.used_today >= s.cap_tokens {
        return Err("budget".into());
    }
    let client = reqwest::blocking::Client::builder().connect_timeout(Duration::from_secs(4)).timeout(TIMEOUT).build().map_err(|e| e.to_string())?;
    let body = json!({ "model": model, "state": state, "questions": questions }).to_string();
    let reply = match client.post(&s.base_url).bearer_auth(key).header("content-type", "application/json").body(body).send() {
        Ok(r) => r,
        Err(_) => {
            s.status = "network_error".into();
            let _ = save(&s);
            return Err("network".into());
        }
    };
    let code = reply.status().as_u16();
    if !(200..300).contains(&code) {
        s.status = match code {
            401 | 403 => "invalid_key",
            402 | 429 => "rate_limited",
            _ => "provider_error",
        }
        .into();
        let _ = save(&s);
        return Err(s.status.clone());
    }
    let value: Value = serde_json::from_str(&reply.text().map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
    let tokens = value.pointer("/usage/input_tokens").or_else(|| value.pointer("/usage/total_tokens")).and_then(Value::as_u64).unwrap_or(0);
    s.used_today += tokens;
    s.status = "connected".into();
    let _ = save(&s);
    Ok(value)
}

/// One small request: is the key accepted?
pub fn test() -> Status {
    let _ = post(json!({ "connected": { "type": "noul", "instructions": "Was this request received successfully?" } }), json!("Connection test from Jarwo Terminal."));
    status()
}

/// One choice among `choices` (name → what it means), or None: off, out of budget, offline, or not one of them.
pub fn decide(question: &str, choices: &Map<String, Value>, context: &str) -> Option<Value> {
    if choices.len() < 2 {
        return None;
    }
    let questions = json!({ "pick": { "type": "choice", "instructions": question, "criteria": choices } });
    let body = post(questions, json!({ "context": context })).ok()?;
    let choice = body.pointer("/answers/pick/choice")?.as_str()?.to_string();
    if !choices.contains_key(&choice) {
        return None;
    }
    let confidence = body.pointer("/answers/pick/confidence").and_then(Value::as_f64).unwrap_or(0.0);
    Some(json!({ "choice": choice, "confidence": confidence }))
}

/// A choice with every option's probability, for callers with thresholds of their own.
#[derive(Debug)]
pub struct Odds {
    pub choice: String,
    pub odds: std::collections::BTreeMap<String, f64>,
    pub tokens: u64,
}

/// The model automatic tests ask: pinned, because thresholds are measured on one version.
pub const PINNED: &str = "jev-1.14.0";

/// One typed choice from the pinned model. The error says which kind of no it is:
/// no_key, budget, network, rate_limited, invalid_key, provider_error or invalid.
pub fn odds(question: &str, choices: &Map<String, Value>, state: Value) -> Result<Odds, String> {
    let questions = json!({ "pick": { "type": "choice", "instructions": question, "criteria": choices } });
    read_odds(&post_as(PINNED, questions, state)?, choices)
}

/// Checks the answer against what was asked: another option, or odds that are
/// none, is an invalid answer and not a low one.
fn read_odds(body: &Value, choices: &Map<String, Value>) -> Result<Odds, String> {
    let a = body.pointer("/answers/pick").ok_or("invalid")?;
    let choice = a["choice"].as_str().filter(|c| choices.contains_key(*c)).ok_or("invalid")?.to_string();
    let odds: std::collections::BTreeMap<String, f64> = a["probabilities"].as_object().ok_or("invalid")?.iter()
        .filter(|(k, _)| choices.contains_key(*k)).filter_map(|(k, v)| Some((k.clone(), v.as_f64()?))).collect();
    let sum: f64 = odds.values().sum();
    if odds.len() != choices.len() || !(0.9..=1.1).contains(&sum) || odds.values().any(|p| !(0.0..=1.0).contains(p)) {
        return Err("invalid".into());
    }
    let tokens = body.pointer("/usage/input_tokens").and_then(Value::as_u64).unwrap_or(0);
    Ok(Odds { choice, odds, tokens })
}

/// Several choices in one request (`key` → its question and choices), so a
/// blueprint's issues are graded together. Only the answers that are one of
/// their choices come back: none when Jev is off, out of budget or offline.
pub fn decide_many(asks: &[(String, String, Map<String, Value>)], context: &str) -> std::collections::HashMap<String, (String, f64)> {
    let mut questions = Map::new();
    for (key, question, choices) in asks.iter().filter(|(_, _, c)| c.len() >= 2) {
        questions.insert(key.clone(), json!({ "type": "choice", "instructions": question, "criteria": choices }));
    }
    if questions.is_empty() {
        return Default::default();
    }
    let Ok(body) = post(Value::Object(questions), json!({ "context": context })) else { return Default::default() };
    asks.iter()
        .filter_map(|(key, _, choices)| {
            let answer = body.get("answers")?.get(key)?;
            let choice = answer["choice"].as_str()?;
            choices.contains_key(choice).then(|| (key.clone(), (choice.to_string(), answer["confidence"].as_f64().unwrap_or(0.0))))
        })
        .collect()
}

/// DPAPI, current Windows user: only this user on this PC can read it back.
#[cfg(windows)]
pub(crate) fn protect(plain: &[u8]) -> Result<Vec<u8>, String> {
    dpapi(plain, true)
}

#[cfg(windows)]
pub(crate) fn unprotect(data: &[u8]) -> Result<Vec<u8>, String> {
    dpapi(data, false)
}

#[cfg(windows)]
fn dpapi(data: &[u8], encrypt: bool) -> Result<Vec<u8>, String> {
    use windows_sys::Win32::Foundation::LocalFree;
    use windows_sys::Win32::Security::Cryptography::{CryptProtectData, CryptUnprotectData, CRYPTPROTECT_UI_FORBIDDEN, CRYPT_INTEGER_BLOB};
    let input = CRYPT_INTEGER_BLOB { cbData: data.len() as u32, pbData: data.as_ptr() as *mut u8 };
    let mut output = CRYPT_INTEGER_BLOB { cbData: 0, pbData: std::ptr::null_mut() };
    // SAFETY: `input` points at `data` for the call; `output` is allocated by
    // the system, copied out, then released with LocalFree.
    let ok = unsafe {
        if encrypt {
            CryptProtectData(&input, std::ptr::null(), std::ptr::null(), std::ptr::null(), std::ptr::null(), CRYPTPROTECT_UI_FORBIDDEN, &mut output)
        } else {
            CryptUnprotectData(&input, std::ptr::null_mut(), std::ptr::null(), std::ptr::null(), std::ptr::null(), CRYPTPROTECT_UI_FORBIDDEN, &mut output)
        }
    };
    if ok == 0 || output.pbData.is_null() {
        return Err("API key tidak bisa dienkripsi/dibaca (DPAPI)".to_owned());
    }
    // SAFETY: the system wrote `cbData` bytes at `pbData`.
    let out = unsafe { std::slice::from_raw_parts(output.pbData, output.cbData as usize) }.to_vec();
    unsafe { LocalFree(output.pbData as _) };
    Ok(out)
}

#[cfg(not(windows))]
pub(crate) fn protect(_plain: &[u8]) -> Result<Vec<u8>, String> {
    Err("penyimpanan API key Jev baru tersedia di Windows".to_owned())
}

#[cfg(not(windows))]
pub(crate) fn unprotect(_data: &[u8]) -> Result<Vec<u8>, String> {
    Err("penyimpanan API key Jev baru tersedia di Windows".to_owned())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keys_and_addresses_are_checked_before_saving() {
        assert!(valid_key("ts_live_0123456789"));
        assert!(!valid_key("short"));
        assert!(!valid_key("has space inside"));
        assert!(valid_url("https://api.typesafe.ai/v1/systemone"));
        assert!(!valid_url("http://api.typesafe.ai/v1/systemone"), "the key only goes over https");
        assert!(!valid_url("https:///x"));
    }

    #[test]
    fn odds_that_do_not_answer_the_question_are_refused() {
        let choices: Map<String, Value> = [("a", "one"), ("b", "two")].into_iter().map(|(k, v)| (k.to_string(), json!(v))).collect();
        let reply = |choice: &str, odds: Value| json!({ "answers": { "pick": { "choice": choice, "confidence": 0.8, "probabilities": odds } }, "usage": { "input_tokens": 41 } });
        let ok = read_odds(&reply("a", json!({ "a": 0.9, "b": 0.1 })), &choices).unwrap();
        assert_eq!((ok.choice.as_str(), ok.odds["b"], ok.tokens), ("a", 0.1, 41));
        for bad in [reply("c", json!({ "a": 0.9, "b": 0.1 })), reply("a", json!({ "a": 0.9 })), reply("a", json!({ "a": 0.0, "b": 0.0 })), reply("a", json!(null)), json!({})] {
            assert!(read_odds(&bad, &choices).is_err(), "{bad}");
        }
    }

    #[cfg(windows)]
    #[test]
    fn dpapi_round_trips_for_this_user() {
        let sealed = protect(b"ts_live_secret").unwrap();
        assert_ne!(sealed, b"ts_live_secret");
        assert_eq!(unprotect(&sealed).unwrap(), b"ts_live_secret");
    }
}
