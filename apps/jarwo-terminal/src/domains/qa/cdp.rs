//! The VM's browser, read through its DevTools port (127.0.0.1:9222, inside
//! the VM only: never published): the element at a point of the screen, for
//! the owner's marks on the playground, and the owner's clicks and typing,
//! recorded as the steps of an example. A small Python script in the image
//! does the talking; it is run with `docker exec`, each argument its own word.

use serde_json::Value;

use super::docker::docker;
use super::vm::ours;

/// /usr/local/bin/qa-cdp.py in the image (image.rs).
///   pick X Y   the element at that point of the screen, as JSON (or null)
///   record     until stopped: the owner's steps as JSON lines in STEPS
pub const SCRIPT: &str = r#"#!/usr/bin/env python3
import json, sys, time, urllib.request
import websocket

PORT = 9222
STEPS = "/home/qa/rec/steps.jsonl"

# What an element is, in words a tester uses: its kind, its label, its value.
DESCRIBE = r'''
window.__jarwoDescribe = function (e) {
  var t = (e.tagName || '').toLowerCase();
  var type = (e.getAttribute && e.getAttribute('type')) || '';
  var role = (e.getAttribute && e.getAttribute('role')) || '';
  var label = (e.getAttribute && (e.getAttribute('aria-label') || '')) || '';
  if (!label && e.labels && e.labels.length) label = e.labels[0].innerText;
  if (!label && e.id) { var l = document.querySelector('label[for="' + e.id + '"]'); if (l) label = l.innerText; }
  if (!label && e.closest) { var w = e.closest('label'); if (w && w !== e) label = w.innerText.replace(e.value || '', ''); }
  if (!label) label = (e.getAttribute && (e.getAttribute('placeholder') || e.getAttribute('name') || e.getAttribute('title'))) || '';
  var text = (t === 'input' || t === 'textarea' || t === 'select') ? '' : (e.innerText || '').trim();
  var value = t === 'select' ? ((e.selectedOptions && e.selectedOptions[0] && e.selectedOptions[0].text) || '')
    : (t === 'input' || t === 'textarea') ? (type === 'password' ? '****' : (e.value || '')) : '';
  var clip = function (s) { s = String(s || '').replace(/\s+/g, ' ').trim(); return s.length > 80 ? s.slice(0, 79) + '…' : s; };
  return { tag: t, type: type, role: role, label: clip(label), text: clip(text), value: clip(value), id: e.id || '' };
};
'''

RECORDER = DESCRIBE + r'''
(function () {
  if (window.__jarwoRec) return;
  window.__jarwoRec = true;
  var send = function (o) { try { __jarwoStep(JSON.stringify(o)); } catch (x) {} };
  var field = 'input:not([type=checkbox]):not([type=radio]):not([type=submit]):not([type=button]):not([type=reset]),textarea,select';
  var typed = function (t) {
    if (t.tagName === 'SELECT') return { kind: 'pilih', value: (t.selectedOptions[0] || {}).text || '' };
    if (t.type === 'checkbox' || t.type === 'radio') return { kind: 'centang', value: t.checked ? 'ya' : 'tidak' };
    return { kind: 'ketik', value: t.type === 'password' ? '****' : String(t.value || '').slice(0, 200) };
  };
  document.addEventListener('click', function (e) {
    var t = (e.target.closest && e.target.closest('button,a,input,select,textarea,label,summary,[role]')) || e.target;
    if (t.matches && t.matches(field)) return;
    send({ kind: 'klik', el: __jarwoDescribe(t) });
  }, true);
  document.addEventListener('change', function (e) {
    var t = e.target;
    if (!t.matches || !t.matches('input,textarea,select')) return;
    var d = typed(t);
    if (t.__jarwoSent === d.value) return;
    t.__jarwoSent = d.value;
    send({ kind: d.kind, el: __jarwoDescribe(t), value: d.value });
  }, true);
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Enter' || !e.target.matches || !e.target.matches('input')) return;
    var t = e.target, d = typed(t);
    if (t.__jarwoSent !== d.value) { t.__jarwoSent = d.value; send({ kind: d.kind, el: __jarwoDescribe(t), value: d.value }); }
    send({ kind: 'tombol', el: __jarwoDescribe(t), value: 'Enter' });
  }, true);
})();
'''


def page():
    for _ in range(20):
        try:
            targets = json.load(urllib.request.urlopen("http://127.0.0.1:%d/json/list" % PORT, timeout=2))
            pages = [t for t in targets if t.get("type") == "page" and t.get("webSocketDebuggerUrl") and not t.get("url", "").startswith("devtools://")]
            if pages:
                return pages[0]
        except Exception:
            pass
        time.sleep(0.5)
    raise RuntimeError("the browser in the VM does not answer")


class Cdp:
    def __init__(self, url, events=None):
        self.ws = websocket.create_connection(url, timeout=10, suppress_origin=True)
        self.n = 0
        self.events = events or (lambda m: None)

    def call(self, method, params=None):
        self.n += 1
        i = self.n
        self.ws.send(json.dumps({"id": i, "method": method, "params": params or {}}))
        while True:
            m = json.loads(self.ws.recv())
            if m.get("id") == i:
                if "error" in m:
                    raise RuntimeError(m["error"].get("message", "cdp"))
                return m.get("result", {})
            self.events(m)


def pick(x, y):
    c = Cdp(page()["webSocketDebuggerUrl"])
    js = DESCRIBE + r'''
(function (sx, sy) {
  var top = window.outerHeight - window.innerHeight, left = (window.outerWidth - window.innerWidth) / 2;
  var ox = window.screenX + left, oy = window.screenY + top;
  var e = document.elementFromPoint(sx - ox, sy - oy);
  if (!e) return 'null';
  var d = __jarwoDescribe(e), r = e.getBoundingClientRect();
  d.box = [Math.round(r.left + ox), Math.round(r.top + oy), Math.round(r.width), Math.round(r.height)];
  d.url = location.href;
  return JSON.stringify(d);
})(%d, %d)''' % (x, y)
    r = c.call("Runtime.evaluate", {"expression": js, "returnByValue": True})
    print(r.get("result", {}).get("value") or "null")


def record():
    out = open(STEPS, "a", buffering=1)
    write = lambda o: out.write(json.dumps(dict(o, at=int(time.time() * 1000))) + "\n")
    first = True
    while True:
        try:
            p = page()

            def on(m):
                if m.get("method") == "Runtime.bindingCalled" and m["params"].get("name") == "__jarwoStep":
                    write(json.loads(m["params"]["payload"]))
                elif m.get("method") == "Page.frameNavigated" and not m["params"]["frame"].get("parentId"):
                    write({"kind": "halaman", "url": m["params"]["frame"].get("url", "")})

            c = Cdp(p["webSocketDebuggerUrl"], on)
            c.call("Page.enable")
            c.call("Runtime.enable")
            c.call("Runtime.addBinding", {"name": "__jarwoStep"})
            c.call("Page.addScriptToEvaluateOnNewDocument", {"source": RECORDER})
            c.call("Runtime.evaluate", {"expression": RECORDER})
            if first:
                write({"kind": "buka", "url": p.get("url", "")})
                first = False
            c.ws.settimeout(None)
            while True:
                on(json.loads(c.ws.recv()))
        except Exception:
            time.sleep(1)


if __name__ == "__main__":
    try:
        if sys.argv[1:2] == ["pick"]:
            pick(int(sys.argv[2]), int(sys.argv[3]))
        elif sys.argv[1:2] == ["record"]:
            record()
        else:
            raise RuntimeError("usage: qa-cdp.py pick X Y | record")
    except Exception as e:
        print(json.dumps({"error": str(e)}))
        sys.exit(1)
"#;

const PY: &str = "/usr/local/bin/qa-cdp.py";
const STEPS: &str = "/home/qa/rec/steps.jsonl";

fn check(vm: &str) -> Result<(), String> {
    if ours(vm) { Ok(()) } else { Err("nama VM tidak dikenal".into()) }
}

/// An image built before the DevTools port: it cannot answer.
fn old_image(e: &str) -> String {
    if e.contains("qa-cdp.py") && (e.contains("No such file") || e.contains("not found")) {
        "VM ini dari image QA lama. Reset VM agar memakai image baru.".into()
    } else {
        e.to_string()
    }
}

/// The element at screen pixel x, y of the VM's browser: kind, label, value, its box on the screen.
pub fn pick(vm: &str, x: u32, y: u32) -> Result<Value, String> {
    check(vm)?;
    let (x, y) = (x.min(10_000).to_string(), y.min(10_000).to_string());
    let out = docker(&["exec", vm, "python3", PY, "pick", &x, &y], 20).map_err(|e| old_image(&e))?;
    let v: Value = serde_json::from_slice(&out).map_err(|_| "Jawaban browser di VM tidak terbaca.".to_string())?;
    if let Some(e) = v["error"].as_str() {
        return Err(format!("Browser di VM: {e}"));
    }
    Ok(v)
}

/// Starts recording the owner's steps (the last recording is dropped).
pub fn record_start(vm: &str) -> Result<(), String> {
    check(vm)?;
    let _ = docker(&["exec", vm, "pkill", "-f", "qa-cdp.py record"], 10);
    docker(&["exec", vm, "rm", "-f", STEPS], 10)?;
    docker(&["exec", "-d", vm, "python3", PY, "record"], 15).map_err(|e| old_image(&e))?;
    Ok(())
}

/// The steps recorded so far, oldest first.
pub fn record_steps(vm: &str) -> Result<Vec<Value>, String> {
    check(vm)?;
    let out = docker(&["exec", vm, "sh", "-c", "cat /home/qa/rec/steps.jsonl 2>/dev/null || true"], 10)?;
    Ok(steps_of(&String::from_utf8_lossy(&out)))
}

/// Stops recording; the steps it took.
pub fn record_stop(vm: &str) -> Result<Vec<Value>, String> {
    let steps = record_steps(vm)?;
    let _ = docker(&["exec", vm, "pkill", "-f", "qa-cdp.py record"], 10);
    Ok(steps)
}

/// JSON lines → steps; a page shown right after it was opened is the same step.
pub(super) fn steps_of(text: &str) -> Vec<Value> {
    let mut out: Vec<Value> = Vec::new();
    for line in text.lines().filter(|l| !l.trim().is_empty()) {
        let Ok(v) = serde_json::from_str::<Value>(line) else { continue };
        let kind = v["kind"].as_str().unwrap_or_default();
        if kind == "halaman" {
            let same = out.last().is_some_and(|l| l["url"] == v["url"]);
            if same || v["url"].as_str().is_none_or(|u| u.is_empty() || u == "about:blank") {
                continue;
            }
        }
        out.push(v);
    }
    out.truncate(200);
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_script_listens_only_inside_and_never_runs_through_a_shell() {
        assert!(SCRIPT.contains("http://127.0.0.1:%d/json/list") && !SCRIPT.contains("0.0.0.0"));
        assert!(SCRIPT.contains("suppress_origin=True"));
        // A password is never written down.
        assert!(SCRIPT.contains("'****'"));
        assert!(!SCRIPT.contains("\"#"), "the raw string must not end early");
    }

    #[test]
    fn steps_are_read_back_without_repeats() {
        let raw = r#"{"kind":"buka","url":"http://host.docker.internal:3000/leave"}
{"kind":"halaman","url":"http://host.docker.internal:3000/leave"}
{"kind":"ketik","el":{"tag":"input","label":"End"},"value":"10 Dec 2026"}
not json
{"kind":"klik","el":{"tag":"button","text":"Send request"}}
{"kind":"halaman","url":"http://host.docker.internal:3000/leave/sent"}
"#;
        let s = steps_of(raw);
        assert_eq!(s.iter().map(|v| v["kind"].as_str().unwrap()).collect::<Vec<_>>(), ["buka", "ketik", "klik", "halaman"]);
        assert!(pick("not-ours", 1, 2).is_err());
    }
}
