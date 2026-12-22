// Renders each mockup at 1440×820 with headless Edge and lists text that overflows or is clipped.
import fs from "node:fs"; import os from "node:os"; import path from "node:path"; import { spawn } from "node:child_process";
const here = path.dirname(new URL(import.meta.url).pathname).replace(/^\/(\w:)/, "$1");
const port = 9381, ud = fs.mkdtempSync(path.join(os.tmpdir(), "jma-"));
const edge = spawn("C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", ["--headless=new", `--remote-debugging-port=${port}`, `--user-data-dir=${ud}`, "--window-size=1440,820", "about:blank"]);
const nap = (ms) => new Promise((r) => setTimeout(r, ms)); let tabs;
for (let n = 0; n < 40 && !tabs; n++) { await nap(300); try { tabs = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).filter((t) => t.type === "page"); } catch {} }
const ws = new WebSocket(tabs[0].webSocketDebuggerUrl); await new Promise((r) => (ws.onopen = r)); let id = 0; const w = {};
ws.onmessage = (e) => { const m = JSON.parse(e.data); w[m.id]?.(m); };
const send = (method, params = {}) => new Promise((r) => { w[++id] = r; ws.send(JSON.stringify({ id, method, params })); });
const ev = async (x) => (await send("Runtime.evaluate", { expression: x, awaitPromise: true, returnByValue: true })).result.result?.value;
for (const f of fs.readdirSync(here).filter((f) => /^[am]\d.*\.html$/.test(f))) {
  const hp = f.startsWith("m");
  await send("Emulation.setDeviceMetricsOverride", hp ? { width: 390, height: 844, deviceScaleFactor: 2, mobile: true } : { width: 1440, height: 820, deviceScaleFactor: 1, mobile: false });
  await send("Page.navigate", { url: "file:///" + path.join(here, f).split(path.sep).join("/") }); await nap(1200);
  const bad = await ev(`(()=>{const out=[];for(const e of document.querySelectorAll(".thread *, .lb *, .cmp *, .th *, .view *")){if(e.closest("svg"))continue;const cs=getComputedStyle(e);
    if(e.scrollWidth>e.clientWidth+1&&e.clientWidth&&cs.display!=="inline"&&cs.overflow!=="visible")out.push("clip:"+e.className+":"+e.textContent.trim().slice(0,40));
    if(cs.textOverflow==="ellipsis"&&e.scrollWidth>e.clientWidth)out.push("ellipsis:"+e.textContent.slice(0,40));}
    const t=document.querySelector(".thread")||document.querySelector(".th")||document.body;if(t.scrollHeight>t.clientHeight+1)out.push("thread taller than view: "+t.scrollHeight+"/"+t.clientHeight);
    for(const e of document.querySelectorAll(".sheet")){if(e.scrollHeight>e.clientHeight+1)out.push("sheet clipped")}
    for(const e of document.querySelectorAll(".b,.row span,.ch b,.ch small")){if(e.getClientRects().length>1||e.scrollWidth>e.clientWidth+1)out.push("wrap:"+e.textContent)}
    return out.join(" | ")||"ok"})()`);
  const shot = await send("Page.captureScreenshot", { format: "png" });
  fs.writeFileSync(path.join(here, f.replace(".html", ".png")), Buffer.from(shot.result.data, "base64")); console.log(f, bad);
}
ws.close(); edge.kill(); process.exit(0);
