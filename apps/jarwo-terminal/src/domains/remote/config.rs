//! Who may use the phone link: the switch, the paired phones (a token each,
//! kept here only as a SHA-256), a one-time pairing code, and Tailscale —
//! its name for this PC and whether `tailscale serve` forwards to us.

use std::path::PathBuf;
use std::sync::Mutex;
use std::time::Duration;

use rand::Rng;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

use crate::helpers::time::now_ms;

pub const DEFAULT_PORT: u16 = 47821;
/// A pairing code lives this long, and allows this many wrong guesses.
const PAIR_MS: u64 = 10 * 60 * 1000;
const PAIR_TRIES: u32 = 5;

#[derive(Serialize, Deserialize, Clone)]
pub struct Device {
    pub id: String,
    pub name: String,
    pub paired_ms: u64,
    pub last_ms: u64,
    /// The Tailscale login the phone came through, when the proxy said.
    #[serde(default)]
    pub login: String,
}

#[derive(Serialize, Deserialize)]
pub struct Config {
    pub enabled: bool,
    pub port: u16,
    #[serde(default)]
    devices: Vec<StoredDevice>,
}

/// On disk the token's hash is kept too (Device, for the window, has none).
#[derive(Serialize, Deserialize, Clone)]
struct StoredDevice {
    id: String,
    name: String,
    token_sha256: String,
    paired_ms: u64,
    last_ms: u64,
    #[serde(default)]
    login: String,
}

impl Default for Config {
    fn default() -> Self {
        Self { enabled: false, port: DEFAULT_PORT, devices: Vec::new() }
    }
}

fn path() -> PathBuf {
    crate::infra::platform::config_dir().join("terminal-remote.json")
}

static LOCK: Mutex<()> = Mutex::new(());

pub fn load() -> Config {
    std::fs::read(path()).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default()
}

fn save(config: &Config) -> Result<(), String> {
    let p = path();
    if let Some(dir) = p.parent() {
        std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    let bytes = serde_json::to_vec_pretty(config).map_err(|e| e.to_string())?;
    crate::infra::platform::atomic_write(&p, &bytes, "terminal-remote")
}

pub fn set_enabled(on: bool) -> Result<Config, String> {
    let _g = LOCK.lock().unwrap();
    let mut c = load();
    c.enabled = on;
    save(&c)?;
    Ok(c)
}

pub fn devices() -> Vec<Device> {
    load()
        .devices
        .into_iter()
        .map(|d| Device { id: d.id, name: d.name, paired_ms: d.paired_ms, last_ms: d.last_ms, login: d.login })
        .collect()
}

pub fn remove_device(id: &str) -> Result<(), String> {
    let _g = LOCK.lock().unwrap();
    let mut c = load();
    c.devices.retain(|d| d.id != id);
    save(&c)
}

fn sha(text: &str) -> String {
    Sha256::digest(text.as_bytes()).iter().map(|b| format!("{b:02x}")).collect()
}

/// The paired phone a token belongs to (its last visit noted).
pub fn check_token(token: &str, login: &str) -> Option<Device> {
    if token.len() < 32 {
        return None;
    }
    let _g = LOCK.lock().unwrap();
    let mut c = load();
    let hash = sha(token);
    let d = c.devices.iter_mut().find(|d| d.token_sha256 == hash)?;
    d.last_ms = now_ms();
    if !login.is_empty() {
        d.login = login.to_string();
    }
    let out = Device { id: d.id.clone(), name: d.name.clone(), paired_ms: d.paired_ms, last_ms: d.last_ms, login: d.login.clone() };
    let _ = save(&c);
    Some(out)
}

struct Pairing {
    code: String,
    until_ms: u64,
    tries: u32,
}

static PAIRING: Mutex<Option<Pairing>> = Mutex::new(None);

/// A new 8-digit code for the next phone; the previous one stops working.
pub fn start_pairing() -> (String, u64) {
    let code: String = (0..8).map(|_| char::from(b'0' + rand::thread_rng().gen_range(0..10))).collect();
    let until_ms = now_ms() + PAIR_MS;
    *PAIRING.lock().unwrap() = Some(Pairing { code: code.clone(), until_ms, tries: 0 });
    (code, until_ms)
}

pub fn pairing_open() -> Option<u64> {
    PAIRING.lock().unwrap().as_ref().filter(|p| p.until_ms > now_ms()).map(|p| p.until_ms)
}

/// The phone sent the code: a token for it, once. Wrong guesses use up
/// the code.
pub fn pair(code: &str, name: &str, login: &str) -> Result<String, String> {
    {
        let mut slot = PAIRING.lock().unwrap();
        let p = slot.as_mut().ok_or("Tidak ada pairing yang dibuka di PC")?;
        if p.until_ms < now_ms() {
            *slot = None;
            return Err("Kode pairing kedaluwarsa".into());
        }
        if p.code != code.trim() {
            p.tries += 1;
            if p.tries >= PAIR_TRIES {
                *slot = None;
            }
            return Err("Kode salah".into());
        }
        *slot = None;
    }
    let token: String = (0..32).map(|_| format!("{:02x}", rand::thread_rng().gen::<u8>())).collect();
    let _g = LOCK.lock().unwrap();
    let mut c = load();
    let now = now_ms();
    let name: String = name.trim().chars().take(40).collect();
    c.devices.push(StoredDevice {
        id: format!("d{now:x}"),
        name: if name.is_empty() { "HP".into() } else { name },
        token_sha256: sha(&token),
        paired_ms: now,
        last_ms: now,
        login: login.to_string(),
    });
    save(&c)?;
    Ok(token)
}

// ── Tailscale ───────────────────────────────────────────────────────────────

#[derive(Serialize, Default)]
pub struct Tailscale {
    pub installed: bool,
    /// This PC's name on the tailnet ("pc-owner.tail1234.ts.net").
    pub dns_name: String,
    /// `tailscale serve` forwards HTTPS to our port.
    pub serving: bool,
    pub error: String,
}

pub(crate) fn tailscale_exe() -> Option<PathBuf> {
    crate::domains::agent::host::find_on_path("tailscale").or_else(|| {
        let p = PathBuf::from(r"C:\Program Files\Tailscale\tailscale.exe");
        p.is_file().then_some(p)
    })
}

pub(crate) fn run(args: &[&str]) -> Result<String, String> {
    let exe = tailscale_exe().ok_or("Tailscale tidak terpasang")?;
    let args: Vec<String> = args.iter().map(|a| a.to_string()).collect();
    let mut cmd = crate::domains::agent::host::command(&exe, &args);
    cmd.stdin(std::process::Stdio::null());
    let mut child = cmd.spawn().map_err(|e| e.to_string())?;
    let started = std::time::Instant::now();
    while child.try_wait().map_err(|e| e.to_string())?.is_none() {
        if started.elapsed() > Duration::from_secs(10) {
            let _ = child.kill();
            return Err("tailscale tidak menjawab".into());
        }
        std::thread::sleep(Duration::from_millis(50));
    }
    let out = child.wait_with_output().map_err(|e| e.to_string())?;
    let text = String::from_utf8_lossy(&out.stdout).to_string();
    if out.status.success() {
        Ok(text)
    } else {
        Err(String::from_utf8_lossy(&out.stderr).trim().to_string())
    }
}

pub fn tailscale(port: u16) -> Tailscale {
    if tailscale_exe().is_none() {
        return Tailscale::default();
    }
    let mut t = Tailscale { installed: true, ..Default::default() };
    match run(&["status", "--json"]).and_then(|s| serde_json::from_str::<serde_json::Value>(&s).map_err(|e| e.to_string())) {
        Ok(v) => t.dns_name = v["Self"]["DNSName"].as_str().unwrap_or_default().trim_end_matches('.').to_string(),
        Err(e) => t.error = e,
    }
    t.serving = run(&["serve", "status", "--json"]).map(|s| s.contains(&format!("127.0.0.1:{port}")) || s.contains(&format!("localhost:{port}"))).unwrap_or(false);
    t
}

/// `tailscale serve --bg <port>`: HTTPS on this PC's tailnet name → our
/// loopback port. Tailnet only — never `funnel` (the open internet).
pub fn serve(port: u16, on: bool) -> Result<Tailscale, String> {
    let port_text = port.to_string();
    if on {
        run(&["serve", "--bg", &port_text])?;
    } else {
        run(&["serve", "--https=443", "off"])?;
    }
    Ok(tailscale(port))
}
