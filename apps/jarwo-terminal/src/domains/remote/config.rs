//! Who may use the phone link: the switch, the paired phones (a token each,
//! kept here only as a SHA-256), a one-time pairing code, and Tailscale —
//! its name for this PC and whether `tailscale serve` forwards to us.

use std::io::{self, Read};
use std::path::PathBuf;
use std::sync::Mutex;
use std::time::Duration;

use rand::Rng;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

use crate::helpers::time::now_ms;

const BUDDY_PORT: u16 = 47821;
const DEFAULT_PORT: u16 = 47822;
const HTTPS_PORT: u16 = 8443;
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
    std::fs::read(path()).map_or_else(|_| Config::default(), |bytes| decode(&bytes))
}

fn decode(bytes: &[u8]) -> Config {
    let mut config: Config = serde_json::from_slice(bytes).unwrap_or_default();
    if config.port == BUDDY_PORT {
        config.port = DEFAULT_PORT;
    }
    config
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
    pub https_url: String,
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
    let stdout = child.stdout.take().expect("stdout is piped");
    let stderr = child.stderr.take().expect("stderr is piped");
    std::thread::scope(|scope| {
        // Serve and status can write more than the platform's pipe buffer.
        let stdout = scope.spawn(move || read_text(stdout));
        let stderr = scope.spawn(move || read_text(stderr));
        let started = std::time::Instant::now();
        let status = loop {
            let error = match child.try_wait() {
                Ok(Some(status)) => break Ok(status),
                Ok(None) if started.elapsed() < Duration::from_secs(10) => {
                    std::thread::sleep(Duration::from_millis(50));
                    continue;
                }
                Ok(None) => "Tailscale tidak menjawab.".to_string(),
                Err(e) => e.to_string(),
            };
            let _ = child.kill();
            let _ = child.wait();
            break Err(error);
        }?;
        let reader = if status.success() { stdout } else { stderr };
        let output = reader.join().map_err(|_| "Pembaca Tailscale gagal.")?.map_err(|e| e.to_string())?;
        if status.success() {
            Ok(output)
        } else if output.trim().is_empty() {
            Err(format!("Tailscale gagal ({status})."))
        } else {
            Err(output.trim().to_string())
        }
    })
}

fn read_text(mut stream: impl Read) -> io::Result<String> {
    let mut bytes = Vec::new();
    stream.read_to_end(&mut bytes)?;
    Ok(String::from_utf8_lossy(&bytes).into_owned())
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
    if !t.dns_name.is_empty() {
        t.https_url = format!("https://{}:{HTTPS_PORT}", t.dns_name);
        match serve_config().and_then(|config| serves_desktop(&config, &t.dns_name, port)) {
            Ok(serving) => t.serving = serving,
            Err(e) => t.error = e,
        }
    }
    t
}

fn serve_config() -> Result<serde_json::Value, String> {
    let status = run(&["serve", "status", "--json"])?;
    if status.trim().is_empty() {
        return Ok(serde_json::Value::Null);
    }
    serde_json::from_str(&status).map_err(|e| e.to_string())
}

fn serves_desktop(config: &serde_json::Value, host: &str, port: u16) -> Result<bool, String> {
    let endpoint = format!("{host}:{HTTPS_PORT}");
    let listener = &config["TCP"][HTTPS_PORT.to_string()];
    let root = &config["Web"][&endpoint]["Handlers"]["/"];
    if config["AllowFunnel"][&endpoint] == true {
        return Err(format!("Port {HTTPS_PORT} dipakai Tailscale Funnel."));
    }
    let https = listener["HTTPS"] == true;
    if root.is_null() && (listener.is_null() || https) {
        return Ok(false);
    }
    let proxy = root["Proxy"].as_str().unwrap_or_default().trim_end_matches('/');
    if https && (proxy == format!("http://127.0.0.1:{port}") || proxy == format!("http://localhost:{port}")) {
        return Ok(true);
    }
    Err(format!("Endpoint Tailscale di port {HTTPS_PORT} sudah dipakai layanan lain."))
}

/// Use a dedicated Serve endpoint so Buddy can keep the default HTTPS listener.
pub fn serve(port: u16, on: bool) -> Result<Tailscale, String> {
    let mut status = tailscale(port);
    if !status.error.is_empty() {
        return Err(status.error);
    }
    if status.https_url.is_empty() {
        return Err("Tailscale belum terhubung.".into());
    }
    if status.serving == on {
        return Ok(status);
    }
    let https = format!("--https={HTTPS_PORT}");
    if on {
        let target = format!("http://127.0.0.1:{port}");
        run(&["serve", "--bg", &https, &target])?;
    } else {
        run(&["serve", &https, "off"])?;
    }
    status.serving = serve_config().and_then(|config| serves_desktop(&config, &status.dns_name, port))?;
    Ok(status)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn desktop_does_not_use_buddys_loopback_port() {
        assert_ne!(Config::default().port, 47821);
        let legacy = decode(br#"{"enabled":true,"port":47821,"devices":[{"id":"d","name":"HP","paired_ms":1,"last_ms":2,"login":"","token_sha256":"hash"}]}"#);
        assert_eq!(legacy.port, Config::default().port);
        assert!(legacy.enabled);
        assert_eq!(legacy.devices[0].token_sha256, "hash");
        assert_eq!(decode(br#"{"enabled":true,"port":48000}"#).port, 48000);
    }

    #[test]
    fn serve_status_matches_the_desktop_listener_and_exact_proxy() {
        let host = "pc.example.ts.net";
        let mut config = serde_json::json!({
            "TCP": { "443": {"HTTPS": true}, "8443": {"HTTPS": true} },
            "Web": { "pc.example.ts.net:443": {"Handlers": {"/": {"Proxy": "http://127.0.0.1:47822"}}} }
        });
        assert_eq!(serves_desktop(&config, host, 47822), Ok(false));
        config["Web"]["pc.example.ts.net:8443"] = serde_json::json!({"Handlers": {"/": {"Proxy": "http://localhost:47822/"}}});
        assert_eq!(serves_desktop(&config, host, 47822), Ok(true));
        assert!(serves_desktop(&config, host, 4782).is_err());
        config["AllowFunnel"] = serde_json::json!({"pc.example.ts.net:8443": true});
        assert!(serves_desktop(&config, host, 47822).is_err());
    }
}
