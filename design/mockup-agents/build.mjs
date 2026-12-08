// Agen page, redesigned: Connector (no longer on the rail), Setelan → "Agen di host" and the
// sub-agent page become one page with three parts: CLI di PC, Model & kunci (Jev + local
// models), Sub-agen. Usage: node build.mjs, then render with mock-render.mjs.
import { writeFileSync } from "node:fs";

const ICON = (d, cls = "i") => `<svg class="${cls}" viewBox="0 0 24 24">${d.split("|").map((p) => `<path d="${p}"/>`).join("")}</svg>`;
const I = {
  cli: "M4 5h16v14H4z|M7 9l3 3-3 3|M12 15h5",
  key: "M15 7a4 4 0 1 1-3.9 4.9L4 19v-3h3v-3h3l1.1-1.1A4 4 0 0 1 15 7z",
  sub: "M12 8V4H8|M4 8h16v12H4z|M9 13h.01|M15 13h.01",
  refresh: "M20 11a8 8 0 1 0-2.3 5.7|M20 4v7h-7",
};
// The app's rail, in its order; Agen is lit.
const RAIL = [
  "M4 5h16v14H4z|M7 9l3 3-3 3|M12 15h5", "M8 6l-6 6 6 6|M16 6l6 6-6 6", "M3 4h6v5H3z|M15 15h6v5h-6z|M6 9v6h9", "M4 4h16v16H4z|M4 9h16|M9 9v11",
  "M6 3h9l4 4v14H6z|M14 3v5h5|M9 12h7|M9 16h7", "M4 5h5v5H4z|M15 14h5v5h-5z|M6.5 10v6.5H15|M11 5h9|M17 2l3 3-3 3",
  "M12 3v4|M12 17v4|M3 12h4|M17 12h4|M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z", "M9 3h6|M10 3v6l-5 9a2 2 0 0 0 1.8 3h10.4a2 2 0 0 0 1.8-3l-5-9V3|M7.5 14h9",
  "M6 3v12|M6 15a3 3 0 1 0 0 6 3 3 0 0 0 0-6z|M18 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6z|M18 9a9 9 0 0 1-9 9", "M8 2v5|M16 2v5|M5 7h14v4a7 7 0 0 1-14 0z|M12 18v4",
  "M12 8V4H8|M4 8h16v12H4z|M9 13h.01|M15 13h.01", "M4 19h16|M7 16v-5|M12 16V7|M17 16v-8", "M3 5h18v11H3z|M8 20h8|M12 16v4",
];
const agent = (a, t = a.toUpperCase()) => `<span class="a-agent ${a}">${t}</span>`;
const pill = (t, tone = "") => `<span class="a-pill ${tone}">${t}</span>`;

const side = (on) => `<aside class="side">
  <div class="brand"><span class="logo">J</span>Jarwo Terminal</div>
  <div class="head">Agen</div>
  <div class="srow${on === "cli" ? " on" : ""}">${ICON(I.cli)}<b>CLI di PC</b><span class="r"><span class="a-dot warn"></span>4 dari 5 login</span></div>
  <div class="srow${on === "key" ? " on" : ""}">${ICON(I.key)}<b>Model &amp; kunci</b><span class="r"><span class="a-dot ok"></span>Jev terhubung</span></div>
  <div class="gone"><b>Jadi satu di sini:</b> halaman Connector dan tab Setelan → Agen di host. Sub-agen sudah tampil di kartu Aktivitas tiap sesi, jadi tidak butuh halaman sendiri.</div>
</aside>`;

const RAILHTML = `<nav class="rail">${RAIL.map((d, i) => `<div class="ri${i === 10 ? " on" : ""}">${ICON(d)}</div>`).join("")}<div class="fill"></div></nav>`;
const page = (file, variant, body) => writeFileSync(new URL(file, import.meta.url), `<!doctype html><html lang="id"><head><meta charset="utf-8"><link rel="stylesheet" href="atomic.css"><link rel="stylesheet" href="look.css"><link rel="stylesheet" href="agents.css"></head>
<body>
<div class="win">
  ${RAILHTML}
  ${side(variant.side)}
  <main class="t-page"><div class="vhead"><b>Agen</b><small>CLI di PC ini dan kunci model yang dipakai Jarwo</small></div><div class="vbody">${body}</div></main>
  <footer class="t-status">${agent("cc")}<span>78% 5j</span>${agent("cx")}<span>31% 5j</span><span>7 sesi jalan · 2 bekerja</span></footer>
</div>
<div class="ribbon">${variant.tag}<b>${variant.name}</b></div>
</body></html>
`);

// ── G1: CLI di PC ─────────────────────────────────────────────────────────
const CLIS = [
  ["cc", "Claude Code", "claude", "2.4.12", "Node 22.19", ["aktif", "ok"], "adapter dikenal", true],
  ["cx", "Codex", "codex", "0.98.0", "Node 22.19", ["aktif", "ok"], "adapter dikenal", true],
  ["oc", "OpenCode", "opencode", "1.3.2", "Bun 1.2", ["belum login", "warn"], "adapter dikenal", true],
  ["pi", "Pi", "pi", "0.41.0", "Node 22.19", ["aktif", "ok"], "adapter dikenal", true],
  ["", "aider", "aider", "0.86.1", "Python 3.12", ["tidak diperiksa", ""], "CLI umum", false],
];
const cli = `
<div class="stitle"><div><b>CLI di PC</b><small>Dipindai dari PATH, npm global, nvm dan folder bawaan tiap CLI. Login tetap milik tiap CLI; Jarwo tidak menyimpan kuncinya.</small></div><span class="fill"></span><span class="when">dipindai 09.12</span><span class="a-btn">${ICON(I.refresh)}Pindai ulang</span></div>
<div class="card"><div class="ctab">
  ${["Agen", "Perintah", "Versi", "Runtime", "Login", "Pindah agen", "Di Ctrl T"].map((c) => `<span class="th">${c}</span>`).join("")}
  ${CLIS.map(([a, n, cmd, v, rt, [lw, lt], kind, on]) => `<span class="nm">${a ? agent(a) : `<span class="gen">CLI</span>`}${n}</span><span class="mono">${cmd}</span><span class="mono">${v}</span><span class="dimc">${rt}</span><span>${pill(lw, lt)}</span><span class="dimc">${kind}</span><span><span class="a-switch${on ? " on" : ""}"></span></span>`).join("")}
</div><div class="addrow"><span class="a-input">Tambah CLI lain: perintah atau path exe (mis. aider, C:\\tools\\amp.exe)</span><span class="a-btn">Tambah</span></div></div>
<div class="legend"><span><b>Adapter dikenal</b> — status bekerja/minta izin di sidebar, transkrip dibaca untuk pindah agen.</span><span><b>CLI umum</b> — jalan sebagai tab terminal biasa.</span></div>
<div class="legend"><span><b>Di Ctrl T</b> — agen yang menyala muncul di Sesi baru.</span><span>OpenCode belum login: jalankan <span class="a-code">opencode auth login</span> lalu Pindai ulang.</span></div>`;

// ── G2: Model & kunci ─────────────────────────────────────────────────────
const keys = `
<div class="stitle"><div><b>Model &amp; kunci</b><small>Model yang dipakai Jarwo sendiri, di luar login CLI: Jev untuk keputusan cepat, dan server model di loopback PC ini.</small></div></div>
<div class="jev">
  <div class="card">
    <div class="ch"><b>Jev · TypeSafe</b>${pill("terhubung", "ok")}<span class="fill"></span></div>
    <p>Memilih satu dari beberapa pilihan saat permintaan kurang jelas (jev_putuskan). Key disimpan terenkripsi di PC ini dan tidak pernah ditampilkan lagi.</p>
    <div class="fld"><span>Alamat API</span><div class="line"><span class="a-input mono">https://api.typesafe.ai/v1/systemone</span><span class="a-btn">Simpan alamat</span></div><small>Hanya https. Alamat baru perlu diuji ulang.</small></div>
    <div class="fld"><span>API key</span><div class="line"><span class="a-input ph">Key tersimpan · tempel key baru untuk mengganti</span><span class="a-btn pri">Ganti key</span></div></div>
    <div class="acts"><span class="a-btn">Uji koneksi</span><span class="a-btn ghost danger">Hapus key</span><span class="msg">Uji terakhir 09.14 · berhasil</span></div>
  </div>
  <div class="card">
    <div class="ch"><b>Pemakaian Jev</b></div>
    <div class="use"><span class="a-switch on"></span><div><b>Pakai Jev di agen desain</b><small>Untuk semua desain: agen boleh bertanya ke Jev saat tidak bisa memilih. Mati = agen memutuskan sendiri.</small></div></div>
    <div class="meter"><small>Terpakai hari ini 12.400 dari 50.000 token</small><div class="bar"><i></i></div></div>
    <div class="fld"><span>Batas token per hari</span><div class="line"><span class="a-input mono">50000</span><span class="a-btn">Simpan batas</span></div></div>
  </div>
</div>
<div class="stitle"><div><b>Model lokal</b><small>Server model yang menjawab di loopback PC ini.</small></div></div>
<div class="models">
  <div class="card model"><div><b>Ollama</b><small>http://127.0.0.1:11434</small></div>${pill("jalan", "ok")}</div>
  <div class="card model"><div><b>LM Studio</b><small>http://127.0.0.1:1234</small></div>${pill("tidak jalan")}</div>
</div>`;

// ── G3: Sub-agen ──────────────────────────────────────────────────────────
const subs = `
<div class="stitle"><div><b>Sub-agen</b><small>Tugas yang dipecah agen di sesi yang jalan (Task / sub-agen), dibaca dari transkrip.</small></div></div>
<div class="subs">
  <div class="card slist">
    <div class="sgrp">${agent("cc")}Tolak PO Box di ekspres</div>
    <div class="sitem"><b>Cari validasi alamat yang ada</b>${pill("selesai", "ok")}</div>
    <div class="sitem on"><b>Tulis tes untuk PO Box</b>${pill("bekerja", "busy")}</div>
    <div class="sgrp">${agent("cx")}Native dlmodule dan backup</div>
    <div class="sitem"><b>Tulis tes manifest</b>${pill("selesai", "ok")}</div>
    <div class="sitem"><b>Periksa checksum restore</b>${pill("bekerja", "busy")}</div>
    <div class="sgrp">${agent("oc")}Review hook relay</div>
    <div class="sitem"><b>Baca alur relay</b>${pill("selesai", "ok")}</div>
  </div>
  <div class="card sdet">
    <div class="ch"><b>Tulis tes untuk PO Box</b>${pill("bekerja", "busy")}<span class="fill"></span><span class="a-btn">Buka sesinya</span></div>
    <div class="who">${agent("cc")}Tolak PO Box di ekspres · my-app</div>
    <h4>Tugas</h4>
    <pre>Tambahkan tes untuk validasi alamat ekspres: alamat PO Box ditolak
dengan pesan yang jelas, alamat biasa tetap lolos.</pre>
    <h4>Hasil</h4>
    <pre>Masih bekerja…</pre>
  </div>
</div>`;

page("01-cli.html", { side: "cli", tag: "Agen · G1", name: "CLI di PC: pengganti Setelan → Agen di host" }, cli);
page("02-keys.html", { side: "key", tag: "Agen · G2", name: "Model & kunci: Jev (alamat + key) dan model lokal" }, keys);
console.log("built 2 pages");
