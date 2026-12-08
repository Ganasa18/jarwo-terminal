// Renders every NN-*.html here at 1440x820 in headless Edge and checks text:
// clipped by its box or a parent, cut with an ellipsis, a one-line label that
// wrapped, or text covered by another element. Usage: node render.mjs
import { spawn } from "node:child_process";
import { mkdtemp, readdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const dir = fileURLToPath(new URL(".", import.meta.url));
const files = (await readdir(dir)).filter((f) => /^\d\d-.*\.html$/.test(f)).sort();
const port = 9400 + Math.floor(Math.random() * 500);
const profile = await mkdtemp(join(tmpdir(), "jarwo-mock-"));
const edge = spawn("C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", ["--headless=new", "--disable-gpu", "--no-first-run", `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, "about:blank"], { windowsHide: true, stdio: "ignore" });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let socket;
let problems = 0;
try {
  let targets;
  for (let i = 0; i < 60; i++) { try { targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); break; } catch { await sleep(150); } }
  socket = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
  await new Promise((ok, fail) => { socket.onopen = ok; socket.onerror = fail; });
  const pending = new Map(); let seq = 0;
  socket.onmessage = (e) => { const m = JSON.parse(e.data); const p = pending.get(m.id); if (p) { pending.delete(m.id); m.error ? p.reject(new Error(JSON.stringify(m.error))) : p.resolve(m.result); } };
  const send = (method, params = {}) => new Promise((resolve, reject) => { const id = ++seq; pending.set(id, { resolve, reject }); socket.send(JSON.stringify({ id, method, params })); });
  const evaluate = async (expression) => { const r = await send("Runtime.evaluate", { expression, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails)); return r.result.value; };
  await send("Page.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 820, deviceScaleFactor: 1, mobile: false });
  for (const f of files) {
    await send("Page.navigate", { url: pathToFileURL(join(dir, f)).href });
    await sleep(900);
    const issues = await evaluate(`(() => {
      const out = [];
      const name = (e) => e.tagName.toLowerCase() + (e.className && typeof e.className === 'string' ? '.' + e.className.trim().split(/\\s+/).join('.') : '');
      const own = (e) => [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
      for (const e of document.querySelectorAll('body *')) {
        if (!own(e) || e.closest('.ribbon')) continue;
        const r = e.getBoundingClientRect();
        if (!r.width || !r.height) continue;
        const cs = getComputedStyle(e);
        const text = e.textContent.trim().slice(0, 40);
        if (e.scrollWidth > e.clientWidth + 1 && cs.overflow !== 'visible') out.push('clipped x: ' + name(e) + ' "' + text + '"');
        if (cs.textOverflow === 'ellipsis' && e.scrollWidth > e.clientWidth) out.push('ellipsis: ' + name(e) + ' "' + text + '"');
        if (cs.whiteSpace === 'nowrap' || e.closest('.gbtn, .a-pill, .segs, .tab, .pg-mode, .kind, .from, .r')) {
          // Only the text's own lines: an icon beside it is not a second line.
          const tops = [];
          for (const n of e.childNodes) {
            if (n.nodeType !== 3 || !n.textContent.trim()) continue;
            const range = document.createRange(); range.selectNodeContents(n);
            for (const x of range.getClientRects()) tops.push(Math.round(x.top));
          }
          const lines = new Set(tops).size;
          if (lines > 1) out.push('wrapped: ' + name(e) + ' "' + text + '"');
        }
        // Clipped by an ancestor that hides overflow.
        for (let p = e.parentElement; p && p !== document.body; p = p.parentElement) {
          const ps = getComputedStyle(p);
          if (ps.overflow === 'visible' && ps.overflowX === 'visible' && ps.overflowY === 'visible') continue;
          const pr = p.getBoundingClientRect();
          if (r.right > pr.right + 1 || r.bottom > pr.bottom + 1 || r.left < pr.left - 1 || r.top < pr.top - 1) { out.push('cut by ' + name(p) + ': ' + name(e) + ' "' + text + '"'); }
          break;
        }
        if (r.right > innerWidth || r.bottom > innerHeight) out.push('off screen: ' + name(e) + ' "' + text + '"');
        // Covered: the element on top at the text's middle is not this one or inside it.
        const cx = r.left + Math.min(r.width / 2, 20), cy = r.top + r.height / 2;
        const top = document.elementFromPoint(cx, cy);
        if (top && top !== e && !e.contains(top) && !top.contains(e) && !e.closest('.pop') && !top.closest('.ribbon')) out.push('covered by ' + name(top) + ': ' + name(e) + ' "' + text + '"');
      }
      return [...new Set(out)];
    })()`);
    const shot = await send("Page.captureScreenshot", { format: "png" });
    await writeFile(join(dir, f.replace(/\.html$/, ".png")), Buffer.from(shot.data, "base64"));
    console.log(`${f}: ${issues.length ? issues.length + " issue(s)" : "ok"}`);
    for (const i of issues) console.log("  - " + i);
    problems += issues.length;
  }
} finally {
  socket?.close();
  edge.kill();
}
process.exitCode = problems ? 1 : 0;
