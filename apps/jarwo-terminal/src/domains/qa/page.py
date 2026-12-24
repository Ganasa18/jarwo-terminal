#!/usr/bin/env python3
"""What the page in the QA VM shows, as data (page.rs reads it).

  state           what is on the page: elements with ids, messages, errors
  find DOC ID     scrolls that element into view; where it is on the screen
  set DOC ID V    picks an option or sets a date: what typing cannot do

DOC is the page load the ids belong to. An id of another load, or of an
element that is gone, is refused: it never lands on something else.
"""
import importlib.util
import json
import os
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location("qa_cdp", os.path.join(HERE, "qa-cdp.py"))
cdp = importlib.util.module_from_spec(spec)
spec.loader.exec_module(cdp)

with open(os.path.join(HERE, "qa-page.js"), encoding="utf8") as f:
    LIB = cdp.DESCRIBE + f.read()


def connect(events=None):
    return cdp.Cdp(cdp.page()["webSocketDebuggerUrl"], events)


def ask(c, expression):
    r = c.call("Runtime.evaluate", {"expression": LIB + expression, "returnByValue": True, "awaitPromise": True})
    if "exceptionDetails" in r:
        d = r["exceptionDetails"]
        raise RuntimeError((d.get("exception") or {}).get("description") or d.get("text") or "script")
    return r["result"].get("value")


def clip(s, n=200):
    s = " ".join(str(s or "").split())
    return s if len(s) <= n else s[: n - 1] + "…"


def state():
    problems = []

    # Chromium keeps this page's errors and hands them over when asked.
    def on(m):
        p, k = m.get("params", {}), m.get("method")
        if k == "Runtime.exceptionThrown":
            d = p["exceptionDetails"]
            problems.append("script: " + clip((d.get("exception") or {}).get("description") or d.get("text")))
        elif k == "Runtime.consoleAPICalled" and p.get("type") == "error":
            problems.append("console: " + clip(" ".join(str(a.get("value", a.get("description", ""))) for a in p.get("args", []))))
        elif k == "Log.entryAdded" and p["entry"].get("level") == "error" and p["entry"].get("source") != "javascript":
            e = p["entry"]
            problems.append(clip("%s: %s %s" % (e.get("source"), e.get("text"), e.get("url", "").split("?")[0])))

    c = connect(on)
    c.call("Log.enable")
    c.call("Runtime.enable")
    # A page still loading is given a moment; it says so when it takes longer.
    for _ in range(12):
        s = ask(c, "window.__jarwoQa.state(60)")
        if not s["loading"]:
            break
        time.sleep(0.25)
    s["errors"] = list(dict.fromkeys(problems))[-8:]
    return s


if __name__ == "__main__":
    try:
        a = sys.argv[1:]
        if a[:1] == ["state"]:
            out = state()
        elif a[:1] == ["find"] and len(a) == 3:
            out = ask(connect(), "window.__jarwoQa.find(%s,%s)" % (json.dumps(a[1]), json.dumps(a[2])))
        elif a[:1] == ["set"] and len(a) == 4:
            out = ask(connect(), "window.__jarwoQa.set(%s,%s,%s)" % (json.dumps(a[1]), json.dumps(a[2]), json.dumps(a[3])))
        else:
            raise RuntimeError("usage: qa-page.py state | find DOC ID | set DOC ID VALUE")
        print(json.dumps(out))
    except Exception as e:
        print(json.dumps({"error": clip(e, 300) or type(e).__name__}))
