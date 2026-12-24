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

LIB = cdp.DESCRIBE + r'''
if (!window.__jarwoQa) {
  var Q = window.__jarwoQa = { doc: Math.random().toString(36).slice(2, 10), next: 1, ids: new WeakMap(), els: new Map() };
  var KNOWN = 'a[href],button,input:not([type=hidden]),select,textarea,summary,[contenteditable=""],[contenteditable=true],' +
    ['button', 'link', 'checkbox', 'radio', 'switch', 'tab', 'menuitem', 'option', 'combobox', 'textbox', 'slider', 'spinbutton'].map(function (r) { return '[role=' + r + ']'; }).join(',');
  var clip = function (s, n) { s = String(s || '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
  Q.clip = clip;
  // Every root to look in: the page, open shadow roots and frames of the same origin, with their place.
  Q.roots = function () {
    var out = [], walk = function (root, x, y, depth) {
      out.push({ root: root, x: x, y: y });
      if (depth > 4) return;
      root.querySelectorAll('*').forEach(function (e) {
        if (e.shadowRoot) walk(e.shadowRoot, x, y, depth + 1);
        if (e.tagName === 'IFRAME' || e.tagName === 'FRAME') {
          var d = null; try { d = e.contentDocument; } catch (x) {}
          if (d && d.documentElement) { var r = e.getBoundingClientRect(); walk(d, x + r.left + e.clientLeft, y + r.top + e.clientTop, depth + 1); }
        }
      });
    };
    walk(document, 0, 0, 0);
    return out;
  };
  Q.shown = function (e) {
    var r = e.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return false;
    return e.checkVisibility ? e.checkVisibility({ opacityProperty: true, visibilityProperty: true }) : getComputedStyle(e).visibility !== 'hidden';
  };
  // The top element at a point, through shadow roots and frames.
  Q.at = function (x, y) {
    var e = document.elementFromPoint(x, y), i = 0;
    while (e && i++ < 8) {
      var deeper = null;
      if (e.shadowRoot) deeper = e.shadowRoot.elementFromPoint(x, y);
      else if (e.tagName === 'IFRAME') { try { var r = e.getBoundingClientRect(); x -= r.left + e.clientLeft; y -= r.top + e.clientTop; deeper = e.contentDocument.elementFromPoint(x, y); } catch (_) {} }
      if (!deeper || deeper === e) break;
      e = deeper;
    }
    return e;
  };
  var within = function (a, b) { for (var n = b, i = 0; n && i < 200; n = n.parentNode || n.host, i++) if (n === a) return true; return false; };
  Q.place = function (e, x, y) {
    var r = e.getBoundingClientRect(), cx = r.left + r.width / 2 + x, cy = r.top + r.height / 2 + y;
    var seen = cx >= 0 && cy >= 0 && cx <= innerWidth && cy <= innerHeight, over = seen ? Q.at(cx, cy) : null;
    var free = !over || within(e, over) || within(over, e) || (e.labels && [].some.call(e.labels, function (l) { return within(l, over); }));
    return { x: cx, y: cy, seen: seen, over: free ? '' : clip(over.getAttribute('aria-label') || over.innerText || over.id || over.tagName.toLowerCase(), 40) };
  };
  Q.role = function (e) {
    var t = e.tagName.toLowerCase(), k = (e.getAttribute('type') || 'text').toLowerCase(), r = e.getAttribute('role');
    if (r) return r;
    if (t === 'a') return 'link';
    if (t === 'summary') return 'button';
    if (t === 'input') return /^(submit|button|reset|image)$/.test(k) ? 'button' : /^(checkbox|radio)$/.test(k) ? k : k === 'text' ? 'input' : 'input ' + k;
    return t;
  };
  Q.enabled = function (e) { return !(e.matches(':disabled') || e.getAttribute('aria-disabled') === 'true' || (e.closest && e.closest('[inert]'))); };
  Q.text = function (e) {
    var by = (e.getAttribute('aria-describedby') || '') + ' ' + (e.getAttribute('aria-errormessage') || ''), root = e.getRootNode();
    return clip(by.split(/\s+/).filter(Boolean).map(function (i) { var n = root.getElementById && root.getElementById(i); return n && Q.shown(n) ? n.innerText : ''; }).join(' '), 160);
  };
  Q.about = function (e, x, y, bare) {
    var id = Q.ids.get(e);
    if (!id) { id = 'e' + Q.next++; Q.ids.set(e, id); }
    Q.els.set(id, { e: e, x: x, y: y });
    var d = __jarwoDescribe(e), p = Q.place(e, x, y), o = { id: id, role: Q.role(e), name: d.label || d.text || (e.querySelector && ((e.querySelector('img[alt]') || {}).alt)) || (/button/.test(Q.role(e)) ? e.value : '') || '' };
    if (/^(input|textarea|select)$/.test(d.tag) && !/^(checkbox|radio|button)$/.test(o.role)) o.value = d.value;
    if (d.tag === 'select') o.options = [].slice.call(e.options, 0, 25).map(function (x) { return clip(x.text, 40); });
    if (/^(checkbox|radio|switch)$/.test(o.role)) o.checked = 'checked' in e ? e.checked : e.getAttribute('aria-checked') === 'true';
    if (e.required || e.getAttribute('aria-required') === 'true') o.required = true;
    if (!Q.enabled(e)) o.disabled = true;
    if (e.readOnly) o.readonly = true;
    if (e.getAttribute('aria-expanded')) o.expanded = e.getAttribute('aria-expanded') === 'true';
    if (e.getAttribute('aria-selected') === 'true' || (e.getAttribute('aria-current') || 'false') !== 'false') o.current = true;
    if (e.getAttribute('aria-invalid') === 'true' || (o.value && e.matches(':invalid'))) o.invalid = Q.text(e) || clip(e.validationMessage, 160) || true;
    if (!p.seen) o.off = p.y < 0 ? 'atas' : p.y > innerHeight ? 'bawah' : 'samping';
    if (p.over) o.covered = p.over;
    if (bare) o.bare = true;
    return o;
  };
  Q.state = function (max) {
    var list = [], messages = [], heads = [], dialogs = [], layout = [], left = 6000;
    Q.els.clear();
    Q.roots().forEach(function (r) {
      var top = null;
      r.root.querySelectorAll('dialog[open],[role=dialog],[role=alertdialog]').forEach(function (d) { if (Q.shown(d)) { top = d; dialogs.push(clip(d.getAttribute('aria-label') || (d.querySelector('h1,h2,h3') || d).innerText, 80)); } });
      r.root.querySelectorAll(KNOWN).forEach(function (e) { if (Q.shown(e)) list.push({ e: e, r: r, top: top && top.contains(e) }); });
      // Clickable only by its cursor: a div with a click handler and no role.
      r.root.querySelectorAll('div,span,li,td,tr,img,svg,p').forEach(function (e) {
        if (left-- < 0 || !e.parentElement || (e.closest && e.closest(KNOWN)) || e.closest('label')) return;
        if (getComputedStyle(e).cursor === 'pointer' && getComputedStyle(e.parentElement).cursor !== 'pointer' && Q.shown(e)) list.push({ e: e, r: r, bare: true, top: top && top.contains(e) });
      });
      r.root.querySelectorAll('[role=alert],[role=status],[aria-live=polite],[aria-live=assertive],output').forEach(function (e) { var t = clip(e.innerText, 200); if (t && Q.shown(e) && messages.indexOf(t) < 0) messages.push(t); });
      r.root.querySelectorAll('h1,h2,h3').forEach(function (e) { if (heads.length < 8 && Q.shown(e)) heads.push(clip(e.innerText, 80)); });
    });
    var de = document.documentElement;
    if (de.scrollWidth > de.clientWidth + 1) layout.push('halaman melebar ' + (de.scrollWidth - de.clientWidth) + ' px keluar layar');
    list.forEach(function (i) {
      var e = i.e, c = getComputedStyle(e);
      if (layout.length < 6 && /^(BUTTON|A)$/.test(e.tagName) && e.scrollWidth > e.clientWidth + 2 && e.clientWidth > 0 && /hidden|clip/.test(c.overflowX) && c.textOverflow !== 'ellipsis') layout.push('tulisan terpotong: ' + clip(e.innerText, 40));
    });
    var all = list.map(function (i) { var o = Q.about(i.e, i.r.x, i.r.y, i.bare); o.rank = (i.top ? 0 : dialogs.length ? 4 : 0) + (o.off ? 2 : 0) + (i.bare ? 1 : 0); return o; });
    var kept = all.map(function (o, n) { return [o.rank, n, o]; }).sort(function (a, b) { return a[0] - b[0] || a[1] - b[1]; }).slice(0, max).sort(function (a, b) { return a[1] - b[1]; }).map(function (x) { delete x[2].rank; return x[2]; });
    return { doc: Q.doc, url: location.href, title: clip(document.title, 100), loading: document.readyState !== 'complete' || !!document.querySelector('[aria-busy=true]'),
      headings: heads, dialogs: dialogs, messages: messages.slice(0, 8), elements: kept, more: all.length - kept.length, layout: layout,
      text: Q.roots().map(function (r) { return (r.root.body || r.root.host || document.body || {}).innerText || (r.root.textContent || ''); }).join('\n').replace(/[ \t]+/g, ' ').slice(0, 20000) };
  };
  Q.get = function (doc, id) {
    var h = Q.els.get(id);
    if (doc !== Q.doc || !h || !h.e.isConnected) return { stale: true };
    return h;
  };
  Q.find = async function (doc, id) {
    var h = Q.get(doc, id);
    if (h.stale) return h;
    if (!Q.shown(h.e)) return { hidden: true };
    h.e.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
    // A moving element (an opening menu) is waited for, a second at most.
    for (var i = 0, last = ''; i < 20; i++) {
      await new Promise(function (ok) { setTimeout(ok, 50); });
      var b = h.e.getBoundingClientRect(), now = [b.left, b.top, b.width].map(Math.round).join();
      if (now === last) break;
      last = now;
    }
    var r = Q.roots().find(function (r) { return r.root === h.e.getRootNode(); }) || { x: 0, y: 0 };
    var o = Q.about(h.e, r.x, r.y), p = Q.place(h.e, r.x, r.y);
    o.x = Math.round(p.x + window.screenX + (window.outerWidth - window.innerWidth) / 2);
    o.y = Math.round(p.y + window.screenY + window.outerHeight - window.innerHeight);
    o.type = h.e.type || '';
    return o;
  };
  Q.set = function (doc, id, v) {
    var h = Q.get(doc, id);
    if (h.stale) return h;
    var e = h.e, t = e.tagName;
    if (!Q.enabled(e)) return { disabled: true };
    if (t === 'SELECT') {
      var o = [].find.call(e.options, function (o) { return clip(o.text, 200) === v && !o.disabled; }) || [].find.call(e.options, function (o) { return o.value === v && !o.disabled; });
      if (!o) return { missing: true, options: [].slice.call(e.options, 0, 25).map(function (x) { return clip(x.text, 40); }) };
      e.focus(); v = o.value;
    } else if (t !== 'INPUT') return { missing: true, options: [] };
    Object.getOwnPropertyDescriptor(t === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype, 'value').set.call(e, v);
    e.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
    e.dispatchEvent(new Event('change', { bubbles: true }));
    return Q.about(e, h.x, h.y);
  };
}
'''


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
