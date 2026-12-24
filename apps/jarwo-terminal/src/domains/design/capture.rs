//! Renders a page for the agent's design tools (domains/design/tool.rs): headless
//! Microsoft Edge (always on Windows; Chrome as a fallback), driven over the
//! DevTools protocol on loopback. One browser is kept while the agent is
//! looking and closed after two quiet minutes; it lives in a job object, so
//! it goes when Buddy goes. Each call opens its own tab and closes it.
//!
//! The page comes from the Desain view's page server (domains/design/server.rs), so
//! the agent sees exactly what the owner sees there.

use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use futures_util::{SinkExt, StreamExt};
use serde_json::{json, Value};
use tokio::net::TcpStream;
use tokio_tungstenite::tungstenite::Message;
use tokio_tungstenite::{MaybeTlsStream, WebSocketStream};

const IDLE_CLOSE: Duration = Duration::from_secs(120);
const START_WAIT: Duration = Duration::from_secs(15);
const LOAD_WAIT: Duration = Duration::from_secs(15);

/// Move owned CDP payloads out of their wrapper, including large base64 PNGs.
/// Missing/malformed fields keep the old read-only indexing behaviour: null.
fn take_field(value: &mut Value, key: &str) -> Value {
    value.get_mut(key).map(Value::take).unwrap_or_default()
}
/// Taller pages are cut here; the agent asks again with `dari_y`.
pub const MAX_HEIGHT: u32 = 4000;

pub(crate) struct Browser {
    child: Child,
    /// `ws://127.0.0.1:<port>/devtools/browser/<id>`
    pub(crate) ws: String,
    used: Instant,
    #[cfg(windows)]
    _job: Option<crate::domains::session::pty::job::Job>,
}

static BROWSER: Mutex<Option<Browser>> = Mutex::new(None);
static WATCH: std::sync::Once = std::sync::Once::new();

fn executable() -> Option<PathBuf> {
    let env = |k: &str| std::env::var_os(k).map(PathBuf::from);
    let mut found = Vec::new();
    for base in [env("ProgramFiles(x86)"), env("ProgramFiles"), env("LOCALAPPDATA")].into_iter().flatten() {
        found.push(base.join(r"Microsoft\Edge\Application\msedge.exe"));
        found.push(base.join(r"Google\Chrome\Application\chrome.exe"));
    }
    found.into_iter().find(|p| p.is_file()).or_else(|| ["msedge", "chrome", "chromium", "google-chrome"].iter().find_map(|n| crate::domains::agent::host::find_on_path(n)))
}

/// The running browser's DevTools address, starting one when needed.
fn browser() -> Result<String, String> {
    let mut guard = BROWSER.lock().unwrap();
    if let Some(b) = guard.as_mut() {
        if matches!(b.child.try_wait(), Ok(None)) {
            b.used = Instant::now();
            return Ok(b.ws.clone());
        }
    }
    *guard = None;
    // A profile of its own per start: a second browser on the same profile
    // would hand its window to the first and exit.
    let base = crate::infra::platform::state_dir().join("design-browser");
    for old in std::fs::read_dir(&base).into_iter().flatten().flatten() {
        let _ = std::fs::remove_dir_all(old.path());
    }
    let stamp = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0);
    let started = launch(&base.join(format!("p{}-{stamp}", std::process::id())))?;
    let ws = started.ws.clone();
    *guard = Some(started);
    WATCH.call_once(|| {
        std::thread::spawn(|| loop {
            std::thread::sleep(Duration::from_secs(30));
            let mut guard = BROWSER.lock().unwrap();
            if guard.as_ref().is_some_and(|b| b.used.elapsed() > IDLE_CLOSE) {
                if let Some(mut b) = guard.take() {
                    let _ = b.child.kill();
                    tracing::info!("design tools: headless browser closed (idle)");
                }
            }
        });
    });
    Ok(ws)
}

impl Browser {
    /// Ends it and everything it started.
    pub(crate) fn close(mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }

    pub(crate) fn pid(&self) -> u32 {
        self.child.id()
    }
}

/// A headless browser on this profile folder, its DevTools port on loopback.
pub(crate) fn launch(profile: &Path) -> Result<Browser, String> {
    let exe = executable().ok_or("Microsoft Edge / Chrome tidak ditemukan di PC ini")?;
    std::fs::create_dir_all(profile).map_err(|e| e.to_string())?;
    let mut cmd = Command::new(&exe);
    cmd.args([
        "--headless=new",
        "--remote-debugging-address=127.0.0.1",
        "--remote-debugging-port=0",
        "--no-first-run",
        "--no-default-browser-check",
        "--disable-extensions",
        "--disable-sync",
        "--disable-background-networking",
        "--hide-scrollbars",
        "--mute-audio",
    ])
    .arg(format!("--user-data-dir={}", profile.display()))
    .arg("about:blank")
    .stdin(Stdio::null())
    .stdout(Stdio::null())
    .stderr(Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }
    let child = cmd.spawn().map_err(|e| format!("browser tidak bisa dijalankan: {e}"))?;
    #[cfg(windows)]
    let job = {
        use std::os::windows::io::AsRawHandle;
        crate::domains::session::pty::job::Job::for_process(child.as_raw_handle() as _)
    };
    let ws = wait_port(profile)?;
    tracing::info!(browser = %exe.display(), "headless browser started");
    Ok(Browser {
        child,
        ws,
        used: Instant::now(),
        #[cfg(windows)]
        _job: job,
    })
}

/// The browser writes its port and path to `DevToolsActivePort`.
fn wait_port(profile: &Path) -> Result<String, String> {
    let file = profile.join("DevToolsActivePort");
    let started = Instant::now();
    while started.elapsed() < START_WAIT {
        if let Ok(text) = std::fs::read_to_string(&file) {
            let mut lines = text.lines();
            if let (Some(port), Some(path)) = (lines.next(), lines.next()) {
                if port.parse::<u16>().is_ok() {
                    return Ok(format!("ws://127.0.0.1:{port}{path}"));
                }
            }
        }
        std::thread::sleep(Duration::from_millis(100));
    }
    Err("browser tidak siap dalam 15 detik".into())
}

/// One DevTools connection: commands by id, events kept until read.
struct Cdp {
    ws: WebSocketStream<MaybeTlsStream<TcpStream>>,
    next: u64,
    events: Vec<Value>,
}

impl Cdp {
    async fn open(url: &str) -> Result<Cdp, String> {
        let (ws, _) = tokio_tungstenite::connect_async(url).await.map_err(|e| format!("DevTools: {e}"))?;
        Ok(Cdp { ws, next: 0, events: Vec::new() })
    }

    async fn call(&mut self, method: &str, params: Value, session: Option<&str>) -> Result<Value, String> {
        self.next += 1;
        let id = self.next;
        let mut msg = json!({ "id": id, "method": method, "params": params });
        if let Some(s) = session {
            msg["sessionId"] = json!(s);
        }
        self.ws.send(Message::Text(msg.to_string())).await.map_err(|e| e.to_string())?;
        let mut reply = tokio::time::timeout(LOAD_WAIT * 2, async {
            loop {
                let Some(frame) = self.ws.next().await else { return Err("DevTools tertutup".to_string()) };
                let Ok(Message::Text(text)) = frame else { continue };
                let Ok(v) = serde_json::from_str::<Value>(&text) else { continue };
                if v["id"] == id {
                    return Ok(v);
                }
                if v.get("method").is_some() {
                    self.events.push(v);
                }
            }
        })
        .await
        .map_err(|_| format!("{method}: tidak dijawab"))??;
        match reply.get("error") {
            Some(e) => Err(format!("{method}: {}", e["message"].as_str().unwrap_or("gagal"))),
            None => Ok(take_field(&mut reply, "result")),
        }
    }

    async fn wait_event(&mut self, method: &str, timeout: Duration) -> bool {
        if self.events.iter().any(|e| e["method"] == method) {
            return true;
        }
        tokio::time::timeout(timeout, async {
            while let Some(frame) = self.ws.next().await {
                if let Ok(Message::Text(text)) = frame {
                    if serde_json::from_str::<Value>(&text).is_ok_and(|v| v["method"] == method) {
                        return true;
                    }
                }
            }
            false
        })
        .await
        .unwrap_or(false)
    }
}

/// A tab with the page loaded at `width`; `work` runs in it, then it closes.
/// Not phone emulation: a page without a viewport meta tag would be laid out
/// at 980px and shrunk, unlike the Desain view the owner looks at.
async fn with_page<T>(url: &str, width: u32, dark: bool, work: impl AsyncFnOnce(&mut Cdp, &str) -> Result<T, String>) -> Result<T, String> {
    let ws = tauri::async_runtime::spawn_blocking(browser).await.map_err(|e| e.to_string())??;
    let mut cdp = Cdp::open(&ws).await?;
    let target = cdp.call("Target.createTarget", json!({ "url": "about:blank" }), None).await?["targetId"].as_str().unwrap_or_default().to_string();
    let session = cdp.call("Target.attachToTarget", json!({ "targetId": target, "flatten": true }), None).await?["sessionId"].as_str().unwrap_or_default().to_string();
    let s = Some(session.as_str());
    let result = async {
        cdp.call("Page.enable", json!({}), s).await?;
        cdp.call("Emulation.setDeviceMetricsOverride", json!({ "width": width, "height": 900, "deviceScaleFactor": 1, "mobile": false }), s).await?;
        cdp.call("Emulation.setEmulatedMedia", json!({ "features": [{ "name": "prefers-color-scheme", "value": if dark { "dark" } else { "light" } }] }), s).await?;
        cdp.events.clear();
        cdp.call("Page.navigate", json!({ "url": url }), s).await?;
        if !cdp.wait_event("Page.loadEventFired", LOAD_WAIT).await {
            return Err("halaman tidak selesai dimuat dalam 15 detik".into());
        }
        // Web fonts and a frame for late layout.
        let _ = cdp.call("Runtime.evaluate", json!({ "expression": "document.fonts.ready.then(() => new Promise(r => setTimeout(r, 250)))", "awaitPromise": true }), s).await;
        work(&mut cdp, &session).await
    }
    .await;
    let _ = cdp.call("Target.closeTarget", json!({ "targetId": target }), None).await;
    result
}

pub struct Shot {
    /// PNG, base64.
    pub png: String,
    pub height: u32,
}

pub async fn screenshot(url: &str, width: u32, dark: bool, from_y: u32) -> Result<Shot, String> {
    with_page(url, width, dark, async move |cdp: &mut Cdp, session: &str| {
        let s = Some(session);
        let measured = cdp.call("Runtime.evaluate", json!({ "expression": "Math.max(document.documentElement.scrollHeight, document.body ? document.body.scrollHeight : 0)", "returnByValue": true }), s).await?;
        let page_height = measured["result"]["value"].as_f64().unwrap_or(900.0).max(1.0) as u32;
        let from_y = from_y.min(page_height.saturating_sub(1));
        let height = (page_height - from_y).clamp(1, MAX_HEIGHT);
        let mut shot = cdp
            .call("Page.captureScreenshot", json!({ "format": "png", "captureBeyondViewport": true, "clip": { "x": 0, "y": from_y, "width": width, "height": height, "scale": 1 } }), s)
            .await?;
        let png = match take_field(&mut shot, "data") { Value::String(png) => png, _ => String::new() };
        Ok(Shot { png, height })
    })
    .await
}

/// Up to 10 elements matching `selector`: box, layout, spacing, colour, type.
#[cfg(test)]
mod ownership_tests {
    use super::*;

    #[test]
    fn cdp_payload_keeps_its_string_allocation_when_unwrapped() {
        let mut reply = json!({ "result": { "data": "x".repeat(1024 * 1024) } });
        let original = reply["result"]["data"].as_str().unwrap().as_ptr();
        let mut result = take_field(&mut reply, "result");
        let Value::String(png) = take_field(&mut result, "data") else { panic!("PNG missing") };
        assert_eq!(png.as_ptr(), original);
        assert!(reply["result"].is_null());
    }

    #[test]
    fn missing_or_malformed_cdp_fields_still_return_null() {
        for mut value in [Value::Null, json!(false), json!(42), json!("bad"), json!([]), json!({})] {
            assert!(take_field(&mut value, "result").is_null());
        }
    }
}
