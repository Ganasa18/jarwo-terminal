// Writes the mockups for QA with computer use (Q1–Q4): an agent tests the
// app inside its own Docker VM, watched live, every run recorded.
// Usage: node make-qa.mjs, then render with render-mockups.mjs.
import { writeFileSync } from "node:fs";

const ICON = (d, cls = "i") => `<svg class="${cls}" viewBox="0 0 24 24">${d.split("|").map((p) => `<path d="${p}"/>`).join("")}</svg>`;
const I = {
  qa: "M9 3h6|M10 3v6l-5 9a2 2 0 0 0 1.8 3h10.4a2 2 0 0 0 1.8-3l-5-9V3|M7.5 14h9",
  play: "M7 4l13 8-13 8z",
  pause: "M7 4h4v16H7z|M13 4h4v16h-4z",
  stop: "M6 6h12v12H6z",
  hand: "M7 11V5a2 2 0 0 1 4 0v5|M11 10V4a2 2 0 0 1 4 0v6|M15 10V6a2 2 0 0 1 4 0v8a7 7 0 0 1-7 7h-1a7 7 0 0 1-6-3.5L3 13a2 2 0 0 1 3.4-2L8 13",
  check: "M5 12l5 5 9-10",
  x: "M6 6l12 12|M18 6L6 18",
  dot: "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z",
  docker: "M3 12h18c0 5-4 8-9 8s-8-3-9-8z|M5 12V9h3v3|M8 12V9h3v3|M11 12V9h3v3|M8 9V6h3v3|M11 9V6h3v3|M14 12V9h3v3",
  globe: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z|M3 12h18|M12 3c3 3 3 15 0 18|M12 3c-3 3-3 15 0 18",
  rec: "M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10z",
  file: "M6 3h9l4 4v14H6z|M14 3v5h5",
  term: "M4 5h16v14H4z|M7 9l3 3-3 3|M12 15h5",
  plus: "M12 5v14|M5 12h14",
  dots: "M5 12h.01|M12 12h.01|M19 12h.01",
  down: "M6 9l6 6 6-6",
  cursor: "M5 3l14 8-6 2-2 6z",
  bug: "M8 8a4 4 0 0 1 8 0v6a4 4 0 0 1-8 0z|M4 12h4|M16 12h4|M5 7l3 2|M19 7l-3 2|M5 18l3-2|M19 18l-3-2",
  send: "M4 12l16-8-6 16-2-6z",
  dl: "M12 4v11|M7 10l5 5 5-5|M5 20h14",
  spark: "M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z",
  eye: "M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z|M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z",
  net: "M4 6h16|M4 12h16|M4 18h10",
  kanban: "M4 4h4v16H4z|M10 4h4v10h-4z|M16 4h4v7h-4z",
  cpu: "M7 7h10v10H7z|M10 3v4|M14 3v4|M10 17v4|M14 17v4|M3 10h4|M3 14h4|M17 10h4|M17 14h4",
};
const RAIL = ["M4 5h16v14H4z|M7 9l3 3-3 3|M12 15h5", "M8 6l-6 6 6 6|M16 6l6 6-6 6", "M3 4h6v5H3z|M15 15h6v5h-6z|M6 9v6h9", "M4 4h16v16H4z|M4 9h16|M9 9v11", "M6 3h9l4 4v14H6z|M14 3v5h5|M9 12h7|M9 16h7", "M4 5h5v5H4z|M15 14h5v5h-5z|M6.5 10v6.5H15|M11 5h9|M17 2l3 3-3 3", I.qa, "M12 3l9 9-9 9-9-9z|M12 8v5|M12 13l3 3", "M12 8V4H8|M4 8h16v12H4z|M9 13h.01|M15 13h.01"];
const agent = (a) => `<span class="a-agent ${a}">${a.toUpperCase()}</span>`;
const rail = (on) => `<nav class="rail">${RAIL.map((d, i) => `<div class="ri${i === on ? " on" : ""}">${ICON(d)}</div>`).join("")}<div class="fill"></div></nav>`;
const status = (extra = "") => `<footer class="t-status">${agent("cc")}<span>78% 5j</span>${agent("cx")}<span>31% 5j</span><span class="dk">${ICON(I.docker)}Docker Desktop · jalan</span>${extra}<span class="fill"></span></footer>`;

// The QA side list: plans (from Spec), then the runs, newest first.
const plan = (name, n, src, on = false) => `<div class="qp${on ? " on" : ""}">${ICON(I.qa)}<div><b>${name}</b><small>${n} kasus · ${src}</small></div></div>`;
const run = (no, name, res, tone, ago, live = false) => `<div class="qr">${live ? `<span class="live-dot"></span>` : `<span class="res ${tone}">${res}</span>`}<div><b>#${no} · ${name}</b><small>${live ? `<span class="rec">● REC</span> berjalan` : ago}</small></div></div>`;
const side = (focus) => `<aside class="side">
  <div class="sh-title">${ICON(I.qa)}<b>QA</b><span class="fill"></span><span class="addb">${ICON(I.plus)}</span></div>
  <div class="sec a-label">Rencana uji</div>
  ${plan("Checkout", 8, "Spec Checkout", focus === "plan")}
  ${plan("Login &amp; akun", 5, "Spec Akun")}
  ${plan("Admin produk", 6, "manual")}
  <div class="sec a-label">Run</div>
  ${run(16, "Checkout", "", "", "", true)}
  ${run(15, "Checkout", "7/8", "warn", "2 jam lalu")}
  ${run(14, "Login &amp; akun", "5/5", "ok", "kemarin")}
  ${run(13, "Checkout", "8/8", "ok", "2 hari lalu")}
</aside>`;

const page = (file, variant, railOn, sideHtml, center, statusExtra = "") => writeFileSync(new URL(file, import.meta.url), `<!doctype html><html lang="id"><head><meta charset="utf-8"><link rel="stylesheet" href="atomic.css"><link rel="stylesheet" href="look.css"><link rel="stylesheet" href="qa.css"></head>
<body>
<div class="win">
  ${rail(railOn)}
  ${sideHtml}
  <main class="t-page">${center}</main>
  ${status(statusExtra)}
</div>
<div class="ribbon">${variant.split("·")[0].trim()}<b>${variant.split("·")[1].trim()}</b></div>
</body></html>
`);

// A fake checkout page inside the VM (light, like a real browser).
const vmScreen = (opts = {}) => `<div class="vm${opts.small ? " small" : ""}">
  <div class="vm-chrome"><span class="dots"><i></i><i></i><i></i></span><span class="url">${ICON(I.globe)}localhost:3000/checkout</span></div>
  <div class="vm-page">
    <div class="shop-h"><b>Toko Acme</b><span>Keranjang (2)</span></div>
    <div class="shop-b">
      <div class="form">
        <h4>Alamat pengiriman</h4>
        <label>Nama<span class="inp">Rina Wulandari</span></label>
        <label>Alamat<span class="inp ${opts.typing ? "focus" : ""}">PO Box 12, Jakarta${opts.typing ? `<i class="caret"></i>` : ""}</span></label>
        <label>Pengiriman<span class="inp sel">Ekspres (1 hari)</span></label>
        ${opts.error ? `<p class="err">PO Box tidak bisa untuk ekspres.</p>` : ""}
        <span class="pay ${opts.click ? "hot" : ""}">Bayar Rp 248.000${opts.click ? `<span class="ripple"></span><span class="agent-cursor">${ICON(I.cursor)}<em>Claude</em></span>` : ""}</span>
      </div>
      <div class="sum"><h4>Ringkasan</h4><p><span>Kaos polos ×2</span><span>Rp 220.000</span></p><p><span>Ekspres</span><span>Rp 28.000</span></p><p class="t"><span>Total</span><span>Rp 248.000</span></p></div>
    </div>
  </div>
</div>`;

// Q1 · Set up a run: what is tested, where (a Docker VM), by whom, what is kept.
const field = (label, value, note = "") => `<div class="fld"><span class="a-label">${label}</span><div class="val">${value}</div>${note ? `<small>${note}</small>` : ""}</div>`;
const tcase = (n, text, src) => `<div class="tc"><span class="a-check on">${ICON(I.check)}</span><span class="no">${n}</span><span class="tx">${text}</span><small>${src}</small></div>`;
page("01-siapkan-run.html", "QA · Q1 — siapkan run di VM Docker", 6, side("plan"), `<div class="qsetup">
  <div class="qa-h"><div><b>Checkout</b><small>8 kasus uji · dari Spec Checkout (PRD §4 kriteria terima)</small></div><span class="fill"></span><span class="a-btn">${ICON(I.spark)}Tambah kasus dari PRD</span><span class="a-btn pri">${ICON(I.play)}Jalankan QA</span></div>
  <div class="qa-grid">
    <div class="card">
      <div class="card-h">${ICON(I.globe)}<b>Aplikasi yang diuji</b></div>
      ${field("URL di dalam VM", `<code>http://host.docker.internal:3000</code>`, "App di PC kamu, dibuka dari VM lewat jaringan Docker")}
      ${field("Jalankan dulu", `<code>pnpm dev</code><span class="tg on"></span>`, "di folder my-app/web · tunggu sampai port 3000 terbuka")}
      ${field("Data awal", `<code>pnpm db:seed --qa</code><span class="tg on"></span>`)}
    </div>
    <div class="card">
      <div class="card-h">${ICON(I.docker)}<b>VM terpisah</b><span class="a-pill ok">Docker siap</span></div>
      ${field("Image", `<code>jarwo/qa-desktop:24.04</code><span class="chip">Ubuntu · Chrome · Xvfb</span>`)}
      <div class="two">${field("Layar", "1280 × 800")}${field("Jaringan", "hanya app lokal")}</div>
      <div class="opt-line"><span class="tg on"></span><span>Container baru tiap run, dihapus setelah selesai</span></div>
      <div class="opt-line"><span class="tg"></span><span>Simpan container gagal untuk diperiksa</span></div>
    </div>
    <div class="card">
      <div class="card-h">${ICON(I.cursor)}<b>Penguji</b></div>
      <div class="who">${agent("cc")}<div><b>Claude Code · computer use</b><small>melihat layar VM, menggerakkan mouse dan keyboard di dalamnya saja</small></div></div>
      ${field("Batas", "25 langkah per kasus · 10 menit per run")}
      <div class="opt-line"><span class="tg on"></span><span>Minta izin sebelum mengisi data pembayaran</span></div>
    </div>
    <div class="card">
      <div class="card-h">${ICON(I.rec)}<b>Rekaman</b></div>
      <div class="opt-line"><span class="tg on"></span><span>Video layar (.mp4)</span></div>
      <div class="opt-line"><span class="tg on"></span><span>Tangkapan tiap langkah + aksi agen</span></div>
      <div class="opt-line"><span class="tg on"></span><span>Log konsol dan jaringan browser</span></div>
      <small class="where">Disimpan di <code>.jarwo/qa/runs/</code> · lokal, tidak diunggah</small>
    </div>
  </div>
  <div class="card cases">
    <div class="card-h"><b>Kasus uji</b><small>8</small></div>
    ${tcase(1, "Pengguna bisa checkout dengan kartu", "PRD §4.1")}
    ${tcase(2, "Kupon PROMO10 memotong 10%", "PRD §4.3")}
    ${tcase(3, "Alamat kosong tidak bisa lanjut", "PRD §4.2")}
    ${tcase(4, "PO Box ditolak untuk pengiriman ekspres", "PRD §4.2")}
    ${tcase(5, "Ongkir berubah saat ganti kurir", "PRD §4.4")}
  </div>
</div>`);

// Q2 · Live: the VM's screen, the agent's cursor, the cases and the steps.
const caseRow = (state, text, note = "") => `<div class="cr ${state}">${state === "ok" ? ICON(I.check) : state === "run" ? `<span class="spin"></span>` : state === "fail" ? ICON(I.x) : `<span class="o"></span>`}<span>${text}</span>${note ? `<small>${note}</small>` : ""}</div>`;
const step = (t, act, detail, on = false) => `<div class="stp${on ? " on" : ""}"><span class="t">${t}</span><div><b>${act}</b><small>${detail}</small></div></div>`;
page("02-live.html", "QA · Q2 — live: agen menguji di VM, terekam", 6, side(), `<div class="qlive">
  <div class="live-h"><b>Run #16 · Checkout</b><span class="a-pill live">● LIVE</span><span class="a-pill rec">REC 02:14</span><span class="vmname">${ICON(I.docker)}qa-run-16</span><span class="fill"></span><span class="a-btn">${ICON(I.pause)}Jeda</span><span class="a-btn">${ICON(I.hand)}Ambil alih</span><span class="a-btn danger">${ICON(I.stop)}Hentikan</span></div>
  <div class="live-b">
    <div class="screen">${vmScreen({ click: true })}
      <div class="say">${agent("cc")}<span>Kasus 4: alamat PO Box + ekspres. Mengklik <b>Bayar</b> untuk melihat apakah ditolak.</span></div>
    </div>
    <div class="rail-r">
      <div class="a-label">Kasus uji · 3 dari 8</div>
      ${caseRow("ok", "Checkout dengan kartu", "41 dtk")}
      ${caseRow("ok", "Kupon PROMO10", "28 dtk")}
      ${caseRow("ok", "Alamat kosong ditolak", "12 dtk")}
      ${caseRow("run", "PO Box ditolak untuk ekspres")}
      ${caseRow("todo", "Ongkir berubah saat ganti kurir")}
      ${caseRow("todo", "Bayar dengan e-wallet")}
      <div class="a-label">Langkah kasus 4</div>
      ${step("02:02", "Ketik", "\"PO Box 12, Jakarta\" di Alamat")}
      ${step("02:07", "Pilih", "Pengiriman → Ekspres (1 hari)")}
      ${step("02:13", "Klik", "Bayar Rp 248.000 · (812, 548)", true)}
      ${step("…", "Tunggu", "respons POST /api/checkout")}
    </div>
  </div>
</div>`, `<span>${ICON(I.cpu)}qa-run-16 · CPU 38% · RAM 1,9 GB</span>`);

// Q3 · The recording: video with step and failure marks, the failed case in detail.
page("03-rekaman-laporan.html", "QA · Q3 — rekaman dan laporan run", 6, side(), `<div class="rep">
  <div class="live-h"><b>Run #15 · Checkout</b><span class="a-pill warn">7 lulus · 1 gagal</span><small class="meta">2 jam lalu · 6 mnt 12 dtk · qa-run-15</small><span class="fill"></span><span class="a-btn">${ICON(I.dl)}Unduh .mp4</span><span class="a-btn pri">${ICON(I.play)}Jalankan ulang</span></div>
  <div class="rep-b">
    <div class="player">
      ${vmScreen({ error: false, typing: false })}
      <div class="ctrl">${ICON(I.play)}<span class="tm">03:41 / 06:12</span>
        <div class="bar"><i style="width:59%"></i>${[8, 17, 26, 38, 49, 61, 74, 88].map((x, i) => `<b class="mk${i === 4 ? " fail" : ""}" style="left:${x}%"></b>`).join("")}</div><span class="sp">1×</span></div>
    </div>
    <div class="rail-r">
      <div class="a-label">Kasus uji</div>
      ${caseRow("ok", "Checkout dengan kartu", "00:00")}
      ${caseRow("ok", "Kupon PROMO10", "00:51")}
      ${caseRow("ok", "Alamat kosong ditolak", "01:34")}
      ${caseRow("ok", "Kode pos salah ditolak", "02:01")}
      ${caseRow("fail", "PO Box ditolak untuk ekspres", "03:02")}
      ${caseRow("ok", "Ongkir berubah saat ganti kurir", "03:48")}
      <div class="fail-card">
        <div class="fc-h">${ICON(I.bug)}<b>Gagal di 03:41</b></div>
        <div class="ea"><span>Diharapkan</span><p>Pesan "PO Box tidak bisa untuk ekspres", tombol Bayar tidak jalan.</p></div>
        <div class="ea"><span>Terjadi</span><p>Pembayaran diproses, pesanan #A-1043 dibuat.</p></div>
        <div class="logs"><div>${ICON(I.net)}<code>POST /api/checkout → 201</code></div><div>${ICON(I.term)}<code>0 error di konsol</code></div></div>
        <div class="fc-acts"><span class="a-btn pri">${ICON(I.send)}Kirim ke agen</span><span class="a-btn">${ICON(I.kanban)}Buat issue</span></div>
      </div>
    </div>
  </div>
</div>`);

// Q4 · In Sesi: the live VM as a pane beside the agent fixing the bug.
const tab = (icon, t, on = false, cls = "") => `<div class="tab${on ? " on" : ""} ${cls}">${icon}<span>${t}</span><span class="tx">${ICON(I.x)}</span></div>`;
const strip = (tabs, caps = true) => `<div class="tabs">${tabs}<span class="tab plus">${ICON(I.plus)}</span><span class="fill"></span><span class="more">${ICON(I.dots)}</span>${caps ? `<span class="caps"><span>—</span><span>☐</span><span>✕</span></span>` : ""}</div>`;
const sessSide = `<aside class="side">
  <div class="sh-title"><b>Jarwo Terminal</b></div>
  <div class="sec a-label">Workspace</div>
  <div class="tn d0">${ICON(I.down, "i car")}<b>my-app</b><span class="ch">main</span></div>
  <div class="tn d1 s on"><span class="a-dot busy"></span>${agent("cc")}<span class="nm">Perbaiki PO Box ekspres</span><small>1m</small></div>
  <div class="tn d1 s"><span class="qa-dot"></span>${ICON(I.qa, "i ico")}<span class="nm">QA run #16 · Checkout</span><small class="rec">REC</small></div>
</aside>`;
page("04-qa-di-sesi.html", "QA · Q4 — layar QA live di samping agen", 0, sessSide, `<div class="col" style="flex:1">${strip(tab(agent("cc"), "Perbaiki PO Box", true), false)}
  <div class="pane"><pre class="term"><b class="cc">✻ Claude Code</b> <i>my-app (fix/po-box-express)</i>

> run #15 gagal di kasus 4 (PO Box + ekspres). Perbaiki,
  lalu jalankan QA Checkout lagi.

<b class="ok">●</b> Read(api/src/shipping/validators.ts)
<b class="ok">●</b> Update(api/src/shipping/validators.ts)
  <i>└ +9 −1: tolak PO Box bila kurir = ekspres</i>
<b class="ok">●</b> qa_jalankan(rencana: "Checkout", kasus: [4])
  <i>└ run #16 berjalan di qa-run-16 · lihat pane kanan</i>

<span class="warn">*</span> Menunggu hasil QA… <i>(1m 02s · esc)</i></pre></div></div>
  <div class="vbar"></div>
  <div class="col" style="flex:1.05">${strip(tab(ICON(I.qa, "i qai"), "QA #16 · live", true, "qa"))}
    <div class="pane qa-pane">
      <div class="qa-mini-h"><span class="a-pill live">● LIVE</span><span class="a-pill rec">REC 01:02</span><span class="fill"></span><span class="cs">Ulang kasus 4 saja</span></div>
      ${vmScreen({ typing: true, error: true, small: true })}
      <div class="say">${agent("cc")}<span>Pesan "PO Box tidak bisa untuk ekspres" muncul. Kasus 4 <b class="okt">lulus</b>.</span></div>
    </div></div>`);
