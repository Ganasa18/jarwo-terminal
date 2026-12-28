//! The models an agent CLI offers to the account logged in on this PC, for
//! the model configs (Orkestrasi › Model per tugas). Each CLI is asked in its
//! own way; Claude Code has no list, so its aliases and the models seen in
//! its transcripts on this PC are given. Kept for ten minutes, or until the
//! owner loads it again. A model can always be typed by hand.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::Mutex;
use std::time::{Duration, Instant};

use serde::Serialize;
use serde_json::Value;

use super::scan;

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct ModelInfo {
    /// What goes on the command line.
    pub id: String,
    /// What the CLI calls it, when it says.
    pub name: String,
    /// The efforts it takes, highest last; empty when the CLI takes none.
    pub efforts: Vec<String>,
    #[serde(skip)]
    pub limits: Option<Limits>,
}

#[derive(Serialize, Clone, Debug)]
pub struct ModelList {
    pub agent: String,
    pub models: Vec<ModelInfo>,
    /// Where the list came from, in a few words.
    pub source: String,
    /// When the list could not be read: why (models can still be typed).
    pub error: String,
}

/// Advisory only. CLIs own their actual request and reasoning budgets.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Limits {
    pub window: usize,
    pub output: Option<usize>,
}

fn capacity(value: &str) -> Option<usize> {
    let (digits, scale) = match value.as_bytes().last()? {
        b'k' | b'K' => (&value[..value.len() - 1], 1_000),
        b'm' | b'M' => (&value[..value.len() - 1], 1_000_000),
        _ => (value, 1),
    };
    digits.parse::<usize>().ok()?.checked_mul(scale).filter(|v| *v > 0)
}

/// Never run a CLI or refresh its catalog on the worker launch path.
pub fn cached_limits(agent: &str, model: &str) -> Option<Limits> {
    if model.is_empty() { return None; }
    let cache = CACHE.lock().ok()?;
    let (_, _, list) = cache.iter().find(|(a, at, _)| a == agent && at.elapsed() < KEEP)?;
    list.models.iter().find(|m| m.id == model)?.limits
}

const KEEP: Duration = Duration::from_secs(600);
const LIMIT: Duration = Duration::from_secs(25);
const CLAUDE_EFFORTS: [&str; 5] = ["low", "medium", "high", "xhigh", "max"];
const PI_EFFORTS: [&str; 6] = ["off", "minimal", "low", "medium", "high", "xhigh"];

static CACHE: Mutex<Vec<(String, Instant, ModelList)>> = Mutex::new(Vec::new());

pub fn list(agent: &str, refresh: bool) -> ModelList {
    let agent = agent.trim().to_string();
    if !refresh {
        if let Some((_, _, l)) = CACHE.lock().unwrap().iter().find(|(a, at, _)| *a == agent && at.elapsed() < KEEP) {
            return l.clone();
        }
    }
    let list = read(&agent);
    let mut cache = CACHE.lock().unwrap();
    cache.retain(|(a, _, _)| *a != agent);
    if list.error.is_empty() {
        cache.push((agent, Instant::now(), list.clone()));
    }
    list
}

fn read(agent: &str) -> ModelList {
    let out = |models: Vec<ModelInfo>, source: &str, error: String| ModelList { agent: agent.to_string(), models, source: source.into(), error };
    match agent {
        "claude" => out(claude_models(), "alias Claude Code dan model di transkrip PC ini", String::new()),
        "codex" => match run_cli(agent, &["debug", "models"]).and_then(|t| codex_models(&t)) {
            Ok(m) => out(m, "codex debug models", String::new()),
            Err(e) => out(Vec::new(), "codex debug models", e),
        },
        "opencode" => match run_cli(agent, &["models"]).map(|t| opencode_models(&t)) {
            Ok(m) if !m.is_empty() => out(m, "opencode models", String::new()),
            Ok(_) => out(Vec::new(), "opencode models", "OpenCode tidak menyebut model; login provider dulu (opencode auth login).".into()),
            Err(e) => out(Vec::new(), "opencode models", e),
        },
        "pi" => match run_cli(agent, &["--list-models"]).map(|t| pi_models(&t)) {
            Ok(m) if !m.is_empty() => out(m, "pi --list-models", String::new()),
            Ok(_) => out(Vec::new(), "pi --list-models", "Pi tidak menyebut model; login provider dulu.".into()),
            Err(e) => out(Vec::new(), "pi --list-models", e),
        },
        _ => out(Vec::new(), "", "CLI ini tidak punya daftar model; ketik nama modelnya.".into()),
    }
}

/// Runs the agent's CLI (its nvm folder first on PATH) and gives what it printed.
fn run_cli(agent: &str, args: &[&str]) -> Result<String, String> {
    let profile = scan::cached(agent)
        .or_else(|| scan::scan().into_iter().find(|p| p.id == agent))
        .filter(|p| p.found)
        .ok_or_else(|| format!("{agent} tidak ditemukan di PC ini."))?;
    let args: Vec<String> = args.iter().map(|a| a.to_string()).collect();
    let mut cmd = super::host::command(&profile.path, &args);
    if let Some(dir) = &profile.node_dir {
        let path = std::env::var_os("PATH").unwrap_or_default();
        let joined = std::env::join_paths(std::iter::once(dir.clone()).chain(std::env::split_paths(&path))).unwrap_or(path);
        cmd.env("PATH", joined);
    }
    cmd.stdin(Stdio::null());
    let mut child = cmd.spawn().map_err(|e| format!("{agent} tidak bisa dijalankan: {e}"))?;
    // Read while it runs: a long list would fill the pipe and hold the CLI.
    let mut stdout = child.stdout.take().ok_or("tanpa stdout")?;
    let reader = std::thread::spawn(move || {
        let mut buf = Vec::new();
        let _ = std::io::Read::read_to_end(&mut stdout, &mut buf);
        buf
    });
    let started = Instant::now();
    loop {
        match child.try_wait() {
            Ok(Some(_)) => break,
            Ok(None) if started.elapsed() < LIMIT => std::thread::sleep(Duration::from_millis(80)),
            _ => {
                let _ = child.kill();
                return Err(format!("{agent} tidak menjawab dalam {} detik.", LIMIT.as_secs()));
            }
        }
    }
    let bytes = reader.join().unwrap_or_default();
    Ok(String::from_utf8_lossy(&bytes).to_string())
}

/// `codex debug models`: the catalog as JSON; hidden models left out.
pub fn codex_models(text: &str) -> Result<Vec<ModelInfo>, String> {
    let start = text.find('{').ok_or("Codex tidak memberi daftar model (versi lama?).")?;
    let v: Value = serde_json::from_str(text[start..].trim()).map_err(|_| "Daftar model Codex tidak terbaca.".to_string())?;
    Ok(v["models"]
        .as_array()
        .map(|a| a.iter()
            .filter(|m| m["visibility"].as_str() != Some("hide"))
            .filter_map(|m| {
                let id = m["slug"].as_str()?.to_string();
                let efforts = m["supported_reasoning_levels"].as_array().map(|l| l.iter().filter_map(|e| e["effort"].as_str().map(String::from)).collect()).unwrap_or_default();
                let tokens = |key: &str| usize::try_from(m[key].as_u64()?).ok().filter(|n| *n > 0);
                let limits = tokens("context_window").map(|window| Limits { window, output: tokens("max_output_tokens") });
                Some(ModelInfo { limits, name: m["display_name"].as_str().unwrap_or(&id).to_string(), id, efforts })
            })
            .collect())
        .unwrap_or_default())
}

/// `opencode models`: one provider/model a line.
pub fn opencode_models(text: &str) -> Vec<ModelInfo> {
    text.lines()
        .map(str::trim)
        .filter(|l| l.contains('/') && !l.contains(char::is_whitespace))
        .map(|l| ModelInfo { limits: None, id: l.to_string(), name: String::new(), efforts: Vec::new() })
        .collect()
}

/// `pi --list-models`: a table of provider, model, …, thinking.
pub fn pi_models(text: &str) -> Vec<ModelInfo> {
    let mut lines = text.lines().map(str::trim).filter(|l| !l.is_empty());
    let Some(head) = lines.next() else { return Vec::new() };
    let cols: Vec<&str> = head.split_whitespace().collect();
    let thinking = cols.iter().position(|c| c.eq_ignore_ascii_case("thinking"));
    if cols.first().map(|c| c.to_lowercase()) != Some("provider".into()) {
        return Vec::new();
    }
    lines
        .filter_map(|l| {
            let f: Vec<&str> = l.split_whitespace().collect();
            let (provider, model) = (f.first()?, f.get(1)?);
            let thinks = thinking.and_then(|i| f.get(i)).is_some_and(|t| t.eq_ignore_ascii_case("yes"));
            let size = |key: &str| capacity(f.get(cols.iter().position(|c| c.eq_ignore_ascii_case(key))?)?);
            let limits = size("context").map(|window| Limits { window, output: size("max-out") });
            Some(ModelInfo { limits, id: format!("{provider}/{model}"), name: String::new(), efforts: if thinks { PI_EFFORTS.map(String::from).to_vec() } else { Vec::new() } })
        })
        .collect()
}

/// Claude Code: its aliases, then the full names its transcripts on this PC used.
fn claude_models() -> Vec<ModelInfo> {
    let efforts = CLAUDE_EFFORTS.map(String::from).to_vec();
    let mut out: Vec<ModelInfo> = ["fable", "opus", "sonnet", "haiku"]
        .into_iter()
        .map(|a| ModelInfo { limits: None, id: a.into(), name: "alias, model terbaru".into(), efforts: efforts.clone() })
        .collect();
    if let Some(home) = crate::infra::platform::home() {
        for name in seen_models(&home.join(".claude").join("projects")) {
            out.push(ModelInfo { limits: None, id: name, name: "pernah dipakai di PC ini".into(), efforts: efforts.clone() });
        }
    }
    out
}

/// The `"model":"claude-…"` names in the newest transcripts (their last part only).
fn seen_models(dir: &Path) -> Vec<String> {
    let mut files: Vec<(std::time::SystemTime, PathBuf)> = Vec::new();
    for project in std::fs::read_dir(dir).into_iter().flatten().flatten() {
        for f in std::fs::read_dir(project.path()).into_iter().flatten().flatten() {
            let path = f.path();
            if path.extension().is_some_and(|e| e == "jsonl") {
                if let Ok(at) = f.metadata().and_then(|m| m.modified()) {
                    files.push((at, path));
                }
            }
        }
    }
    files.sort_by_key(|x| std::cmp::Reverse(x.0));
    let mut seen: HashMap<String, ()> = HashMap::new();
    let mut order = Vec::new();
    for (_, path) in files.into_iter().take(30) {
        let Ok(bytes) = std::fs::read(&path) else { continue };
        let tail = &bytes[bytes.len().saturating_sub(200_000)..];
        for name in model_names(&String::from_utf8_lossy(tail)) {
            if seen.insert(name.clone(), ()).is_none() {
                order.push(name);
            }
        }
    }
    order
}

pub fn model_names(text: &str) -> Vec<String> {
    let mut out = Vec::new();
    for part in text.split("\"model\":\"").skip(1) {
        let name: String = part.chars().take_while(|c| *c != '"').collect();
        if name.starts_with("claude-") && name.len() < 60 && !out.contains(&name) {
            out.push(name);
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn optional_context_limits_are_model_specific() {
        let models = pi_models("provider model context max-out\na large 1M 64K\na tiny 8K 4K\na unknown - -");
        assert_eq!(models[0].limits.unwrap().window, 1_000_000);
        assert_eq!(models[1].limits, Some(Limits { window: 8000, output: Some(4000) }));
        assert_eq!(models[2].limits, None);
        let catalog = codex_models(r#"{"models":[{"slug":"test","context_window":32000,"max_output_tokens":8000}]}"#).unwrap();
        assert_eq!(catalog[0].limits, Some(Limits { window: 32000, output: Some(8000) }));
        assert!(cached_limits("unlisted", "missing").is_none());
        assert!(capacity("99999999999999999999M").is_none());
    }

    #[test]
    fn each_cli_list_is_read() {
        let codex = r#"{"models":[{"slug":"gpt-6.2-sol","display_name":"GPT-6.2-Sol","visibility":"list","supported_reasoning_levels":[{"effort":"low"},{"effort":"high"}]},{"slug":"gpt-reserve","visibility":"hide"}]}"#;
        let m = codex_models(codex).unwrap();
        assert_eq!(m, vec![ModelInfo { limits: None, id: "gpt-6.2-sol".into(), name: "GPT-6.2-Sol".into(), efforts: vec!["low".into(), "high".into()] }]);
        assert!(codex_models("error: unknown command").is_err());

        let oc = opencode_models("opencode/big-pickle\ndeepseek/deepseek-flash\n\nsome warning text\n");
        assert_eq!(oc.iter().map(|m| m.id.as_str()).collect::<Vec<_>>(), ["opencode/big-pickle", "deepseek/deepseek-flash"]);

        let pi = pi_models("provider  model  context  max-out  thinking  images\ndeepseek  deepseek-flash  1M  384K  yes  yes\nvyce  tiny  8K  4K  no  no\n");
        assert_eq!(pi[0].id, "deepseek/deepseek-flash");
        assert!(!pi[0].efforts.is_empty() && pi[1].efforts.is_empty());
        assert!(pi_models("Error: no providers").is_empty());

        assert_eq!(model_names(r#"{"message":{"model":"claude-opus-5-5","x":1}} {"model":"claude-opus-5-5"} {"model":"<synthetic>"}"#), vec!["claude-opus-5-5".to_string()]);
    }
}
