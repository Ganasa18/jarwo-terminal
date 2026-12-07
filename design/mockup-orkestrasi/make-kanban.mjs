// Writes the Kanban mockups (03–06) from one frame. The orchestrator panel is
// hidden by default and opens from the toolbar toggle; the board follows the
// mode picked on the Orkestrasi agen page.
// Usage: node make-kanban.mjs
import { writeFileSync } from "node:fs";

const PANEL_ICON = "M3 4h18v16H3z|M15 4v16";
const steps = `<div class="p-steps">
    <span class="m-step done"><span class="n">✓</span>Review PRD</span><span class="sep"></span>
    <span class="m-step done"><span class="n">✓</span>Review alur</span><span class="sep"></span>
    <span class="m-step done"><span class="n">✓</span>Review UI</span><span class="sep"></span>
    <span class="m-step done"><span class="n">✓</span>Issue Generator</span><span class="sep"></span>
    <span class="m-step now"><span class="n">5</span>Kanban</span>
  </div>`;
const card = (prio, code, title, extra = "", cls = "") => `<div class="m-issue ${cls}"><div class="top"><span class="a-prio ${prio.toLowerCase()}">${prio}</span><span class="a-code">${code}</span></div><div class="t">${title}</div>${extra}</div>`;
const meta = (...x) => `<div class="meta">${x.join("")}</div>`;
const tag = (t) => `<span class="a-tag">${t}</span>`;
const dep = (d) => `<span class="dep">↳ ${d}</span>`;
const run = (agent, what) => `<div class="run"><span class="a-agent ${agent}">${agent.toUpperCase()}</span>${what}</div>`;
const lane = (dot, name, n, body, cls = "") => `<div class="lane ${cls}"><div class="m-colhead"><span class="a-dot ${dot}"></span>${name} <span class="c">${n}</span></div>${body || '<div class="empty">Belum ada tugas</div>'}</div>`;
const lanes = (...l) => l.join("\n    ");

const backlog = card("P1", "ISS-006", "Import karyawan dari Excel", meta(tag("backend"), dep("ISS-001"))) + card("P2", "ISS-009", "Inbox approval manager", meta(tag("frontend"), dep("ISS-004"))) + card("P3", "ISS-014", "Mode gelap dashboard", meta(tag("frontend"), dep("ISS-009")));
const working = card("P0", "ISS-001", "Siapkan skema data karyawan", run("cc", "<b>Edit</b> schema.sql"), "live") + card("P1", "ISS-003", "Form pengajuan cuti", run("cx", "<b>Bash</b> npm test") + meta(tag("frontend")), "live");

const chip = (dot, title, rest, action) => `<span class="orchchip"><span class="a-dot ${dot}"></span><b>${title}</b>${rest}${action ? `<span class="a-btn sm">${action}</span>` : ""}</span>`;
const toolbar = (c, open) => `<div class="tools"><span class="a-input" style="width:180px;color:var(--dim)">Cari judul atau kode</span><span class="a-btn">Semua label ▾</span><span class="a-btn">Semua prioritas ▾</span><span class="a-btn ok">Tugas baru</span><span style="flex:1"></span>${c}<span class="iconbtn${open ? " on" : ""}" title="Panel orkestrasi"><span data-i="${PANEL_ICON}"></span></span></div>`;

const css = `
.t-page { position: relative; }
.orch { display: flex; flex-direction: column; gap: 12px; min-width: 0; }
.orch .o-panel > .b { display: grid; gap: 10px; }
.stats { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; }
.stats div { display: grid; gap: 4px; } .stats small { color: var(--dim); font-size: 11px; }
.ask { background: var(--card-2); border: 1px solid var(--line-2); border-radius: var(--r-3); padding: 12px; display: grid; gap: 10px; box-shadow: 0 10px 30px rgb(0 0 0 / .45); }
.ask b.h { font-size: 12.5px; }
.ask p { margin: 0; color: var(--muted); font-size: 11.5px; line-height: 1.4; }
.ask .m-agentpick { padding: 6px 8px; font-size: 12px; }
.ask .chk { display: flex; align-items: center; gap: 8px; font-size: 11.5px; color: var(--muted); }
.lanes.drawer { grid-template-columns: repeat(5, minmax(0, 1fr)) 380px; }
.det { background: var(--surface); border: 1px solid var(--line); border-radius: var(--r-4); padding: 14px 16px; display: flex; flex-direction: column; gap: 12px; min-width: 0; overflow: hidden; }
.det h2 { margin: 0; font-size: 15px; line-height: 1.3; }
.det p { margin: 0; color: var(--muted); font-size: 12px; line-height: 1.45; }
.crit { display: grid; gap: 6px; font-size: 12px; }
.crit div { display: flex; gap: 8px; align-items: center; }
.facts { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
.facts div { background: var(--card); border-radius: var(--r-2); padding: 8px 10px; display: grid; gap: 3px; }
.facts small { color: var(--dim); font-size: 11px; } .facts b { font-size: 12.5px; }
`;

const page = ({ file, variant, c, open, body, grid = open ? "withpanel" : "full", toast = "" }) => writeFileSync(new URL(file, import.meta.url), `<!doctype html><html lang="id"><head><meta charset="utf-8"><link rel="stylesheet" href="atomic.css"><link rel="stylesheet" href="orch.css">
<style>${css}</style></head>
<body data-active="kanban" data-noside="1" data-variant="${variant}" data-tabs="Pipeline,Orkestrasi">
<template id="page">
  <div class="p-head"><h1>OfficeHub</h1><small>14 issue · mengikuti pengaturan Orkestrasi agen</small><div class="sp"></div><span class="a-btn">Buka Spec</span></div>
  ${steps}
  ${toolbar(c, open)}
  <div class="lanes ${grid}">
    ${body}
  </div>
  ${toast}
</template>
<script src="shell.js"></script>
</body></html>
`);

// 03 · semi-automatic, panel hidden: the agent reported and the card waits for the owner.
page({
  file: "03-kanban-semi-otomatis.html",
  variant: "Orkestrasi · 3 — Kanban semi-otomatis, panel tersembunyi",
  c: chip("busy", "Semi-otomatis", "2 jalan · 1 menunggu kamu", "Jeda"),
  open: false,
  body: lanes(
    lane("", "Backlog", 3, backlog),
    lane("busy", "Dikerjakan", 2, working),
    lane("violet", "Review", 1, card("P0", "ISS-004", "Kerangka layout aplikasi", meta(`<span class="a-pill violet">menunggu kamu</span>`))),
    lane("ok", "Selesai", 1, card("P1", "ISS-002", "API pengajuan cuti", meta(tag("backend")), "ghost")),
    lane("err", "Terblokir", 0, ""),
  ),
  toast: `<div class="toast"><span class="a-agent cx">CX</span><span><b>ISS-004 masuk Review.</b> Codex selesai, tes 24/24 lulus. <span style="white-space:nowrap">ISS-009</span> jalan setelah kamu setujui.</span><span class="a-btn sm">Lihat</span></div>`,
});

// 04 · the owner reviews a card: the agent's report, the facts, approve or send back.
page({
  file: "04-kanban-review-kartu.html",
  variant: "Orkestrasi · 4 — Review kartu oleh kamu",
  c: chip("busy", "Semi-otomatis", "2 jalan · 1 menunggu kamu", "Jeda"),
  open: false,
  grid: "drawer",
  body: lanes(
    lane("", "Backlog", 3, backlog),
    lane("busy", "Dikerjakan", 2, working),
    lane("violet", "Review", 1, card("P0", "ISS-004", "Kerangka layout aplikasi", meta(`<span class="a-pill violet">menunggu kamu</span>`), "live")),
    lane("ok", "Selesai", 1, card("P1", "ISS-002", "API pengajuan cuti", meta(tag("backend")), "ghost")),
    lane("err", "Terblokir", 0, ""),
    `<aside class="det">
      <div class="m-row"><span class="a-prio p0">P0</span><span class="a-code">ISS-004</span><span class="a-pill violet">review</span><span style="flex:1"></span><span class="a-btn sm ghost">✕</span></div>
      <h2>Kerangka layout aplikasi</h2>
      <p>Laporan Codex: sidebar, header, dan routing halaman dibuat di src/app/layout. Halaman kosong untuk cuti dan reimburse sudah terdaftar.</p>
      <div class="facts"><div><small>Perubahan</small><b>6 file · +214 −9</b></div><div><small>Tes</small><b style="color:var(--ok)">24 / 24 lulus</b></div><div><small>Branch</small><b>issue/ISS-004</b></div><div><small>Waktu kerja</small><b>18 menit</b></div></div>
      <div class="m-field"><span>Kriteria penerimaan · 3 / 3</span><div class="crit"><div><span class="a-check on">✓</span>Sidebar mengikuti desain kanvas</div><div><span class="a-check on">✓</span>Routing ke semua halaman</div><div><span class="a-check on">✓</span>Layout responsif di 390 px</div></div></div>
      <p>Setelah disetujui: ISS-009 dan ISS-014 jalan otomatis.</p>
      <div class="m-row" style="margin-top:auto"><span class="a-btn">Lihat perubahan</span><span class="a-btn">Minta revisi</span><span class="a-btn ok" style="flex:1">Setujui</span></div>
    </aside>`,
  ),
});

// 05 · dark factory, panel open: the AI reviewer passes or sends back; the owner only sees exceptions.
page({
  file: "05-kanban-dark-factory.html",
  variant: "Orkestrasi · 5 — Dark factory, panel dibuka",
  c: chip("busy", "Dark factory", "2 jalan · 1 butuh kamu", "Jeda"),
  open: true,
  body: lanes(
    lane("", "Backlog", 2, card("P2", "ISS-009", "Inbox approval manager", meta(tag("frontend"), dep("ISS-004"))) + card("P3", "ISS-014", "Mode gelap dashboard", meta(tag("frontend"), dep("ISS-009")))),
    lane("busy", "Dikerjakan", 2, working),
    lane("violet", "Review", 2, card("P0", "ISS-004", "Kerangka layout aplikasi", `<div class="ai-row ok">✓ AI review lolos</div>`) + card("P1", "ISS-006", "Import karyawan dari Excel", `<div class="ai-row warn">2 temuan · revisi 1/2</div>`)),
    lane("ok", "Selesai", 1, card("P1", "ISS-002", "API pengajuan cuti", meta(tag("backend")), "ghost")),
    lane("err", "Terblokir", 1, card("P2", "ISS-011", "Approval finance", meta(`<span class="a-pill err">butuh kamu</span>`), "blocked")),
    `<div class="orch">
      <section class="o-panel"><div class="h">Orkestrasi<span class="sp"></span><span class="a-pill busy">dark factory</span></div><div class="b">
        <div class="stats"><div><span class="a-num">1</span><small>selesai</small></div><div><span class="a-num" style="color:var(--busy)">2</span><small>jalan</small></div><div><span class="a-num" style="color:var(--err)">1</span><small>butuh kamu</small></div></div>
        <div class="m-agent"><span class="a-agent cc">CC</span><b>Claude Code</b>eksekutor</div>
        <div class="m-agent"><span class="a-agent cx">CX</span><b>Codex</b>AI reviewer</div>
        <div class="m-row"><span class="a-btn" style="flex:1">Buka pengaturan</span><span class="a-btn">Jeda</span></div>
      </div></section>
      <section class="o-panel"><div class="h">Rem pengaman</div><div class="b">
        <div class="meter"><span>Kuota Claude Code</span><small>62% · jeda di 85%</small><div class="a-bar"><i style="width:62%"></i></div></div>
        <div class="meter"><span>Terblokir berturut</span><small>1 dari 3</small><div class="a-bar"><i style="width:33%;background:var(--warn)"></i></div></div>
      </div></section>
    </div>`,
  ),
});

// 06 · a card moved to progress with more than one agent and none chosen yet.
page({
  file: "06-kanban-pilih-agen.html",
  variant: "Orkestrasi · 6 — Belum ada agen utama",
  c: chip("", "Orkestrasi belum diatur", "", "Atur"),
  open: false,
  body: lanes(
    lane("", "Backlog", 3, card("P1", "ISS-002", "API pengajuan cuti", meta(tag("backend"), dep("ISS-001"))) + card("P1", "ISS-006", "Import karyawan dari Excel", meta(tag("backend"), dep("ISS-001"))) + card("P2", "ISS-009", "Inbox approval manager", meta(tag("frontend"), dep("ISS-004")))),
    lane("busy", "Dikerjakan", 1, card("P0", "ISS-001", "Siapkan skema data karyawan", meta(tag("backend")), "ghost") + `<div class="ask">
        <b class="h">Siapa yang mengerjakan ISS-001?</b>
        <p>Ada 3 agen terpasang dan belum ada agen utama. Kartu jalan begitu kamu memilih.</p>
        <div class="m-agentpick on"><span class="a-agent cc">CC</span><b>Claude Code</b><small>terpasang</small></div>
        <div class="m-agentpick"><span class="a-agent cx">CX</span><b>Codex</b><small>terpasang</small></div>
        <div class="m-agentpick"><span class="a-agent oc">OC</span><b>OpenCode</b><small>terpasang</small></div>
        <div class="chk"><span class="a-check on">✓</span>Simpan sebagai agen utama</div>
        <div class="m-row"><span class="a-btn ghost">Batal</span><span class="a-btn pri" style="flex:1">Jalankan ISS-001</span></div>
      </div>`, "drop"),
    lane("violet", "Review", 0, ""),
    lane("ok", "Selesai", 0, ""),
    lane("err", "Terblokir", 0, ""),
  ),
});
