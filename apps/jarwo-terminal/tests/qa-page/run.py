"""page.py against a real browser and fixture.html, without Docker.

  python run.py <chrome.exe>     needs `pip install websocket-client`, port 9222 free

Clicks and keys go through the browser's own input, as xdotool's do in the VM.
Prints `PASS | name | detail`; with JARWO_UJI_DIR set, saves pictures there.
"""
import base64
import functools
import http.server
import importlib.util
import os
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import time

here = os.path.dirname(os.path.abspath(__file__))
src = os.path.join(here, "..", "..", "src", "domains", "qa")
tmp = tempfile.mkdtemp(prefix="jarwo-qa-page-")
# The two scripts as the image holds them.
rust = open(os.path.join(src, "cdp.rs"), encoding="utf8").read()
with open(os.path.join(tmp, "qa-cdp.py"), "w", encoding="utf8") as f:
    f.write(re.search(r'SCRIPT: &str = r#"(.*?)"#;', rust, re.S).group(1))
for name in ("page.py", "page.js", "describe.js"):
    shutil.copy(os.path.join(src, name), os.path.join(tmp, "qa-" + name))
spec = importlib.util.spec_from_file_location("qa_page", os.path.join(tmp, "qa-page.py"))
page = importlib.util.module_from_spec(spec)
spec.loader.exec_module(page)


class Server(http.server.ThreadingHTTPServer):
    def handle_error(self, *a):  # the browser is ended under its connections
        pass


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


web = Server(("127.0.0.1", 0), functools.partial(Quiet, directory=here))
threading.Thread(target=web.serve_forever, daemon=True).start()
url = "http://127.0.0.1:%d/fixture.html" % web.server_port
chrome = subprocess.Popen(
    [sys.argv[1], "--headless=new", "--remote-debugging-port=9222", "--user-data-dir=" + os.path.join(tmp, "p"), "--no-first-run", "--window-size=1100,800", url],
    stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)

bad = shots = 0


def check(ok, name, detail=""):
    global bad
    bad += not ok
    print("PASS" if ok else "FAIL", "|", name, "|", str(detail)[:180], flush=True)


def raw(method, **p):
    return page.connect().call(method, p)


def shot(name):
    global shots
    out = os.environ.get("JARWO_UJI_DIR")
    if out:
        shots += 1
        with open(os.path.join(out, "%02d-%s.png" % (shots, name)), "wb") as f:
            f.write(base64.b64decode(raw("Page.captureScreenshot")["data"]))


def state():
    return page.state()


def el(s, name):
    return next((e for e in s["elements"] if name in e["name"]), None)


def find(s, name, by=None):
    return page.ask(page.connect(), "window.__jarwoQa.find(%r,%r)" % (s["doc"], (by or el(s, name))["id"]))


def put(s, name, v):
    return page.ask(page.connect(), "window.__jarwoQa.set(%r,%r,%r)" % (s["doc"], el(s, name)["id"], v))


def click(s, name):
    p = find(s, name)
    # find answers in screen pixels; the browser's own input wants the page's.
    ox, oy = page.ask(page.connect(), "[screenX+(outerWidth-innerWidth)/2, screenY+outerHeight-innerHeight]")
    for t in ("mousePressed", "mouseReleased"):
        raw("Input.dispatchMouseEvent", type=t, x=p["x"] - ox, y=p["y"] - oy, button="left", clickCount=1)
    time.sleep(0.25)


def fill(s, name, text):
    click(s, name)
    raw("Input.insertText", text=text)


WANT = ["Merchant name", "Phone", "PIN", "Type", "Opens", "I agree", "Save", "Covered", "Open menu", "Pay in shadow", "In the frame", "Delete", "Next page", "At the bottom"]


def run():
    for _ in range(40):
        s = state()
        if s["title"] == "Merchants" and not s["loading"]:
            break
        time.sleep(0.25)
    shot("start")
    found = [w for w in WANT if el(s, w)]
    check(found == WANT, "every control is listed", "%d of %d" % (len(found), len(WANT)))
    check(el(s, "PIN")["value"] == "****", "a password is never read")
    check(el(s, "Save").get("disabled") and el(s, "Phone").get("required"), "disabled and required are told")
    check("covered" in el(s, "Covered"), "a covered button is told", el(s, "Covered"))
    check(el(s, "Open menu").get("bare"), "a clickable without a role is told")
    check(el(s, "At the bottom").get("off") == "bawah", "what is below the screen is told")
    check(any("terpotong" in x for x in s["layout"]), "cut text is told", s["layout"])
    check(not s["dialogs"], "a closed dialog is not told as open")

    fill(s, "Phone", "0812345678")
    s = state()
    check(el(s, "Phone")["value"] == "08123456", "the value the page kept is read back", el(s, "Phone")["value"])
    check(put(s, "Type", "Nothing").get("missing") and put(s, "Type", "Retail")["value"] == "Retail", "an option is picked, an unknown one refused")
    check(put(s, "Opens", "2026-12-24")["value"] == "2026-12-24", "a date is set")
    click(s, "I agree")
    s = state()
    check(el(s, "I agree")["checked"] and not el(s, "Save").get("disabled"), "the form opens its button")
    click(s, "Save")
    s = state()
    shot("refused")
    check(el(s, "Merchant name").get("invalid") == "Name is required", "the field's own message is read", el(s, "Merchant name"))
    fill(s, "Merchant name", "Toko Uji")
    click(state(), "Save")
    time.sleep(0.9)
    s = state()
    shot("created")
    check("Merchant Toko Uji created" in s["messages"] and "merchant=7" in s["url"], "the message and the new address are read", s["messages"])

    click(s, "Pay in shadow")
    a = state()["messages"]
    click(s, "In the frame")
    b = state()["messages"]
    check(a == ["from the shadow"] and b == ["from the frame"], "shadow DOM and frames are clicked in the right place", (a, b))
    click(state(), "At the bottom")
    s = state()
    check(s["messages"] == ["bottom reached"], "an element is scrolled to first", s["messages"])

    click(s, "Delete")
    s = state()
    shot("dialog")
    check(s["dialogs"] == ["Delete merchant?"] and el(s, "Yes, delete"), "an open dialog is told", s["dialogs"])
    check("covered" in el(s, "Count") or el(s, "Count").get("off"), "what the dialog blocks is told", el(s, "Count"))
    click(s, "Yes, delete")
    s = state()
    old = el(s, "Redraw")
    click(s, "Redraw")
    gone = find(s, "", old)
    check(gone.get("stale"), "a redrawn element is refused, not guessed", gone)

    click(state(), "Break")
    time.sleep(0.5)
    s = state()
    shot("errors")
    e = " ".join(s["errors"])
    check("bad thing 42" in e and "404" in e and "TypeError" in e, "errors and failed requests are told", s["errors"])
    check("secret" not in e, "an address is told without its query")
    check(any("melebar" in x for x in s["layout"]), "a page wider than the screen is told", s["layout"])

    was = s
    click(s, "Next page")
    time.sleep(0.6)
    s = state()
    gone = find(was, "", el(was, "Phone"))
    check(gone.get("stale") and s["doc"] != was["doc"], "ids of the page before are refused", gone)
    t = time.time()
    for _ in range(10):
        state()
    ms = (time.time() - t) * 100
    check(ms < 500, "reading the page is quick", "%d ms" % ms)


try:
    run()
finally:
    if os.name == "nt":
        subprocess.run(["taskkill", "/F", "/T", "/PID", str(chrome.pid)], capture_output=True)
    else:
        chrome.kill()
    time.sleep(0.5)
    shutil.rmtree(tmp, ignore_errors=True)
sys.exit(bool(bad))
