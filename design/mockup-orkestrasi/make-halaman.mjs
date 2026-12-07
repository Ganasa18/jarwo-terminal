// Writes the orchestration page mockups (01, 02): one mode picked from three,
// the rest of the settings folded under "Lanjutan".
// Usage: node make-halaman.mjs
import { writeFileSync } from "node:fs";

const side = `<template id="side">
  <div class="brand"><span data-i="M12 3v4|M12 17v4|M3 12h4|M17 12h4|M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z"></span>Orkestrasi agen</div>
  <div class="a-input" style="justify-content:space-between">my-app <span style="color:var(--dim)">▾</span></div>
  <div class="sec a-label">Pengaturan</div>
  <div class="m-sidebtn on">Eksekusi issue</div>
  <div class="m-sidebtn">Reviewer blueprint</div>
  <div class="m-sidebtn">Issue generator</div>
  <div class="sec a-label">Dipakai oleh pipeline</div>
  <div class="m-sidebtn"><span class="a-dot busy"></span>OfficeHub <span class="r">2 jalan</span></div>
  <div class="m-sidebtn"><span class="a-dot ok"></span>Portal HR <span class="r">siap</span></div>
  <div class="m-sidebtn"><span class="a-dot"></span>Kasir Toko <span class="r">review PRD</span></div>
</template>`;

const MODES = [
  ["manual", "Manual", "Pindah kartu, setujui Review", "Agen jalan saat kartu dipindah"],
  ["semi", "Semi-otomatis", "Hanya menyetujui Review", "Antrean jalan sendiri, agen lapor ke Review"],
  ["dark", "Dark factory", "Hanya menangani pengecualian", "AI reviewer menyetujui, gagal kembali ke agen"],
];
const modes = (on) => `<div class="modes">${MODES.map(([k, name, you, auto]) => `<div class="mode${k === on ? " on" : ""}"><span class="a-radio${k === on ? " on" : ""}"></span><b>${name}${k === "semi" ? '<span class="a-pill rec">disarankan</span>' : ""}</b><dl><dt>Kamu</dt><dd>${you}</dd><dt>Otomatis</dt><dd>${auto}</dd></dl></div>`).join("")}</div>`;

const agents = (reviewer) => `<section class="o-panel"><div class="h">Agen</div><div class="b">
        <div class="m-field"><span>Agen eksekutor utama</span><div class="m-agentpick on"><span class="a-agent cc">CC</span><b>Claude Code</b><small>Opus · terpasang</small></div></div>
        <small style="color:var(--dim);font-size:11.5px;line-height:1.45">Kalau kosong: agen generator issue, lalu satu-satunya agen yang terpasang.</small>
        ${reviewer ? `<div class="m-field"><span>AI reviewer kartu</span><div class="m-agentpick"><span class="a-agent cx">CX</span><b>Codex</b><small>beda dari eksekutor</small></div></div>` : ""}
        <div class="m-field"><span>Jalan bersamaan</span><div class="m-row"><span class="a-seg"><span>1</span><span class="on">2</span><span>3</span><span>4</span></span><small style="color:var(--dim);font-size:11.5px">sesi per blueprint</small></div></div>
        <div class="m-field"><span>Agen per label</span>
          <div class="rule"><span class="a-tag">frontend</span><span class="x">→</span><span class="m-agent"><span class="a-agent cx">CX</span><b>Codex</b></span><span class="x">✕</span></div>
          <span class="a-btn sm ghost" style="justify-self:start">+ Tambah aturan</span>
        </div>
      </div></section>`;

const adv = (rows) => `<section class="o-panel"><div class="h">Lanjutan<span class="sp"></span><small style="color:var(--dim);font-weight:500;font-size:11.5px">bawaan mode ini</small></div><div class="b" style="gap:0">${rows.map(([t, s]) => `<div class="adv"><span class="ch">▸</span><span>${t}</span><small>${s}</small></div>`).join("")}</div></section>`;

const page = ({ file, variant, mode, right, extraCss = "" }) => writeFileSync(new URL(file, import.meta.url), `<!doctype html><html lang="id"><head><meta charset="utf-8"><link rel="stylesheet" href="atomic.css"><link rel="stylesheet" href="orch.css">
<style>
.body { flex: 1; min-height: 0; display: flex; flex-direction: column; gap: 14px; padding: 16px 20px; }
.cols { flex: 1; min-height: 0; display: grid; grid-template-columns: 1fr 1fr; gap: 14px; }
.col { display: flex; flex-direction: column; gap: 14px; min-width: 0; }
.o-panel > .b { display: grid; gap: 10px; }
${extraCss}
</style></head>
<body data-active="orkestrasi" data-variant="${variant}" data-tabs="Orkestrasi,Pipeline">
${side}
<template id="page">
  <div class="t-head"><h1>Eksekusi issue</h1><small>Semua blueprint di my-app mengikuti pengaturan ini</small><div class="sp"></div><span class="a-pill ok">✓ tersimpan</span></div>
  <div class="body">
    ${modes(mode)}
    <div class="cols">
      <div class="col">${agents(mode === "dark")}</div>
      <div class="col">${right}</div>
    </div>
  </div>
</template>
<script src="shell.js"></script>
</body></html>
`);

page({
  file: "01-orkestrasi-semi-otomatis.html",
  variant: "Orkestrasi · 1 — Mode semi-otomatis (bawaan)",
  mode: "semi",
  right: `<section class="o-panel"><div class="h">Alur kartu</div><div class="b">
        <div class="flow"><span class="st">Backlog</span><span class="ar">→</span><span class="st ai">Dikerjakan · agen</span><span class="ar">→</span><span class="st you">Review · kamu</span><span class="ar">→</span><span class="st">Selesai</span></div>
        <div class="flow-note">Orkestrator mulai sendiri setelah issue dibuat. Kartu yang bergantung jalan begitu kamu menyetujui Review.</div>
      </div></section>
      ${adv([["Kapan agen jalan", "otomatis setelah issue dibuat"], ["Setelah agen melapor", "masuk Review"], ["Kalau terblokir", "berhenti, beri tahu aku"], ["Workspace kerja", "branch per issue · tes wajib"], ["Rem pengaman", "jeda di kuota 85%"]])}`,
});

page({
  file: "02-orkestrasi-dark-factory.html",
  variant: "Orkestrasi · 2 — Mode dark factory",
  mode: "dark",
  right: `<section class="o-panel"><div class="h">Alur kartu</div><div class="b">
        <div class="flow"><span class="st ai">Dikerjakan · agen</span><span class="ar">→</span><span class="st ai">AI review</span><span class="ar">→</span><span class="st">Selesai</span></div>
        <div class="flow-note">Gagal review: temuan dikirim balik ke agen, paling banyak 2 putaran. Masih gagal atau terblokir dua kali: kartu menunggu kamu.</div>
      </div></section>
      <section class="o-panel"><div class="h">Rem pengaman</div><div class="b">
        <div class="opt"><b>Jeda di kuota 85%</b><small>Pemakaian 5 jam agen, dari status bar.</small><span class="a-switch on"></span></div>
        <div class="opt"><b>Berhenti setelah 3 kartu terblokir berturut</b><small>Tanda ada yang salah di blueprint atau repo.</small><span class="a-switch on"></span></div>
        <div class="opt"><b>Kabari HP hanya bila butuh aku</b><small>Terblokir, berhenti, atau semua selesai.</small><span class="a-switch on"></span></div>
      </div></section>`,
});
