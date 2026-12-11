//! What the window asks for a plugin's sake: its page in Setelan, running
//! one of its commands, a web page it wants opened, a file it wants saved.

use std::path::{Path, PathBuf};
use std::time::Duration;

use base64::Engine as _;
use serde_json::{json, Map, Value};

use super::model::{read, Fail, Manifest};
use super::{active, data, log, mcp, store, worker};

const MAX_TEMPLATE: u64 = 8 * 1024 * 1024;
const COMMAND: Duration = Duration::from_secs(120);

fn manifest(id: &str) -> Result<(store::Installed, Manifest), String> {
    let p = store::load().installed.into_iter().find(|p| p.id == id).ok_or("Plugin ini tidak terpasang")?;
    let m = Manifest::load(&p.dir())?;
    Ok((p, m))
}

/// A plugin's own page: what it brings and may do, its settings, its MCP servers, what it said.
pub fn details(id: &str) -> Result<Value, String> {
    let (p, m) = manifest(id)?;
    let name = |v: &Value| ["title", "name", "label", "id", "on", "event", "key", "command"].iter().find_map(|k| v[*k].as_str()).or(v.as_str()).unwrap_or_default().to_string();
    let brings: Map<String, Value> = m.kinds().into_iter().map(|k| (k.clone(), json!(m.list(&k).iter().map(name).collect::<Vec<_>>()))).collect();
    let active = active::one(id).ok();
    Ok(json!({
        "item": m.item(p.id.clone(), p.origin, p.source.clone()),
        "enabled": p.enabled,
        "asks": !p.allowed(&m),
        "dir": p.dir(),
        "brings": brings,
        "settings": active.as_ref().map(data::form),
        "servers": active.as_ref().map(mcp::servers).unwrap_or_default(),
        "log": log::read(id),
    }))
}

/// Runs a plugin's command; what its worker answered.
pub fn command(id: &str, command: &str, input: Value) -> Result<Value, Fail> {
    let p = active::one(id)?;
    if !p.manifest.list("commands").iter().any(|c| c["id"] == command) {
        return Err(Fail::new("unknown_method", "perintah ini tidak ada di plugin"));
    }
    worker::ask(&p, "command", command, input, Value::Null, COMMAND)
}

/// Starts a plugin's worker anew (after its files changed).
pub fn restart(id: &str) {
    worker::stop(id);
    super::events::refresh();
}

/// Takes a plugin's MCP servers out of the agents (it goes off or away).
pub fn forget_servers(id: &str) {
    if let Ok((_, m)) = manifest(id) {
        if !m.list("mcpServers").is_empty() {
            mcp::remove_all(id, &m);
        }
    }
}

pub fn set_server(id: &str, server: &str, agent: &str, on: bool) -> Result<(), String> {
    mcp::set(id, server, agent, on)
}

pub fn set_setting(id: &str, key: &str, value: Value) -> Result<(), String> {
    data::set_setting(&active::one(id).map_err(|e| e.message)?, key, value)
}

/// What a new file of a plugin's kind starts with, as base64.
pub fn template(id: &str, path: &str) -> Result<String, String> {
    let p = active::one(id).map_err(|e| e.message)?;
    if path.is_empty() {
        return Ok(String::new());
    }
    Ok(base64::engine::general_purpose::STANDARD.encode(read(&p.dir, path, MAX_TEMPLATE)?))
}

/// A web page in the default browser; the window asked the owner first.
pub fn open_url(url: &str) -> Result<(), String> {
    let known = ["https://", "http://", "mailto:"].iter().any(|s| url.starts_with(s));
    if !known || url.len() > 2000 || url.chars().any(|c| c.is_whitespace() || c.is_control() || matches!(c, '"' | '\'' | '<' | '>' | '`' | '^' | '|')) {
        return Err("alamat ini tidak bisa dibuka".into());
    }
    #[cfg(windows)]
    let opened = std::process::Command::new("rundll32.exe").arg("url.dll,FileProtocolHandler").arg(url).spawn();
    #[cfg(not(windows))]
    let opened = std::process::Command::new("xdg-open").arg(url).spawn();
    opened.map(drop).map_err(|e| e.to_string())
}

/// Files that run when opened are never saved for a plugin.
const RUNS: [&str; 42] = [
    "exe", "msi", "msix", "appx", "bat", "cmd", "com", "scr", "pif", "ps1", "psm1", "psd1", "vbs", "vbe", "js", "jse", "mjs", "cjs", "wsf", "wsh", "hta", "cpl", "dll", "sys", "lnk", "url", "reg", "jar", "sh",
    "bash", "zsh", "app", "dmg", "pkg", "deb", "rpm", "run", "desktop", "iso", "img", "vhd", "vhdx",
];

/// A name that stays in its folder and cannot run.
fn file_name(name: &str) -> Result<String, String> {
    let last = name.rsplit(['/', '\\']).next().unwrap_or_default();
    let clean: String = last.chars().filter(|c| !c.is_control() && !matches!(c, '<' | '>' | ':' | '"' | '|' | '?' | '*')).take(120).collect();
    let clean = clean.trim().trim_end_matches('.').trim_start_matches('.').to_string();
    let end = clean.rsplit_once('.').map(|(_, e)| e.trim().to_ascii_lowercase()).unwrap_or_default();
    if clean.is_empty() {
        return Ok("file.txt".into());
    }
    if RUNS.contains(&end.as_str()) {
        return Err(format!("file .{end} tidak boleh disimpan plugin"));
    }
    Ok(clean)
}

/// Saves a plugin's file into the folder the owner picked, beside what is there.
pub fn save_as(folder: &str, name: &str, data: &str) -> Result<PathBuf, String> {
    let folder = Path::new(folder);
    if !folder.is_absolute() || !folder.is_dir() {
        return Err("folder tidak ada".into());
    }
    let bytes = base64::engine::general_purpose::STANDARD.decode(data).map_err(|e| e.to_string())?;
    let name = file_name(name)?;
    let (stem, end) = name.rsplit_once('.').map(|(s, e)| (s.to_string(), format!(".{e}"))).unwrap_or((name.clone(), String::new()));
    let mut file = folder.join(&name);
    let mut n = 2;
    while file.exists() {
        file = folder.join(format!("{stem} ({n}){end}"));
        n += 1;
    }
    std::fs::write(&file, bytes).map_err(|e| e.to_string())?;
    // Windows warns before opening what did not come from the owner.
    #[cfg(windows)]
    let _ = std::fs::write(format!("{}:Zone.Identifier", file.display()), "[ZoneTransfer]\r\nZoneId=3\r\n");
    Ok(file)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_saved_file_stays_in_its_folder_and_cannot_run() {
        assert_eq!(file_name("../../x/chart.png").unwrap(), "chart.png");
        assert_eq!(file_name("a:b?.svg").unwrap(), "ab.svg");
        assert_eq!(file_name("").unwrap(), "file.txt");
        for bad in ["a.exe", "a.PS1", "a.exe.", "a.lnk "] {
            assert!(file_name(bad).is_err(), "{bad}");
        }
        assert!(open_url("file:///c:/x").is_err() && open_url("https://x y").is_err());
    }
}
