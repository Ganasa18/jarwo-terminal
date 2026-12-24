// What a page shows, as data: page.py asks it in the QA VM, auto/tab.rs in the
// automatic tests' browser (there in a world of its own, out of the page's reach).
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
    if (e.validity && e.validity.valueMissing) o.missing = true;
    if (e.getAttribute('aria-expanded')) o.expanded = e.getAttribute('aria-expanded') === 'true';
    if (e.getAttribute('aria-selected') === 'true' || (e.getAttribute('aria-current') || 'false') !== 'false') o.current = true;
    if (e.getAttribute('aria-invalid') === 'true' || (o.value && e.matches(':invalid'))) o.invalid = Q.text(e) || clip(e.validationMessage, 160) || true;
    if (!p.seen) o.off = p.y < 0 ? 'atas' : p.y > innerHeight ? 'bawah' : 'samping';
    if (p.over) o.covered = p.over;
    if (bare) o.bare = true;
    if (e.form) { o.form = [].indexOf.call(e.getRootNode().querySelectorAll('form'), e.form); if (e.type === 'submit') o.submit = true; }
    if (e.tagName === 'A') o.href = e.href;
    if (d.type && d.tag === 'input') o.kind = d.type.toLowerCase();
    var row = e.closest && e.closest('tr,li,[role=row]');
    if (row) o.row = clip(row.innerText, 60);
    return o;
  };
  // The rows of the page's tables, as text.
  Q.rows = function () { return [].filter.call(document.querySelectorAll('tbody tr,[role=row]'), Q.shown).slice(0, 60).map(function (r) { return clip(r.innerText, 160); }); };
  // A check only a person may pass; 'test' with a published test key.
  Q.challenge = function () {
    var w = document.querySelector('.cf-turnstile,.g-recaptcha,.h-captcha,iframe[src*="challenges.cloudflare.com"],iframe[src*="recaptcha"],iframe[src*="hcaptcha"]');
    if (!w || !Q.shown(w)) return '';
    var key = w.getAttribute('data-sitekey') || '';
    return /^[12]x0{20}[AB]{2}$/.test(key) ? 'test' : 'manusia';
  };
  // What sticks out of the screen the furthest.
  Q.wide = function () {
    var w = document.documentElement.clientWidth, worst = null, far = w + 1, left = 4000;
    document.body.querySelectorAll('*').forEach(function (e) { if (left-- < 0) return; var r = e.getBoundingClientRect(); if (r.right > far && r.width > 2 && Q.shown(e)) { far = r.right; worst = e; } });
    if (!worst) return '';
    return ' (' + worst.tagName.toLowerCase() + (worst.id ? '#' + worst.id : '') + ' ' + JSON.stringify(clip(worst.innerText, 30)) + ')';
  };
  // Done when nothing on the page changed for `quiet` ms, or after `max`.
  Q.settle = function (quiet, max) {
    return new Promise(function (ok) {
      var t = setTimeout(end, quiet), stop = setTimeout(end, max), m = new MutationObserver(function () { clearTimeout(t); t = setTimeout(end, quiet); });
      function end() { clearTimeout(t); clearTimeout(stop); m.disconnect(); ok(true); }
      m.observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
    });
  };
  // A secret typed into a field that shows it: dots, for the pictures.
  Q.hide = function (doc, id) { var h = Q.get(doc, id); if (!h.stale) h.e.style.setProperty('-webkit-text-security', 'disc', 'important'); return true; };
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
    if (de.scrollWidth > de.clientWidth + 1) layout.push('halaman melebar ' + (de.scrollWidth - de.clientWidth) + ' px keluar layar' + Q.wide());
    list.forEach(function (i) {
      var e = i.e, c = getComputedStyle(e);
      if (layout.length < 6 && /^(BUTTON|A)$/.test(e.tagName) && e.scrollWidth > e.clientWidth + 2 && e.clientWidth > 0 && /hidden|clip/.test(c.overflowX) && c.textOverflow !== 'ellipsis') layout.push('tulisan terpotong: ' + clip(e.innerText, 40));
    });
    var all = list.map(function (i) { var o = Q.about(i.e, i.r.x, i.r.y, i.bare); o.rank = (i.top ? 0 : dialogs.length ? 4 : 0) + (o.off ? 2 : 0) + (i.bare ? 1 : 0); return o; });
    var kept = all.map(function (o, n) { return [o.rank, n, o]; }).sort(function (a, b) { return a[0] - b[0] || a[1] - b[1]; }).slice(0, max).sort(function (a, b) { return a[1] - b[1]; }).map(function (x) { delete x[2].rank; return x[2]; });
    return { doc: Q.doc, url: location.href, title: clip(document.title, 100), loading: document.readyState !== 'complete' || !!document.querySelector('[aria-busy=true]'),
      headings: heads, dialogs: dialogs, messages: messages.slice(0, 8), rows: Q.rows(), challenge: Q.challenge(), elements: kept, more: all.length - kept.length, layout: layout,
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
