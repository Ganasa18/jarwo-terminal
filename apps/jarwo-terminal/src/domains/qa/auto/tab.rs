//! One scenario's browser: a context of its own (cookies, storage) in the
//! run's headless browser, over DevTools. It answers what the page shows
//! (page.js, in a world the page cannot reach), clicks and types as a person's
//! input, keeps what the network and the console said, and lets nothing out
//! of the allowed origins, redirects included.

use std::collections::HashMap;
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use futures_util::{SinkExt, StreamExt};
use serde_json::{json, Value};
use tokio::sync::{mpsc, oneshot};
use tokio_tungstenite::tungstenite::Message;

use super::plan::{origin, Fault};
use crate::domains::qa::page::{route, DESCRIBE, LIB};

const CALL: Duration = Duration::from_secs(20);
const QUIET_MS: u64 = 120;

/// One request the page made, without its query.
#[derive(Clone, Debug, serde::Serialize)]
pub struct Request {
    pub metode: String,
    pub path: String,
    /// 0: no answer.
    pub status: u16,
    pub ms: u64,
    /// The step it followed.
    pub langkah: u32,
}

/// What happened around the page since it opened.
#[derive(Default)]
pub struct Net {
    /// By request: method, path, since when, and the document that asked.
    waiting: HashMap<String, (String, String, Instant, String)>,
    pub done: Vec<Request>,
    pub errors: Vec<String>,
    pub blocked: Vec<String>,
    pub dialogs: Vec<String>,
    pub crashed: bool,
    pub step: u32,
    /// The answer to the last address opened.
    pub opened: u16,
}

type Reply = oneshot::Sender<Result<Value, String>>;
struct Call(String, Value, Option<Reply>);

pub struct Tab {
    calls: mpsc::UnboundedSender<Call>,
    pub net: Arc<Mutex<Net>>,
    context: String,
    target: String,
    world: Mutex<Option<i64>>,
}

struct Guard {
    allowed: Vec<String>,
    faults: Vec<(Fault, AtomicU32)>,
}

enum Rule { Go, Block, Fail(u16), Cut, Late(u64) }

impl Guard {
    fn rule(&self, url: &str, method: &str) -> Rule {
        if url.starts_with("data:") || url.starts_with("blob:") || url.starts_with("about:") { return Rule::Go; }
        if !origin(url).is_some_and(|o| self.allowed.contains(&o)) { return Rule::Block; }
        for (f, used) in &self.faults {
            if !url.contains(&f.path) || !(f.metode.is_empty() || f.metode.eq_ignore_ascii_case(method)) { continue; }
            if f.kali > 0 && used.fetch_add(1, Ordering::Relaxed) >= f.kali { continue; }
            return match f.aksi.as_str() { "lambat" => Rule::Late(f.ms), "putus" => Rule::Cut, _ => Rule::Fail(if f.status == 0 { 500 } else { f.status }) };
        }
        Rule::Go
    }
}

impl Tab {
    /// `browser`: the browser's DevTools address.
    pub async fn open(browser: &str, size: [u32; 2], allowed: Vec<String>, faults: Vec<Fault>) -> Result<Tab, String> {
        let (ws, _) = tokio_tungstenite::connect_async(browser).await.map_err(|e| format!("DevTools: {e}"))?;
        let (calls, mut asked) = mpsc::unbounded_channel::<Call>();
        let net = Arc::new(Mutex::new(Net::default()));
        let guard = Guard { allowed, faults: faults.into_iter().map(|f| (f, AtomicU32::new(0))).collect() };
        let (seen, later) = (net.clone(), calls.downgrade());
        let session = Arc::new(Mutex::new(String::new()));
        let on = session.clone();
        // Owns the socket: replies go to who asked, events into Net. Ends when the Tab is dropped.
        tokio::spawn(async move {
            let (mut out, mut frames) = ws.split();
            let mut next = 0u64;
            let mut open: HashMap<u64, Reply> = HashMap::new();
            loop {
                tokio::select! {
                    call = asked.recv() => {
                        let Some(Call(method, params, reply)) = call else { break };
                        next += 1;
                        let mut m = json!({ "id": next, "method": method, "params": params });
                        let s = on.lock().unwrap().clone();
                        if !s.is_empty() && !method.starts_with("Target.") { m["sessionId"] = json!(s); }
                        if let Some(r) = reply { open.insert(next, r); }
                        if out.send(Message::Text(m.to_string())).await.is_err() { break; }
                    }
                    frame = frames.next() => {
                        let Some(Ok(frame)) = frame else { break };
                        let Message::Text(text) = frame else { continue };
                        let Ok(mut v) = serde_json::from_str::<Value>(&text) else { continue };
                        if let Some(id) = v["id"].as_u64() {
                            if let Some(r) = open.remove(&id) {
                                let _ = r.send(match v.get("error") { Some(e) => Err(e["message"].as_str().unwrap_or("DevTools").to_string()), None => Ok(v["result"].take()) });
                            }
                        } else if v["method"] == "Fetch.requestPaused" {
                            let Some(tx) = later.upgrade() else { break };
                            paused(&guard, &v["params"], &tx, &seen);
                        } else if v["method"] == "Page.javascriptDialogOpening" {
                            // Told, then closed: yes only to a page that merely says something.
                            let kind = v["params"]["type"].as_str().unwrap_or_default().to_string();
                            seen.lock().unwrap().dialogs.push(format!("{kind}: {}", clip(&v["params"]["message"], 160)));
                            if let Some(tx) = later.upgrade() { let _ = tx.send(Call("Page.handleJavaScriptDialog".into(), json!({ "accept": matches!(kind.as_str(), "alert" | "beforeunload") }), None)); }
                        } else {
                            event(&v, &mut seen.lock().unwrap());
                        }
                    }
                }
            }
            seen.lock().unwrap().crashed = true;
            for (_, r) in open { let _ = r.send(Err("browser tertutup".into())); }
        });
        let mut tab = Tab { calls, net, context: String::new(), target: String::new(), world: Mutex::new(None) };
        tab.context = tab.call("Target.createBrowserContext", json!({ "disposeOnDetach": true })).await?["browserContextId"].as_str().unwrap_or_default().into();
        tab.target = tab.call("Target.createTarget", json!({ "url": "about:blank", "browserContextId": tab.context })).await?["targetId"].as_str().unwrap_or_default().into();
        let s = tab.call("Target.attachToTarget", json!({ "targetId": tab.target, "flatten": true })).await?["sessionId"].as_str().unwrap_or_default().to_string();
        *session.lock().unwrap() = s;
        for (method, params) in [
            ("Fetch.enable", json!({ "patterns": [{ "urlPattern": "*" }] })), ("Network.enable", json!({})), ("Page.enable", json!({})), ("Runtime.enable", json!({})), ("Log.enable", json!({})),
            ("Inspector.enable", json!({})),
            ("Emulation.setDeviceMetricsOverride", json!({ "width": size[0], "height": size[1], "deviceScaleFactor": 1, "mobile": size[0] < 600 })),
            ("Emulation.setFocusEmulationEnabled", json!({ "enabled": true })),
        ] { tab.call(method, params).await?; }
        Ok(tab)
    }

    pub async fn call(&self, method: &str, params: Value) -> Result<Value, String> {
        let (tx, rx) = oneshot::channel();
        self.calls.send(Call(method.into(), params, Some(tx))).map_err(|_| "browser tertutup")?;
        tokio::time::timeout(CALL, rx).await.map_err(|_| format!("{method}: tidak dijawab"))?.map_err(|_| "browser tertutup".to_string())?
    }

    /// Runs page.js's `expression` in the tests' own world of the page.
    async fn ask(&self, expression: &str) -> Result<Value, String> {
        for again in [false, true] {
            let known = *self.world.lock().unwrap();
            let id = match known {
                Some(id) => id,
                None => {
                    let frame = self.call("Page.getFrameTree", json!({})).await?["frameTree"]["frame"]["id"].clone();
                    let id = self.call("Page.createIsolatedWorld", json!({ "frameId": frame, "worldName": "jarwo" })).await?["executionContextId"].as_i64().ok_or("halaman belum siap")?;
                    self.call("Runtime.evaluate", json!({ "expression": format!("{DESCRIBE}{LIB};0"), "contextId": id })).await?;
                    *self.world.lock().unwrap() = Some(id);
                    id
                }
            };
            match self.call("Runtime.evaluate", json!({ "expression": expression, "contextId": id, "returnByValue": true, "awaitPromise": true })).await {
                Ok(v) if v.get("exceptionDetails").is_none() => return Ok(v["result"]["value"].clone()),
                Ok(v) => return Err(clip(&v["exceptionDetails"]["exception"]["description"], 300)),
                // The page went on to another document: its world went with it.
                Err(e) if !again && (e.contains("context") || e.contains("navigated") || e.contains("Execution")) => *self.world.lock().unwrap() = None,
                Err(e) => return Err(e),
            }
        }
        Err("halaman terus berganti".into())
    }

    pub async fn go(&self, url: &str) -> Result<(), String> {
        self.net.lock().unwrap().opened = 0;
        let r = self.call("Page.navigate", json!({ "url": url })).await?;
        if let Some(e) = r["errorText"].as_str() { return Err(format!("{} tidak terbuka: {e}", route(url))); }
        self.settle(8000).await;
        Ok(())
    }

    pub async fn reload(&self) -> Result<(), String> {
        self.call("Page.reload", json!({})).await?;
        // Its world stays valid for a moment: the old page must not be read as the new one.
        *self.world.lock().unwrap() = None;
        tokio::time::sleep(Duration::from_millis(30)).await;
        self.settle(8000).await;
        Ok(())
    }

    pub async fn back(&self) -> Result<bool, String> {
        let h = self.call("Page.getNavigationHistory", json!({})).await?;
        let at = h["currentIndex"].as_u64().unwrap_or(0) as usize;
        // Entry 0 is the blank page it opened with.
        if at < 2 { return Ok(false); }
        self.call("Page.navigateToHistoryEntry", json!({ "entryId": h["entries"][at - 1]["id"] })).await?;
        self.settle(8000).await;
        Ok(true)
    }

    /// Until the page is loaded, its requests answered and its DOM still, or `max` ms.
    pub async fn settle(&self, max: u64) -> bool {
        let end = Instant::now() + Duration::from_millis(max);
        while Instant::now() < end {
            let left = end.saturating_duration_since(Instant::now()).as_millis() as u64;
            let ready = self.ask(&format!("window.__jarwoQa.settle({QUIET_MS},{left}).then(()=>document.readyState==='complete'&&!document.querySelector('[aria-busy=true]'))")).await;
            if ready == Ok(json!(true)) && self.pending() == 0 { return true; }
            tokio::time::sleep(Duration::from_millis(25)).await;
        }
        false
    }

    /// Requests without an answer; a stream that never ends is not waited for.
    pub fn pending(&self) -> usize {
        self.net.lock().unwrap().waiting.values().filter(|(_, _, at, _)| at.elapsed() < Duration::from_secs(20)).count()
    }

    /// The page as page.js tells it, with what the browser saw besides.
    pub async fn state(&self, max: usize) -> Result<Value, String> {
        let mut s = self.ask(&format!("window.__jarwoQa.state({max})")).await?;
        let n = self.net.lock().unwrap();
        s["errors"] = json!(n.errors);
        s["pending"] = json!(n.waiting.len());
        Ok(s)
    }

    pub async fn find(&self, doc: &str, id: &str) -> Result<Value, String> { self.ask(&format!("window.__jarwoQa.find({},{})", json!(doc), json!(id))).await }
    pub async fn set(&self, doc: &str, id: &str, v: &str) -> Result<Value, String> { self.ask(&format!("window.__jarwoQa.set({},{},{})", json!(doc), json!(id), json!(v))).await }
    pub async fn hide(&self, doc: &str, id: &str) -> Result<Value, String> { self.ask(&format!("window.__jarwoQa.hide({},{})", json!(doc), json!(id))).await }

    /// GET an address of the app as the page would, with its session. Read only.
    pub async fn get(&self, url: &str) -> Result<(u16, Value), String> {
        let v = self.ask(&format!("fetch({},{{method:'GET',credentials:'include',cache:'no-store'}}).then(async r=>({{s:r.status,t:(await r.text()).slice(0,2000000)}}))", json!(url))).await?;
        let body = v["t"].as_str().unwrap_or_default();
        Ok((v["s"].as_u64().unwrap_or(0) as u16, serde_json::from_str(body).unwrap_or(Value::Null)))
    }

    /// At a point `find` gave: headless, the screen's pixels are the page's plus its frame.
    pub async fn click(&self, at: &Value, times: u32) -> Result<(), String> {
        let o = self.ask("[screenX+(outerWidth-innerWidth)/2,screenY+outerHeight-innerHeight]").await?;
        let (x, y) = (at["x"].as_f64().unwrap_or(0.0) - o[0].as_f64().unwrap_or(0.0), at["y"].as_f64().unwrap_or(0.0) - o[1].as_f64().unwrap_or(0.0));
        self.call("Input.dispatchMouseEvent", json!({ "type": "mouseMoved", "x": x, "y": y })).await?;
        for n in 1..=times {
            for t in ["mousePressed", "mouseReleased"] { self.call("Input.dispatchMouseEvent", json!({ "type": t, "x": x, "y": y, "button": "left", "clickCount": n })).await?; }
        }
        Ok(())
    }

    pub async fn wheel(&self, down: bool) -> Result<(), String> {
        self.call("Input.dispatchMouseEvent", json!({ "type": "mouseWheel", "x": 200, "y": 200, "deltaX": 0, "deltaY": if down { 500 } else { -500 } })).await.map(|_| ())
    }

    pub async fn key(&self, key: &str, ctrl: bool) -> Result<(), String> {
        let (code, vk, text) = match key { "Enter" => ("Enter", 13, "\r"), "Escape" => ("Escape", 27, ""), "Tab" => ("Tab", 9, ""), "Backspace" => ("Backspace", 8, ""), "a" => ("KeyA", 65, ""), _ => return Err(format!("tombol {key} tidak dipakai")) };
        let command = if ctrl && key == "a" { json!(["selectAll"]) } else { json!([]) };
        self.call("Input.dispatchKeyEvent", json!({ "type": if text.is_empty() { "rawKeyDown" } else { "keyDown" }, "key": key, "code": code, "windowsVirtualKeyCode": vk, "text": text, "modifiers": if ctrl { 2 } else { 0 }, "commands": command })).await?;
        self.call("Input.dispatchKeyEvent", json!({ "type": "keyUp", "key": key, "code": code, "windowsVirtualKeyCode": vk, "modifiers": if ctrl { 2 } else { 0 } })).await.map(|_| ())
    }

    pub async fn type_text(&self, text: &str) -> Result<(), String> { self.call("Input.insertText", json!({ "text": text })).await.map(|_| ()) }

    /// JPEG, base64.
    pub async fn shot(&self) -> Result<String, String> {
        Ok(self.call("Page.captureScreenshot", json!({ "format": "jpeg", "quality": 70 })).await?["data"].as_str().unwrap_or_default().to_string())
    }

    /// Closes it with its cookies and storage.
    pub async fn close(self) {
        let _ = self.call("Target.closeTarget", json!({ "targetId": self.target })).await;
        let _ = self.call("Target.disposeBrowserContext", json!({ "browserContextId": self.context })).await;
    }
}

fn clip(v: &Value, max: usize) -> String {
    let t = v.as_str().map(String::from).unwrap_or_else(|| if v.is_null() { String::new() } else { v.to_string() });
    t.split_whitespace().collect::<Vec<_>>().join(" ").chars().take(max).collect()
}

fn paused(guard: &Guard, p: &Value, tx: &mpsc::UnboundedSender<Call>, net: &Arc<Mutex<Net>>) {
    let id = p["requestId"].clone();
    let (url, method) = (p["request"]["url"].as_str().unwrap_or_default(), p["request"]["method"].as_str().unwrap_or_default());
    let go = |method: &str, params: Value| { let _ = tx.send(Call(method.into(), params, None)); };
    match guard.rule(url, method) {
        Rule::Go => go("Fetch.continueRequest", json!({ "requestId": id })),
        Rule::Block => {
            let line = format!("{method} {}", origin(url).unwrap_or_else(|| "alamat tidak dikenal".into()));
            let mut n = net.lock().unwrap();
            if !n.blocked.contains(&line) && n.blocked.len() < 50 { n.blocked.push(line); }
            go("Fetch.failRequest", json!({ "requestId": id, "errorReason": "BlockedByClient" }));
        }
        Rule::Cut => go("Fetch.failRequest", json!({ "requestId": id, "errorReason": "InternetDisconnected" })),
        Rule::Fail(status) => go("Fetch.fulfillRequest", json!({ "requestId": id, "responseCode": status, "responseHeaders": [{ "name": "content-type", "value": "application/json" }], "body": "eyJlcnJvciI6InRlc3QgZmF1bHQifQ==" })),
        Rule::Late(ms) => {
            let tx = tx.downgrade();
            tokio::spawn(async move {
                tokio::time::sleep(Duration::from_millis(ms)).await;
                if let Some(tx) = tx.upgrade() { let _ = tx.send(Call("Fetch.continueRequest".into(), json!({ "requestId": id }), None)); }
            });
        }
    }
}

fn event(v: &Value, n: &mut Net) {
    let p = &v["params"];
    let id = || p["requestId"].as_str().unwrap_or_default().to_string();
    let mut fault = |t: String| if !t.contains("favicon.ico") && !n.errors.contains(&t) && n.errors.len() < 40 { n.errors.push(t) };
    match v["method"].as_str().unwrap_or_default() {
        "Network.requestWillBeSent" => {
            let url = p["request"]["url"].as_str().unwrap_or_default();
            if url.starts_with("http") && !matches!(p["type"].as_str(), Some("EventSource" | "WebSocket" | "Ping")) {
                // A redirect ends the request it answers.
                if let Some((m, path, at, _)) = n.waiting.remove(&id()) { finish(n, m, path, at, p["redirectResponse"]["status"].as_u64().unwrap_or(0) as u16); }
                n.waiting.insert(id(), (p["request"]["method"].as_str().unwrap_or_default().into(), route(url).into(), Instant::now(), p["loaderId"].as_str().unwrap_or_default().into()));
            }
        }
        "Network.responseReceived" => {
            let status = p["response"]["status"].as_u64().unwrap_or(0) as u16;
            if p["type"] == "Document" && n.opened == 0 { n.opened = status; }
            if let Some((m, path, at, _)) = n.waiting.remove(&id()) { finish(n, m, path, at, status); }
        }
        // Called off by the page itself is no fault of the app.
        "Network.loadingFailed" => if let Some((m, path, at, _)) = n.waiting.remove(&id()) { if p["canceled"] != true { finish(n, m, path, at, 0); } },
        // What the document before had asked is no longer waited for.
        "Page.frameNavigated" if p["frame"]["parentId"].is_null() => { let now = p["frame"]["loaderId"].as_str().unwrap_or_default().to_string(); n.waiting.retain(|_, w| w.3 == now); }
        "Runtime.exceptionThrown" => { let d = &p["exceptionDetails"]; fault(format!("script: {}", clip(if d["exception"]["description"].is_string() { &d["exception"]["description"] } else { &d["text"] }, 200))) }
        "Runtime.consoleAPICalled" if p["type"] == "error" => {
            let said: Vec<String> = p["args"].as_array().into_iter().flatten().map(|a| clip(if a["value"].is_null() { &a["description"] } else { &a["value"] }, 120)).collect();
            fault(format!("console: {}", said.join(" ")))
        }
        "Log.entryAdded" if p["entry"]["level"] == "error" && p["entry"]["source"] != "javascript" => {
            let e = &p["entry"];
            fault(format!("{}: {} {}", clip(&e["source"], 20), clip(&e["text"], 160), route(e["url"].as_str().unwrap_or_default())).trim().to_string())
        }
        "Inspector.targetCrashed" => n.crashed = true,
        _ => {}
    }
}

fn finish(n: &mut Net, metode: String, path: String, at: Instant, status: u16) {
    if n.done.len() < 2000 { n.done.push(Request { metode, path, status, ms: at.elapsed().as_millis() as u64, langkah: n.step }); }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn guard(faults: Vec<Value>) -> Guard {
        Guard { allowed: vec!["http://127.0.0.1:5000".into()], faults: faults.into_iter().map(|f| (serde_json::from_value(f).unwrap(), AtomicU32::new(0))).collect() }
    }

    #[test]
    fn nothing_leaves_the_allowed_origins() {
        let g = guard(vec![]);
        assert!(matches!(g.rule("http://127.0.0.1:5000/a?b", "GET"), Rule::Go) && matches!(g.rule("data:image/png,x", "GET"), Rule::Go));
        for url in ["http://127.0.0.1:5001/", "https://127.0.0.1:5000/", "http://127.0.0.1:5000@evil.example/", "http://evil.example/?u=http://127.0.0.1:5000", "file:///c:/x", "ftp://a/b"] {
            assert!(matches!(g.rule(url, "GET"), Rule::Block), "{url}");
        }
    }

    #[test]
    fn a_fault_hits_only_what_it_names_and_as_often_as_said() {
        let g = guard(vec![json!({ "path": "/api/m", "metode": "post", "aksi": "gagal", "status": 503, "kali": 1 }), json!({ "path": "/slow", "aksi": "lambat", "ms": 900 })]);
        assert!(matches!(g.rule("http://127.0.0.1:5000/api/m", "GET"), Rule::Go));
        assert!(matches!(g.rule("http://127.0.0.1:5000/api/m", "POST"), Rule::Fail(503)));
        assert!(matches!(g.rule("http://127.0.0.1:5000/api/m", "POST"), Rule::Go), "once only");
        assert!(matches!(g.rule("http://127.0.0.1:5000/slow", "GET"), Rule::Late(900)));
    }

    #[test]
    fn requests_and_errors_are_kept_without_queries() {
        let mut n = Net { step: 3, ..Net::default() };
        event(&json!({ "method": "Network.requestWillBeSent", "params": { "requestId": "1", "type": "XHR", "request": { "url": "http://x/api/m?token=abc", "method": "POST" } } }), &mut n);
        assert_eq!(n.waiting.len(), 1);
        event(&json!({ "method": "Network.responseReceived", "params": { "requestId": "1", "type": "XHR", "response": { "status": 201 } } }), &mut n);
        assert_eq!((n.done[0].path.as_str(), n.done[0].status, n.done[0].langkah, n.waiting.len()), ("/api/m", 201, 3, 0));
        for (id, doc) in [("2", "old"), ("3", "new")] { event(&json!({ "method": "Network.requestWillBeSent", "params": { "requestId": id, "loaderId": doc, "type": "XHR", "request": { "url": "http://x/a", "method": "GET" } } }), &mut n); }
        event(&json!({ "method": "Page.frameNavigated", "params": { "frame": { "loaderId": "new" } } }), &mut n);
        assert_eq!(n.waiting.keys().collect::<Vec<_>>(), ["3"], "the page that was left is not waited for");
        event(&json!({ "method": "Log.entryAdded", "params": { "entry": { "level": "error", "source": "network", "text": "404", "url": "http://x/a.js?key=1" } } }), &mut n);
        event(&json!({ "method": "Log.entryAdded", "params": { "entry": { "level": "error", "source": "network", "text": "404", "url": "http://x/favicon.ico" } } }), &mut n);
        assert_eq!(n.errors, ["network: 404 /a.js"]);
    }
}
