// Writes the mockups for QA inside the Pipeline as it is now (P1–P5): the
// Pekerjaan tab's Kanban and Timeline, the Workflow map, Orkestrasi's new QA
// page, and a card's way. After review a card goes to QA (a testing queue,
// an agent with computer use in a Docker VM) or straight to Selesai (docs).
// Usage: node make-flow.mjs, then render with render-mockups.mjs.
import { writeFileSync } from "node:fs";

const ICON = (d, cls = "i") => `<svg class="${cls}" viewBox="0 0 24 24">${d.split("|").map((p) => `<path d="${p}"/>`).join("")}</svg>`;
const I = {
  qa: "M9 3h6|M10 3v6l-5 9a2 2 0 0 0 1.8 3h10.4a2 2 0 0 0 1.8-3l-5-9V3|M7.5 14h9",
  check: "M5 12l5 5 9-10",
  x: "M6 6l12 12|M18 6L6 18",
  back: "M9 14L4 9l5-5|M4 9h11a5 5 0 0 1 0 10h-3",
  play: "M7 4l13 8-13 8z",
  docker: "M3 12h18c0 5-4 8-9 8s-8-3-9-8z|M5 12V9h3v3|M8 12V9h3v3|M11 12V9h3v3|M8 9V6h3v3|M11 9V6h3v3|M14 12V9h3v3",
  arrow: "M5 12h14|M13 6l6 6-6 6",
  eye: "M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z|M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z",
  cursor: "M5 3l14 8-6 2-2 6z",
  down: "M6 9l6 6 6-6",
  caret: "M9 6l6 6-6 6",
};
const RAIL = ["M4 5h16v14H4z|M7 9l3 3-3 3|M12 15h5", "M8 6l-6 6 6 6|M16 6l6 6-6 6", "M3 4h6v5H3z|M15 15h6v5h-6z|M6 9v6h9", "M4 4h16v16H4z|M4 9h16|M9 9v11", "M6 3h9l4 4v14H6z|M14 3v5h5|M9 12h7|M9 16h7", "M4 5h5v5H4z|M15 14h5v5h-5z|M6.5 10v6.5H15|M11 5h9|M17 2l3 3-3 3", "M12 3v4|M12 17v4|M3 12h4|M17 12h4|M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z", "M12 3l9 9-9 9-9-9z|M12 8v5|M12 13l3 3", I.qa, "M12 8V4H8|M4 8h16v12H4z|M9 13h.01|M15 13h.01"];
const agent = (a) => `<span class="a-agent ${a}">${a.toUpperCase()}</span>`;
const rail = (on) => `<nav class="rail">${RAIL.map((d, i) => `<div class="ri${i === on ? " on" : ""}">${ICON(d)}</div>`).join("")}<div class="fill"></div></nav>`;
const status = `<footer class="t-status">${agent("cc")}<span>78% 5j</span>${agent("cx")}<span>31% 5j</span><span>4 sesi jalan · 1 bekerja</span><span class="dk">${ICON(I.docker)}1 VM QA jalan · 2 antre</span><span class="fill"></span></footer>`;
const viewTabs = (on) => `<div class="tabs now-tabs"><div class="tab">${agent("cc")}<span>Kalender cuti tim</span></div><div class="tab">${agent("cx")}<span>Notifikasi cuti</span></div><div class="tab v${on === "Pipeline" ? " on" : ""}"><span>Pipeline</span>${on === "Pipeline" ? `<span class="tx">${ICON(I.x)}</span>` : ""}</div><div class="tab v${on === "Orkestrasi" ? " on" : ""}"><span>Orkestrasi</span>${on === "Orkestrasi" ? `<span class="tx">${ICON(I.x)}</span>` : ""}</div>${on === "QA" ? `<div class="tab v on"><span>QA</span><span class="tx">${ICON(I.x)}</span></div>` : ""}<span class="plus">${ICON("M12 5v14|M5 12h14")}</span><span class="fill"></span><span class="more">${ICON("M5 12h.01|M12 12h.01|M19 12h.01")}</span><span class="caps"><span>—</span><span>☐</span><span>✕</span></span></div>`;

// The Pipeline's side: the workspace and its blueprints.
const pipeSide = `<aside class="side">
  <div class="brand"><span class="logo">J</span>Jarwo Terminal</div>
  <div class="vlabel">PIPELINE</div><div class="wsel">my-app${ICON(I.down)}</div>
  <div class="vsec">Blueprint</div>
  <div class="vrow on">OfficeHub</div><div class="vrow">Daftar Tugas Harian</div>
</aside>`;
const orchSide = `<aside class="side">
  <div class="brand"><span class="logo">J</span>Jarwo Terminal</div>
  <div class="vlabel">ORKESTRASI AGEN</div><div class="wsel">my-app${ICON(I.down)}</div>
  <div class="vsec">Pengaturan</div>
  <div class="vrow">Eksekusi issue</div><div class="vrow on">QA · computer use<em>baru</em></div><div class="vrow">Reviewer blueprint</div><div class="vrow">Issue generator</div>
  <div class="vsec">Dipakai oleh pipeline</div>
  <div class="vrow sp">OfficeHub<span>8 issue</span></div><div class="vrow sp">Daftar Tugas Harian<span>belum ada issue</span></div>
</aside>`;

const page = (file, variant, railOn, side, tab, center) => writeFileSync(new URL(file, import.meta.url), `<!doctype html><html lang="id"><head><meta charset="utf-8"><link rel="stylesheet" href="atomic.css"><link rel="stylesheet" href="look.css"><link rel="stylesheet" href="qa.css"><link rel="stylesheet" href="flow.css"><link rel="stylesheet" href="pipeline.css"></head>
<body>
<div class="win">
  ${rail(railOn)}
  ${side}
  <main class="t-page"><div class="col" style="flex:1">${viewTabs(tab)}${center}</div></main>
  ${status}
</div>
<div class="ribbon">${variant.split("·")[0].trim()}<b>${variant.split("·")[1].trim()}</b></div>
</body></html>
`);

// The Pipeline page's head: "Pipeline", the blueprint, its three tabs.
const head = (tab) => `<div class="ph"><small>Pipeline</small><b>OfficeHub</b><div class="ptabs">${["Spec & Review", "Pekerjaan", "Workflow"].map((t) => `<span class="${t === tab ? "on" : ""}">${t.replace("&", "&amp;")}</span>`).join("")}</div></div>`;
const toolbar = (view) => `<div class="tbar"><span class="vseg">${["Kanban", "Tabel", "Timeline"].map((v) => `<span class="${v === view ? "on" : ""}">${v}</span>`).join("")}</span><span class="fin">Cari judul atau kode</span><span class="fsel">Semua penanggung jawab${ICON(I.down)}</span><span class="fsel">Semua prioritas${ICON(I.down)}</span><span class="fill"></span><span class="qchip">${ICON(I.qa)}QA: 1 dites · 2 antre</span><span class="gbtn">Tugas baru</span></div>`;

// Kanban cards (the board's own look: priority, code, title, labels, the agent).
const card = (prio, id, title, tags, extra = "", cls = "") => `<div class="kc ${cls}"><div class="kc-h"><span class="pr ${prio.toLowerCase()}">${prio}</span><span class="id">${id}</span></div><b>${title}</b><div class="tags">${tags.map((t) => `<span>${t}</span>`).join("")}</div>${extra}</div>`;
const col = (dot, name, n, cards, cls = "") => `<div class="kcol ${cls}"><div class="kcol-h"><span class="dot ${dot}"></span><b>${name}</b><span class="n">${n}</span>${cls === "qa" ? `<span class="cu">${ICON(I.cursor)}VM</span>` : ""}</div>${cards || `<p class="empty">Belum ada tugas</p>`}</div>`;
const who = (a, text) => `<div class="who">${agent(a)}<small>${text}</small></div>`;
const thumb = `<div class="thumb"><div class="tb-chrome"><i></i><i></i><i></i></div><div class="tb-page"><b></b><span></span><span></span><span class="hot"></span></div><span class="tb-live">● LIVE</span><span class="tb-cur">${ICON(I.cursor)}</span></div>`;
const qitem = (n, prio, id, title, when) => `<div class="qi"><span class="qn">${n}</span><div><div class="kc-h"><span class="pr ${prio.toLowerCase()}">${prio}</span><span class="id">${id}</span></div><b>${title}</b><small>${when}</small></div></div>`;
const board = () => `<div class="kb">
    ${col("", "Backlog", 1, card("P2", "ISS-006", "Ekspor laporan cuti ke Excel", ["backend"], `<small class="meta">↳ ISS-004</small>`))}
    ${col("busy", "Dikerjakan", 1, card("P1", "ISS-004", "Kalender cuti tim", ["frontend"], `<div class="back">${ICON(I.back)}<span>QA gagal: tanggal merah tidak muncul</span></div>${who("cc", "percobaan 2")}`, "warn-b"))}
    ${col("violet", "Tinjau", 1, card("P1", "ISS-005", "Notifikasi persetujuan cuti", ["backend"], who("cx", "AI reviewer")))}
    ${col("qa", "QA", 3, card("P0", "ISS-003", "Form pengajuan cuti", ["frontend"], `${thumb}<div class="prog"><span>Dites · 3 dari 5 kasus</span><i><b style="width:60%"></b></i></div>`, "live") + `<div class="queue-h">${ICON(I.docker)}<b>Antrean testing</b></div>` + qitem(1, "P1", "ISS-007", "Riwayat cuti karyawan", "masuk 2m lalu") + qitem(2, "P2", "ISS-009", "Filter cuti per divisi", "masuk baru saja"), "qa")}
    ${col("ok", "Selesai", 3, card("P1", "ISS-008", "Panduan pengajuan cuti", ["docs"], `<div class="pass none">${ICON(I.arrow)}tanpa QA · hanya docs</div>`) + card("P0", "ISS-001", "Skema data karyawan", ["db"], `<div class="pass none">${ICON(I.arrow)}tanpa QA · tidak ada UI</div>`) + card("P1", "ISS-002", "API pengajuan cuti", ["backend"], `<div class="pass">${ICON(I.check)}QA 4/4 · rekaman</div>`))}
    ${col("err", "Terblokir", 0, "")}
  </div>`;

// P1 · Pekerjaan › Kanban: a QA column between Tinjau and Selesai, with the testing queue.
page("05-kanban-kolom-qa.html", "Pipeline · P1 — Pekerjaan › Kanban: kolom QA", 5, pipeSide, "Pipeline", `<div class="pp">${head("Pekerjaan")}<div class="pbody">${toolbar("Kanban")}${board()}</div></div>`);

// P2 · Pekerjaan › Timeline (as it is: issue, status, working hours), each bar split into its stages.
const HOURS = 8;
const at = (h) => (h / HOURS) * 100;
const seg = (from, to, kind, label = "", a = "") => `<span class="seg ${kind}" style="left:${at(from)}%;width:${at(to) - at(from)}%">${a ? agent(a) : ""}${label ? `<em>${label}</em>` : ""}</span>`;
const st = (tone, text) => `<span class="stt ${tone}"><i></i>${text}</span>`;
const trow = (id, title, status, segs) => `<div class="trow"><div class="tc1"><span class="id">${id}</span><b>${title}</b></div><div class="tc2">${status}</div><div class="tc3">${segs}</div></div>`;
page("06-timeline.html", "Pipeline · P2 — Pekerjaan › Timeline dengan tahap QA", 5, pipeSide, "Pipeline", `<div class="pp">${head("Pekerjaan")}<div class="pbody">${toolbar("Timeline")}
  <div class="tl">
    <div class="tl-note">Perkiraan dari dependensi · 1 hari = 8 jam · QA dihitung dari antrean VM</div>
    <div class="trow h"><div class="tc1">Issue</div><div class="tc2">Status</div><div class="tc3"><span class="jk">Jam kerja</span>${Array.from({ length: HOURS + 1 }, (_, i) => `<span class="tk" style="left:${(i / HOURS) * 100}%">${i}</span>`).join("")}</div></div>
    <div class="tl-body">
      ${trow("ISS-001", "Skema data karyawan", st("ok", "Selesai"), seg(0, 1, "work", "", "cc") + seg(1, 1.3, "rv") + `<span class="skip" style="left:${at(1.3)}%">tanpa QA</span>`)}
      ${trow("ISS-002", "API pengajuan cuti", st("ok", "Selesai"), seg(1.3, 2.6, "work", "", "cc") + seg(2.6, 2.9, "rv") + seg(2.9, 3.4, "qa", "4/4"))}
      ${trow("ISS-008", "Panduan pengajuan cuti", st("ok", "Selesai"), seg(1.5, 2, "work", "", "cx") + seg(2, 2.2, "rv") + `<span class="skip" style="left:${at(2.2)}%">tanpa QA · docs</span>`)}
      ${trow("ISS-003", "Form pengajuan cuti", st("qa", "QA · 3/5"), seg(1, 2.6, "work", "", "cc") + seg(2.6, 3, "rv") + seg(3, 4.6, "qa live", "dites") + seg(4.6, 5.1, "qa plan"))}
      ${trow("ISS-004", "Kalender cuti tim", st("busy", "Dikerjakan · ke-2"), seg(1.2, 2.3, "work", "", "cc") + seg(2.3, 2.6, "rv") + seg(2.6, 3, "qa fail", "gagal") + seg(3, 4.6, "work now", "perbaikan", "cc") + seg(4.6, 5.8, "plan", "tinjau · QA"))}
      ${trow("ISS-005", "Notifikasi persetujuan cuti", st("violet", "Tinjau"), seg(2.2, 4, "work", "", "cx") + seg(4, 4.6, "rv now", "AI review") + seg(4.6, 4.9, "plan"))}
      ${trow("ISS-007", "Riwayat cuti karyawan", st("queue", "Antrean QA #1"), seg(1.8, 3.6, "work", "", "oc") + seg(3.6, 4, "rv") + seg(4, 5.1, "queue", "antre") + seg(5.1, 5.7, "qa plan"))}
      ${trow("ISS-006", "Ekspor laporan cuti ke Excel", st("", "Backlog"), seg(5.8, 7.6, "plan", "menunggu ISS-004"))}
      <span class="tl-now" style="left:calc(440px + (100% - 452px) * ${at(4.6) / 100})"><b>sekarang</b></span>
    </div>
    <div class="tl-legend"><span><i class="work"></i>Dikerjakan</span><span><i class="rv"></i>Tinjau</span><span><i class="qa"></i>QA</span><span><i class="fail"></i>QA gagal</span><span><i class="queue"></i>Antrean QA</span><span><i class="plan"></i>Perkiraan</span></div>
  </div></div></div>`);

// P3 · Workflow: the map gets a QA node between Review kode and Selesai.
const node = (st2, title, sub, on = false) => `<div class="wn ${st2}${on ? " on" : ""}"><span class="wd">${st2 === "done" ? ICON(I.check) : st2 === "active" ? ICON(I.play) : ""}</span><div><b>${title}</b><small>${sub}</small></div></div>`;
const act = (time, text, tone = "") => `<div class="wact ${tone}"><span class="t">${time}</span><span>${text}</span></div>`;
page("07-workflow-qa.html", "Pipeline · P3 — Workflow: node QA", 5, pipeSide, "Pipeline", `<div class="pp">${head("Workflow")}<div class="pbody wf">
  <div class="wf-h"><div><b class="big">Eksekusi berjalan</b><small>3/8 issue selesai · 1 di QA · 2 antre</small></div><span class="fill"></span><span class="gbtn d">Pengaturan</span><span class="gbtn">Jeda eksekusi</span></div>
  <div class="wf-grid">
    <div class="card map">
      <div class="card-h"><b>Alur pengerjaan</b></div><small class="muted">Pilih node untuk melihat detail.</small>
      <div class="wmap">${node("done", "Blueprint", "disetujui")}${node("done", "Issue Generator", "8 issue")}<div class="wtasks"><span class="ts busy">2 dikerjakan</span><span class="ts">1 backlog</span></div>${node("active", "Review kode", "1 ditinjau")}${node("active", "QA", "1 dites · 2 antre", true)}${node("", "Selesai", "3 issue")}</div>
      <small class="muted">Setelah review, kartu yang mengubah UI masuk QA; docs dan skema langsung Selesai.</small>
    </div>
    <div class="card dn">
      <small class="muted">Detail node</small><b class="t">QA · computer use</b><span class="stt qa"><i></i>berjalan</span>
      <div class="kv"><span>Dites sekarang</span><b>ISS-003 · 3/5</b></div>
      <div class="kv"><span>Antrean</span><b>ISS-007, ISS-009</b></div>
      <div class="kv"><span>Penguji</span><b>${agent("cc")}Claude</b></div>
      <div class="kv"><span>VM</span><b>qa-run-21 · 1/1</b></div>
      <div class="dn-acts"><span class="gbtn">${ICON(I.eye)}Tonton live</span><span class="gbtn d">Aturan QA</span></div>
    </div>
  </div>
  <div class="wf-act"><div class="wa-h"><div><b class="mid">Aktivitas</b><small class="muted">Perubahan terbaru dalam workflow</small></div><span class="fill"></span><span class="fsel">Semua issue${ICON(I.down)}</span></div>
    ${act("13.36", "ISS-003 dites di qa-run-21 · kasus 4 dari 5", "qa")}
    ${act("13.20", "ISS-007 lulus review → antrean QA #1 · ISS-008 hanya docs → Selesai tanpa QA")}
    ${act("12.58", "ISS-004 gagal QA: tanggal merah tidak muncul → kembali ke Claude (percobaan 2)", "fail")}
  </div></div></div>`);

// P4 · Orkestrasi › QA (its own page beside Eksekusi issue).
const radio = (on, label, note) => `<div class="rd${on ? " on" : ""}"><span class="a-radio${on ? " on" : ""}"></span><div><b>${label}</b>${note ? `<small>${note}</small>` : ""}</div></div>`;
const lan = (title, value, open = false, body = "") => `<div class="lan${open ? " open" : ""}"><div class="ln-h">${ICON(open ? I.down : I.caret)}<b>${title}</b><span class="fill"></span><small>${value}</small></div>${open ? `<div class="ln-b">${body}</div>` : ""}</div>`;
page("08-orkestrasi-qa.html", "Pipeline · P4 — Orkestrasi › QA", 6, orchSide, "Orkestrasi", `<div class="orch2">
  <div class="oh"><b>QA · computer use</b><small>Kartu yang lulus review diuji agen di VM Docker sebelum Selesai</small></div>
  <div class="o-grid">
    <div class="card">
      <div class="card-h"><b>Alur kartu</b></div>
      <div class="chips"><span>Backlog</span>${ICON(I.arrow)}<span class="b">Dikerjakan · agen</span>${ICON(I.arrow)}<span class="b">Review · kamu</span>${ICON(I.arrow)}<span class="q">${ICON(I.qa)}QA · agen di VM</span>${ICON(I.arrow)}<span>Selesai</span></div>
      <small class="muted">QA hanya untuk kartu yang perlu dites; yang lain langsung Selesai setelah review.</small>
    </div>
    <div class="card">
      <div class="card-h"><b>Penguji</b></div>
      <div class="kv"><span>Agen</span><b>${agent("cc")}Claude Code · computer use</b></div>
      <div class="kv"><span>VM bersamaan</span><b class="segs"><i class="on">1</i><i>2</i><i>3</i></b></div>
      <div class="kv"><span>Image</span><b><code>jarwo/qa-desktop:24.04</code></b></div>
      <div class="kv"><span>Ukuran tiap VM</span><b>4 GB RAM · 2 CPU · 10 GB disk</b></div>
      <div class="kv"><span>Terpisah dari host</span><b class="okt">tanpa akses file &amp; akun PC</b></div>
    </div>
  </div>
  <div class="card lans">
    <div class="card-h"><b>Lanjutan</b><span class="fill"></span><small class="muted">bawaan mode semi-otomatis</small></div>
    ${lan("Masuk QA atau langsung Selesai", "otomatis dari perubahan", true, `${radio(true, "Otomatis dari file yang diubah", "disarankan")}
      <div class="rules">
        <div class="rl"><span class="ext">*.md · docs/ · komentar</span>${ICON(I.arrow)}<span class="to done">Selesai</span></div>
        <div class="rl"><span class="ext">UI: pages/ · components/ · *.css</span>${ICON(I.arrow)}<span class="to qa">QA</span></div>
        <div class="rl"><span class="ext">API yang dipakai alur Spec</span>${ICON(I.arrow)}<span class="to qa">QA</span></div>
        <div class="rl"><span class="ext">lainnya (skema, skrip, config)</span>${ICON(I.arrow)}<span class="to done">Selesai</span></div>
      </div>
      <small class="muted">Label menang: <code>perlu-qa</code> selalu dites, <code>tanpa-qa</code> selalu Selesai.</small>
      <div class="rd-row">${radio(false, "Semua kartu masuk QA", "")}${radio(false, "Pilih per kartu saat review", "")}</div>`)}
    ${lan("Antrean testing", "prioritas, lalu waktu masuk")}
    ${lan("Kasus uji", "kriteria penerimaan + alur Spec")}
    ${lan("Kalau gagal", "kembali ke pekerja dengan rekaman · maks 2×")}
    ${lan("Kalau lulus", "langsung Selesai · rekaman 14 hari")}
  </div>
</div>`);

// P5 · A card's way, in the card drawer over the board.
const fnode = (st3, name, whoText, note) => `<div class="fn ${st3}"><span class="fdot">${st3 === "done" ? ICON(I.check) : st3 === "now" ? `<span class="spin"></span>` : ""}</span><div><b>${name}</b><small>${whoText}</small>${note ? `<p>${note}</p>` : ""}</div></div>`;
const crow = (st4, text, from) => `<div class="cr ${st4}">${st4 === "ok" ? ICON(I.check) : st4 === "run" ? `<span class="spin"></span>` : `<span class="o"></span>`}<span>${text}</span><small>${from}</small></div>`;
page("09-kartu-alur.html", "Pipeline · P5 — detail kartu: alur sampai QA", 5, pipeSide, "Pipeline", `<div class="pp">${head("Pekerjaan")}<div class="pbody">${toolbar("Kanban")}${board()}</div>
  <div class="drawer">
    <div class="dr-h"><span class="pr p0">P0</span><span class="id">ISS-003</span><b>Form pengajuan cuti</b><span class="fill"></span>${ICON(I.x)}</div>
    <div class="track">
      ${fnode("done", "Dikerjakan", `${agent("cc")} Claude Code · 34 mnt`, "")}
      ${fnode("done", "Review", `${agent("cx")} AI reviewer · setuju`, "")}
      ${fnode("done", "Rute → QA", "otomatis", "Mengubah 4 file UI (src/pages/leave/*).")}
      ${fnode("now", "QA", `${agent("cc")} Claude · qa-run-21`, "")}
      ${fnode("", "Selesai", "bila semua kasus lulus", "")}
    </div>
    <div class="mini-live">${thumb}<div class="ml-h"><span class="a-pill live">● LIVE</span><span class="a-pill rec">REC 01:48</span><span class="fill"></span><span class="gbtn">${ICON(I.eye)}Tonton</span></div></div>
    <div class="a-label">Kasus uji · dari kriteria penerimaan</div>
    ${crow("ok", "Tanggal selesai sebelum mulai ditolak", "kriteria 1")}
    ${crow("ok", "Saldo cuti berkurang", "kriteria 2")}
    ${crow("ok", "Lampiran wajib untuk cuti sakit", "kriteria 3")}
    ${crow("run", "Atasan menerima notifikasi", "kriteria 4")}
    ${crow("todo", "Tampil di riwayat", "alur Spec")}
  </div></div>`);

// P6 · QA playground: one VM on demand, one thing at a time; its size is set here (Docker, apart from the host).
const opt = (label, values, on) => `<div class="vmopt"><span>${label}</span><div class="segs">${values.map((v) => `<i class="${v === on ? "on" : ""}">${v}</i>`).join("")}</div></div>`;
const meter = (label, used, total, pct, tone = "") => `<div class="meter"><div class="mt-h"><span>${label}</span><b>${used} <small>/ ${total}</small></b></div><i><b class="${tone}" style="width:${pct}%"></b></i></div>`;
page("10-playground.html", "QA · P6 — playground: satu VM, coba satu per satu", 8, `<aside class="side">
  <div class="brand"><span class="logo">J</span>Jarwo Terminal</div>
  <div class="vlabel">QA</div><div class="wsel">my-app${ICON(I.down)}</div>
  <div class="vsec">Playground</div>
  <div class="vrow on">${ICON(I.qa)}Playground<em>VM jalan</em></div>
  <div class="vsec">Rencana uji</div>
  <div class="vrow">Checkout · 8 kasus</div><div class="vrow">Login &amp; akun · 5 kasus</div>
  <div class="vsec">Run</div>
  <div class="vrow sp">#21 · ISS-003<span>3/5</span></div><div class="vrow sp">#20 · ISS-004<span>gagal</span></div>
</aside>`, "QA", `<div class="pg">
  <div class="pg-h"><div><b>Playground</b><small>Satu VM untuk mencoba sendiri atau menyuruh agen, satu kasus satu waktu · tidak masuk antrean Pipeline</small></div><span class="fill"></span><span class="a-pill live">● LIVE</span><span class="a-pill rec">REC 00:42</span><span class="gbtn d">Reset VM</span><span class="gbtn d">Matikan</span></div>
  <div class="pg-b">
    <div class="pg-screen">
      <div class="vm pg-vm"><div class="vm-chrome"><span class="dots"><i></i><i></i><i></i></span><span class="url">localhost:3000/cuti/ajukan</span></div>
        <div class="vm-page"><div class="shop-h"><b>OfficeHub</b><span>Rina · Karyawan</span></div>
          <div class="pg-form"><h4>Ajukan cuti</h4><label>Jenis<span class="inp sel">Cuti tahunan</span></label><div class="two"><label>Mulai<span class="inp">12 Des 2026</span></label><label>Selesai<span class="inp focus">10 Des 2026<i class="caret"></i></span></label></div><p class="err">Tanggal selesai harus setelah tanggal mulai.</p><span class="pay">Kirim pengajuan</span></div>
        </div>
      </div>
      <div class="pg-ask">
        <div class="pg-hist">
          <div class="ph-row">${agent("cc")}<span>Mengisi tanggal selesai sebelum tanggal mulai… <b class="okt">ditolak dengan pesan yang benar ✓</b></span></div>
        </div>
        <div class="pg-in"><span class="ph">Suruh agen coba satu hal… (mis. "ajukan cuti sakit tanpa lampiran")</span><span class="pg-mode"><i class="on">Agen</i><i>Aku pegang</i></span><span class="send">${ICON(I.play)}</span></div>
      </div>
    </div>
    <div class="pg-side">
      <div class="card">
        <div class="card-h">${ICON(I.docker)}<b>VM playground</b><span class="a-pill ok">jalan</span></div>
        ${opt("RAM", ["2 GB", "4 GB", "8 GB", "16 GB"], "4 GB")}
        ${opt("CPU", ["1", "2", "4"], "2")}
        ${opt("Disk", ["10 GB", "20 GB", "40 GB"], "10 GB")}
        ${opt("Layar", ["1280×800", "1440×900", "390×844"], "1280×800")}
        <small class="muted">Berubah setelah Reset VM. Batas PC ini: 32 GB RAM, 12 CPU.</small>
      </div>
      <div class="card">
        <div class="card-h"><b>Pemakaian</b><small class="muted">qa-playground</small></div>
        ${meter("RAM", "2,1 GB", "4 GB", 52)}
        ${meter("CPU", "38%", "2 CPU", 38)}
        ${meter("Disk", "3,4 GB", "10 GB", 34)}
      </div>
      <div class="card iso">
        <div class="card-h">${ICON(I.check)}<b>Terpisah dari PC kamu</b></div>
        <small>Container Docker sendiri dengan user <code>qa</code>. Tidak ada folder PC yang dipasang, tidak ada akun atau kunci; app dibuka lewat <code>host.docker.internal:3000</code> saja.</small>
      </div>
    </div>
  </div></div>`);

// P7 · Orkestrasi › Eksekusi issue: each queue runs with its own limit (3 by default, raised per queue) and its own agent.
const execSide = orchSide.replace('<div class="vrow">Eksekusi issue</div><div class="vrow on">QA · computer use<em>baru</em></div>', '<div class="vrow on">Eksekusi issue</div><div class="vrow">QA · computer use</div>');
const step = (n, def = 3) => `<span class="qstp"><i>−</i><b>${n}</b><i>+</i></span><small class="muted">${n === def ? "bawaan" : `bawaan ${def}`}</small>`;
const slots = (run, max) => `<span class="slots">${Array.from({ length: max }, (_, i) => `<i class="${i < run ? "on" : ""}"></i>`).join("")}</span>`;
const queue = (dot, name, sub, run, max, wait, a, agentName, extra = "") => `<div class="qrow">
  <div class="q1"><span class="qdot ${dot}"></span><div><b>${name}</b><small>${sub}</small></div></div>
  <div class="q2">${slots(run, max)}<small><b>${run}/${max}</b> jalan · ${wait} antre</small></div>
  <div class="q3">${step(max)}</div>
  <div class="q4"><span class="asel">${agent(a)}${agentName}${ICON(I.down)}</span>${extra}</div>
</div>`;
page("11-antrean-paralel.html", "Pipeline · P7 — Orkestrasi › paralel per antrean", 6, execSide, "Orkestrasi", `<div class="orch2">
  <div class="oh"><b>Eksekusi issue</b><small>Semua blueprint di workspace ini mengikuti setelan ini</small></div>
  <div class="card qcard">
    <div class="card-h"><b>Antrean jalan</b><small class="muted">tiap antrean punya batas paralel dan agennya sendiri</small><span class="fill"></span><span class="a-pill ok">5 sesi jalan · 9 antre</span></div>
    <div class="qhead"><span>Antrean</span><span>Sekarang</span><span>Paralel maks</span><span>Agen</span></div>
    ${queue("busy", "Dikerjakan", "kartu dari Backlog, sesuai dependensi", 3, 3, 6, "cx", "Codex", `<small class="muted">+ 2 aturan per label</small>`)}
    ${queue("review", "Review oleh agen", "sebelum kamu menyetujui", 1, 3, 1, "cc", "Claude Code")}
    ${queue("qa", "QA · VM Docker", "kartu yang perlu dites", 1, 2, 2, "cc", "Claude Code · computer use", `<small class="muted">4 GB tiap VM</small>`)}
    <div class="qfoot">${ICON(I.check)}<span>Kartu menunggu di antreannya sampai ada slot kosong; urutan: prioritas, lalu waktu masuk.</span></div>
  </div>
  <div class="o-grid">
    <div class="card">
      <div class="card-h"><b>Batas mesin</b><small class="muted">menjaga PC tetap ringan</small></div>
      <div class="kv"><span>Sesi agen sekaligus (semua antrean)</span><b class="stpw">${step(8, 8)}</b></div>
      <div class="kv"><span>RAM untuk VM QA</span><b>8 GB dari 32 GB</b></div>
      <small class="muted">Menaikkan paralel di atas batas ini ditahan: kartu tetap antre.</small>
    </div>
    <div class="card">
      <div class="card-h"><b>Saat dinaikkan</b></div>
      <div class="raise"><span class="qstp sm"><i>−</i><b>5</b><i>+</i></span><div><b>Dikerjakan 3 → 5</b><small>2 kartu berikut di Backlog langsung mulai · pemakaian kuota Codex naik ±2×</small></div></div>
      <small class="muted">Berlaku seketika; menurunkan tidak menghentikan sesi yang sedang jalan.</small>
    </div>
  </div>
</div>`);
