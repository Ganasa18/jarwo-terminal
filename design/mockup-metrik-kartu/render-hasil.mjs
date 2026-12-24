// Screens from the browser preview (vite dev on 5199) at 1440x820, dark, in
// both languages, with a check for clipped or wrapped text: the built feature,
// into hasil/. Usage: node render-hasil.mjs
import { spawn } from "node:child_process";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const dir = fileURLToPath(new URL("./hasil/", import.meta.url));
const port = 9400 + Math.floor(Math.random() * 500);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const profile = await mkdtemp(join(tmpdir(), "jarwo-mk-"));
const edge = spawn("C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", ["--headless=new", "--disable-gpu", "--no-first-run", `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, "about:blank"], { windowsHide: true, stdio: "ignore" });
let socket;

// A blueprint past its reviews with six cards, put into the sample backend.
const SEED = `(async () => {
  const { SampleSpec } = await import("/src/dev/fixtures/spec.ts");
  const old = SampleSpec.prototype.taskState;
  const card = (id, title, priority, status, deps, estimate) => ({ id, title, priority, deps, body: "Simpan pengajuan setelah saldo dan tanggal lolos validasi.", criteria: ["Saldo kurang menghasilkan pesan kesalahan."], labels: ["backend"], estimate, status, session: "", notes: [] });
  SampleSpec.prototype.taskState = function (name) {
    const t = old.call(this, name);
    if (!t.cards.length) {
      for (const s of ["prd", "alur", "ui"]) this.reviews.set(s + ":" + name, { status: "disetujui", mode: "owner", round: 1, reviewers: [], votes: [], history: [] });
      t.cards = [card("ISS-001", "Siapkan skema data karyawan", "P0", "selesai", [], "3 jam"), card("ISS-002", "API pengajuan cuti dan validasi saldo", "P1", "selesai", ["ISS-001"], "4 jam"), card("ISS-003", "Form pengajuan cuti", "P2", "selesai", ["ISS-002"], "4 jam"), card("ISS-004", "Riwayat cuti per karyawan", "P2", "selesai", [], "3 jam"), card("ISS-005", "Notifikasi persetujuan", "P2", "review", [], "2 jam"), card("ISS-006", "Ekspor laporan bulanan", "P3", "backlog", [], "2 jam")];
    }
    return t;
  };
})()`;

const CHECK = `(() => {
  const out = [];
  for (const e of document.querySelectorAll(".fm *, .fm-box *, .kn-note *, .kn-dlg *, .flow-view-switch *")) {
    if (![...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue;
    const r = e.getBoundingClientRect();
    if (!r.width) continue;
    const t = e.textContent.trim().slice(0, 40);
    if (e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== "inline") out.push("clipped " + t);
    if (r.right > innerWidth) out.push("off screen " + t);
    if (e.matches(".pill2, th, .mem-act, .fm-tile small") && r.height > 38) out.push("wrapped " + t);
  }
  return out;
})()`;

try {
  let targets;
  for (let i = 0; i < 60; i++) {
    try { targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); break; } catch { await sleep(150); }
  }
  socket = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
  await new Promise((ok, fail) => { socket.onopen = ok; socket.onerror = fail; });
  const pending = new Map();
  let seq = 0;
  socket.onmessage = (e) => {
    const m = JSON.parse(e.data);
    const p = pending.get(m.id);
    if (p) { pending.delete(m.id); m.error ? p.fail(new Error(JSON.stringify(m.error))) : p.ok(m.result); }
  };
  const send = (method, params = {}) => new Promise((ok, fail) => { const id = ++seq; pending.set(id, { ok, fail }); socket.send(JSON.stringify({ id, method, params })); });
  const run = async (expression) => {
    const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 700));
    return r.result.value;
  };
  const press = async (find, what) => {
    for (let i = 0; i < 50; i++) {
      if (await run(`(() => { const b = ${find}; if (!b || b.disabled) return false; b.click(); return true; })()`)) return sleep(350);
      await sleep(120);
    }
    throw new Error(`not found: ${what}\n${(await run("document.body.innerText")).slice(0, 1500)}`);
  };
  const click = (...texts) => press(`[...document.querySelectorAll("button")].find((b) => ${JSON.stringify(texts)}.includes(b.textContent.trim()) && b.getClientRects().length)`, texts.join(" / "));
  const css = (selector) => press(`document.querySelector(${JSON.stringify(selector)})`, selector);
  await send("Page.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 820, deviceScaleFactor: 1, mobile: false });
  await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: "dark" }] });
  const url = "http://127.0.0.1:5199/terminal.html";
  for (const lang of ["id", "en"]) {
    const shot = async (name) => {
      await sleep(300);
      const bad = await run(CHECK);
      const r = await send("Page.captureScreenshot", { format: "png" });
      const file = `${lang === "en" ? "en-" : ""}${name}.png`;
      await writeFile(join(dir, file), Buffer.from(r.data, "base64"));
      console.log(file, bad.length ? bad : "ok");
    };
    await send("Page.navigate", { url });
    await sleep(1500);
    await run(`localStorage.setItem("jarwo.terminal.lang", "${lang}")`);
    await send("Page.navigate", { url: `${url}?${lang}` });
    await sleep(2500);
    await run(SEED);
    await run(`(() => { const s = document.createElement("style"); s.textContent = ".toast{display:none!important}"; document.head.append(s); })()`);
    await css('button[title^="Orkestrasi"], button[title^="Orchestration"]');
    await click("Pengetahuan produk", "Product knowledge");
    await sleep(600);
    await run(`document.querySelectorAll(".kn-note .kn-title")[1].click()`);
    await sleep(300);
    await shot("03-tombol-ubah");
    await run(`[...document.querySelectorAll(".kn-note .mem-act")].filter((b) => ["Ubah", "Edit"].includes(b.textContent))[1].click()`);
    await sleep(300);
    await shot("04-dialog-ubah");
    await click("Batal", "Cancel");
    await css('button[title="Spec"]');
    await css('button[title="Blueprint baru"], button[title="New blueprint"]');
    await run(`(() => { const set = (q, v, e) => { const x = document.querySelector(q); x.value = v; x.dispatchEvent(new Event(e)); }; set(".sp-name", "Portal Cuti", "input"); set(".sp-new textarea", "Pengajuan cuti karyawan.", "input"); set(".sp-platform", "web-desktop", "change"); })()`);
    await click("Mulai interview", "Start the interview");
    await css('button[title="Pipeline"]');
    await sleep(600);
    await click("Pekerjaan", "Work");
    await css('.flow-card[data-card-id="ISS-002"]');
    await shot("02-detail-kartu");
    await click("Metrik", "Metrics");
    await click("Tutup detail", "Close details");
    await shot("01-metrik");
    if (lang === "id") {
      await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: "light" }] });
      await shot("05-metrik-terang");
      await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: "dark" }] });
      await send("Emulation.setDeviceMetricsOverride", { width: 900, height: 820, deviceScaleFactor: 1, mobile: false });
      await shot("06-metrik-sempit");
      await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 820, deviceScaleFactor: 1, mobile: false });
    }
  }
} finally {
  socket?.close();
  edge.kill();
}
