// Mockup: diagram, PRD and design shown in Chat as pictures (PNG cards), without
// opening the Diagram or Spec page. Helpers copied from mockup-workspaces-chat.
// Usage: node make.mjs && node render.mjs
import { writeFileSync } from "node:fs";

const ICON = (d, cls = "i") => `<svg class="${cls}" viewBox="0 0 24 24">${d.split("|").map((p) => `<path d="${p}"/>`).join("")}</svg>`;
const I = {
  branch: "M6 3v12|M18 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6z|M6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6z|M18 9a9 9 0 0 1-9 9",
  folder: "M3 6h6l2 2h10v11H3z",
  layers: "M12 3l9 5-9 5-9-5z|M3 13l9 5 9-5",
  check: "M5 12l5 5 9-10",
  file: "M6 3h9l4 4v14H6z|M14 3v5h5",
  term: "M4 5h16v14H4z|M7 9l3 3-3 3|M12 15h5",
  search: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14z|M20 20l-3.5-3.5",
  edit: "M4 20h4L19 9l-4-4L4 16z",
  eye: "M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z|M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z",
  bot: "M12 8V4H8|M4 8h16v12H4z|M9 13h.01|M15 13h.01",
  merge: "M6 3v18|M6 9a9 9 0 0 0 9 9h3|M18 15l3 3-3 3",
  pr: "M6 3v12|M6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6z|M18 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6z|M18 15V8a3 3 0 0 0-3-3h-4|M13 2l-2 3 2 3",
  trash: "M4 7h16|M9 7V4h6v3|M6 7l1 13h10l1-13",
  clip: "M21 11l-9 9a5 5 0 0 1-7-7l9-9a3.5 3.5 0 0 1 5 5l-9 9a2 2 0 0 1-3-3l8-8",
  side: "M4 4h16v16H4z|M15 4v16",
  up: "M12 19V5|M6 11l6-6 6 6",
  warn: "M12 3l10 18H2z|M12 10v5|M12 18h.01",
  play: "M7 4l13 8-13 8z",
};
const RAIL = ["M4 5h16v14H4z|M7 9l3 3-3 3|M12 15h5", "M8 6l-6 6 6 6|M16 6l6 6-6 6", "M3 4h6v5H3z|M15 15h6v5h-6z|M6 9v6h9", "M4 4h16v16H4z|M4 9h16|M9 9v11", "M6 3h9l4 4v14H6z|M14 3v5h5|M9 12h7|M9 16h7", "M4 6h4v4H4z|M10 8h4|M16 6h4v4h-4z|M18 10v4|M16 14h4v4h-4z|M14 16h-4|M4 14h4v4H4z", "M4 4h4v16H4z|M10 4h4v10h-4z|M16 4h4v7h-4z", "M12 8V4H8|M4 8h16v12H4z|M9 13h.01|M15 13h.01", "M4 19h16|M7 16v-5|M12 16V7|M17 16v-8"];
const agent = (a) => `<span class="a-agent ${a}">${a.toUpperCase()}</span>`;
const rail = `<nav class="rail">${RAIL.map((d, i) => `<div class="ri${i === 0 ? " on" : ""}">${ICON(d)}</div>`).join("")}<div class="fill"></div></nav>`;
const status = (extra = "") => `<footer class="t-status">${agent("cc")}<span>78% 5j</span>${agent("cx")}<span>31% 5j</span><span>3 sesi jalan · 3 worktree</span><span class="fill"></span>${extra}</footer>`;

// ── Sidebar: workspaces with their worktrees, then the sessions ─────────────
const wt = (name, a, stat, on = false, tone = "") => `<div class="wt${on ? " on" : ""}">${ICON(I.branch)}<span class="nm">${name}</span>${a ? agent(a) : ""}<span class="st ${tone}">${stat}</span></div>`;
const sess = (a, t, ws, br, st, tone, ago, on = false, iso = false) => `<div class="sess${on ? " on" : ""}"><div class="sess-t"><span class="a-dot ${tone}"></span><b>${t}</b><small>${ago}</small></div><div class="sess-w"><span class="ws">${ws}</span>${iso ? `<span class="iso">${ICON(I.branch)}${br}</span>` : `<span>${br}</span>`}</div><div class="sess-s ${tone}">${st}</div><div>${agent(a)}</div></div>`;
const side = (focus = "rb", sessions = true) => `<aside class="side">
  <div class="brand"><span class="logo">J</span>Jarwo Terminal</div>
  <div class="m-sidebtn">＋ Sesi baru<span class="r"><span class="a-kbd">Ctrl T</span></span></div>
  <div class="sec a-label">Workspace</div>
  <div class="ws-row"><span class="a-dot ok"></span><b>my-app</b><span class="br">main</span></div>
  ${wt("backup-checksum", "cc", "+24", focus === "dl", "busy")}
  ${wt("rapikan-batch", "cx", "+182", focus === "rb", "warn")}
  ${wt("review-relay", "oc", "selesai", focus === "hr", "ok")}
  <div class="ws-row"><span class="a-dot"></span><b>jarwo-mobile</b><span class="br">main</span></div>
  ${sessions ? `<div class="sec a-label">Sesi · 3 jalan</div>
  ${sess("cc", "Native dlmodule", "my-app", "backup-checksum", "bekerja · Edit backup.rs", "busy", "2m", focus === "dl", true)}
  ${sess("cx", "Rapikan batch", "my-app", "rapikan-batch", "minta izin · cargo test", "warn", "5m", focus === "rb", true)}
  ${sess("oc", "Review hook relay", "my-app", "review-relay", "selesai · siap digabung", "ok", "18m", focus === "hr", true)}` : ""}
</aside>`;

const page = (file, variant, center, sideHtml = side()) => writeFileSync(new URL(file, import.meta.url), `<!doctype html><html lang="id"><head><meta charset="utf-8"><link rel="stylesheet" href="atomic.css"><link rel="stylesheet" href="look.css"><link rel="stylesheet" href="artefak.css"></head>
<body>
<div class="win">
  ${rail}
  ${sideHtml}
  <main class="t-page${center.includes("data-three") ? " three" : ""}">${center}</main>
  ${status()}
</div>
<div class="ribbon">${variant.split("·")[0].trim()}<b>${variant.split("·")[1].trim()}</b></div>
</body></html>
`);

// ── Terminal panes (for the side-by-side screen) ────────────────────────────
const tab = (a, t, on = false, br = "") => `<div class="tab${on ? " on" : ""}">${agent(a)}<span>${t}</span>${br ? `<span class="tbr">${ICON(I.branch)}${br}</span>` : ""}</div>`;
const strip = (tabs, last = false) => `<div class="tabs">${tabs}<span class="tab plus">+</span><span class="fill"></span><span class="a-seg"><span class="on">Terminal</span><span>Chat</span></span>${last ? `<span class="caps"><span>—</span><span>☐</span><span>✕</span></span>` : ""}</div>`;
const term = (lines) => `<pre class="term">${lines}</pre>`;
// ── Chat ───────────────────────────────────────────────────────────────────
const you = (text, time) => `<div class="msg-you"><div class="bub">${text}</div><small>${time}</small></div>`;
const turn = (a, name, time, body) => `<div class="turn"><div class="who">${agent(a)}<b>${name}</b><small>${time}</small></div><div class="tb">${body}</div></div>`;
const steps = (summary, open = "") => `<div class="steps${open ? " open" : ""}"><div class="sm">${summary}<span class="chev">${open ? "⌃" : "⌄"}</span></div>${open}</div>`;
const st = (icon, verb, target, extra = "") => `<div class="st">${ICON(icon)}<b>${verb}</b><span class="tg">${target}</span>${extra}</div>`;
const chips = (...c) => c.map(([i, t]) => `<span class="sc">${ICON(i)}${t}</span>`).join("");
const look = `<div class="look"><div class="lk-img"><div class="mini"><b>Pilih paket</b><i></i><i></i><u></u></div></div><div><b>${ICON(I.eye)}lihat_halaman</b><small>web/pricing.html · 390px · tema terang</small><span class="src">Jarwo Terminal · MCP</span></div></div>`;
const working = (a, what, sec) => `<div class="working">${agent(a)}<span class="dots"><i></i><i></i><i></i></span><span><b>Sedang bekerja</b> · ${what}</span><small>${sec}</small><span class="a-kbd">Esc</span><small>hentikan</small></div>`;
const composer = (agentName, a, ws, br, extra = "") => `<div class="cmp">${extra}<div class="cmp-in"><span class="ph">Pesan untuk ${agentName}…</span></div><div class="cmp-bar"><span class="ctx">${agent(a)}${agentName}</span><span class="ctx">${ICON(I.branch)}${ws} · ${br}</span><span class="ctx ghost">${ICON(I.clip)}Lampirkan</span><span class="fill"></span><span class="hintk"><span class="a-kbd">/</span> perintah</span><span class="send">${ICON(I.up)}</span></div></div>`;
const chatHead = (a, title, ws, br, state, tone, act) => `<div class="ch-head">${agent(a)}<b>${title}</b><span class="where">${ICON(I.branch)}${ws} · ${br}</span><span class="a-pill ${tone}"><span class="a-dot ${tone}"></span>${state}</span><span class="fill"></span><span class="actbtn${act ? " on" : ""}">${ICON(I.side)}Aktivitas<b>4</b></span></div>`;

// ── New in this mockup: a card for a diagram or a spec document, as a picture ──
I.diagram = "M3 4h6v5H3z|M15 15h6v5h-6z|M6 9v6h9";
I.doc = "M6 3h9l4 4v14H6z|M14 3v5h5|M9 12h7|M9 16h7";
I.open = "M14 4h6v6|M20 4l-9 9|M18 14v6H4V6h6";
I.down = "M12 4v11|M7 10l5 5 5-5|M5 20h14";
I.copy = "M8 8h12v12H8z|M4 16V4h12";
I.x = "M6 6l12 12|M18 6L6 18";
I.zoom = "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14z|M20 20l-3.5-3.5|M8 11h6|M11 8v6";

// The exported PNG of a diagram (drawn here as an SVG so the mockup stays one file).
const flow = (w = 300) => `<svg class="flow" viewBox="0 0 300 330" width="${w}">
  <defs><marker id="ar" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="6" markerHeight="6" orient="auto"><path d="M0 0L8 4L0 8z" fill="#8a94a3"/></marker></defs>
  <g stroke="#8a94a3" stroke-width="1.2" fill="none" marker-end="url(#ar)">
    <path d="M150 34v26"/><path d="M118 84H70v34"/><path d="M182 84h48v34"/><path d="M70 150v20h80v14"/>
    <path d="M118 210H70v32"/><path d="M182 210h48v32"/><path d="M230 274v14h-50v8"/>
  </g>
  <g font-family="Inter,Segoe UI,sans-serif" font-size="10" fill="#e6e9ee" text-anchor="middle">
    <rect x="100" y="8" width="100" height="26" rx="13" fill="#1b1f26" stroke="#5b6573"/><text x="150" y="25">Mulai backup</text>
    <path d="M150 60l32 24-32 24-32-24z" fill="#1b1f26" stroke="#5b6573"/><text x="150" y="88">Ada file?</text>
    <rect x="22" y="120" width="96" height="30" fill="#1b1f26" stroke="#5b6573"/><text x="70" y="139">Hitung md5</text>
    <rect x="182" y="120" width="96" height="30" fill="#1b1f26" stroke="#5b6573"/><text x="230" y="139">Lewati</text>
    <path d="M150 186l32 24-32 24-32-24z" fill="#1b1f26" stroke="#5b6573"/><text x="150" y="214">md5 cocok?</text>
    <rect x="22" y="244" width="96" height="30" fill="#1b1f26" stroke="#5b6573"/><text x="70" y="263">Tulis manifest</text>
    <rect x="182" y="244" width="96" height="30" fill="#1b1f26" stroke="#7fb7e0"/><text x="230" y="263">Catat file rusak</text>
    <rect x="120" y="298" width="110" height="26" fill="#1b1f26" stroke="#7fb7e0"/><text x="175" y="315">Kirim peringatan</text>
    <g font-size="8.5" fill="#8a94a3"><text x="92" y="78">ya</text><text x="208" y="78">tidak</text><text x="92" y="204">ya</text><text x="208" y="204">tidak</text></g>
  </g></svg>`;

// The first page of a spec document, rendered as a picture (a sheet of paper).
const sheet = (title, kind, lines) => `<div class="sheet"><small>${kind}</small><b>${title}</b>${lines.map(([h, t]) => `<em>${h}</em><p>${t}</p>`).join("")}</div>`;
const prd = sheet("Backup dlmodule dengan checksum", "PRD", [
  ["Tujuan", "Setiap file backup bisa dicek utuh tanpa membuka isinya."],
  ["Pengguna", "Admin yang memulihkan data setelah server gagal."],
  ["Fitur", "Manifest md5 per file, jalur file rusak, peringatan ke pemilik."],
  ["Di luar cakupan", "Backup ke cloud dan enkripsi."],
]);
const userFlow = sheet("Alur pengguna", "USER_FLOW", [
  ["1. Mulai", "Admin menjalankan backup dari menu Data."],
  ["2. Cek", "Tiap file dihitung md5 lalu dicocokkan."],
  ["3. Rusak", "File rusak dicatat, admin dapat peringatan."],
]);

// A picture card: a title row (icon, name, what it is), the picture, then the actions.
const card = (icon, name, meta, pics, actions) => `<section class="art">
  <div class="art-h">${ICON(icon)}<b>${name}</b><small>${meta}</small></div>
  <div class="art-pics">${pics}</div>
  <div class="art-f">${actions}</div></section>`;
const pic = (inner, caption) => `<figure class="art-pic"><div class="art-img">${inner}</div><figcaption>${caption}</figcaption></figure>`;
const act = (icon, text, pri = false) => `<span class="art-b${pri ? " pri" : ""}">${ICON(icon)}${text}</span>`;

const diagramCard = card(I.diagram, "Alur backup", "Diagram · 8 bentuk · 7 garis",
  pic(flow(), "alur-backup.diag"),
  `${act(I.open, "Buka di Diagram", true)}${act(I.down, "Simpan PNG")}<small class="art-src">Jarwo Terminal · MCP</small>`);
const specCard = card(I.doc, "Backup dlmodule dengan checksum", "Spec · 2 dokumen · tahap PRD",
  pic(prd, "PRD.md") + pic(userFlow, "USER_FLOW.md"),
  `${act(I.open, "Buka di Spec", true)}${act(I.down, "Simpan PNG")}<small class="art-src">Jarwo Terminal · MCP</small>`);

const chatTab = (title) => strip(tab("cc", title, true), true).replace('<span class="on">Terminal</span><span>Chat</span>', '<span>Terminal</span><span class="on">Chat</span>');
const shell = (thread, overlay = "") => `
  <div class="col" style="flex:1">
    <div class="cell" style="flex:1">${chatTab("Native dlmodule")}
      <div class="chat">
        ${chatHead("cc", "Native dlmodule", "my-app", "feat/dlmodule", "selesai", "ok", false)}
        <div class="thread">${thread}</div>
        ${composer("Claude Code", "cc", "my-app", "feat/dlmodule")}
      </div>
    </div>
  </div>${overlay}`;

// A1 · The agent drew a diagram: it shows in the conversation as a picture.
const t1 = `
  ${you("buatkan diagram alur backup dlmodule, termasuk jalur kalau file rusak", "10.42")}
  ${turn("cc", "Claude Code", "10.43", `
    ${steps(`<span class="cnt">3 langkah</span>${chips([I.file, "Baca 2 file"], [I.diagram, "Tulis diagram"])}`)}
    ${diagramCard}
    <div class="ans"><p>Diagram <code>alur-backup</code> sudah dibuat: file yang md5-nya tidak cocok dicatat lalu pemilik dapat peringatan.</p></div>`)}`;
page("a1-chat-diagram.html", "Chat · A1 — diagram di chat", shell(t1), side("dl"));

// A2 · The agent wrote the spec (PRD + user flow): each document's first page as a picture.
const t2 = `
  ${you("tulis PRD untuk fitur backup dengan checksum", "10.55")}
  ${turn("cc", "Claude Code", "10.57", `
    ${steps(`<span class="cnt">4 langkah</span>${chips([I.file, "Baca 3 file"], [I.doc, "Tulis 2 dokumen"])}`)}
    ${specCard}
    <div class="ans"><p>PRD dan alur pengguna sudah ditulis. Satu hal yang perlu kamu putuskan: peringatan dikirim lewat email atau notifikasi aplikasi?</p></div>`)}`;
page("a2-chat-prd.html", "Chat · A2 — PRD di chat", shell(t2), side("dl"));

// A3 · A click on a picture shows it big, over the chat, with the same actions.
const big = `<div class="scrim"></div><div class="lb">
  <div class="lb-h">${ICON(I.diagram)}<b>Alur backup</b><small>alur-backup.diag · 8 bentuk · 7 garis</small><span class="fill"></span>${act(I.copy, "Salin gambar")}${act(I.down, "Simpan PNG")}${act(I.open, "Buka di Diagram", true)}<span class="lb-x">${ICON(I.x)}</span></div>
  <div class="lb-img">${flow(420)}</div>
  <div class="lb-f"><span class="a-kbd">Esc</span> tutup<span class="a-kbd">←</span><span class="a-kbd">→</span> gambar lain di percakapan ini</div></div>`;
page("a3-chat-gambar-besar.html", "Chat · A3 — gambar diperbesar", shell(t1, big), side("dl"));
