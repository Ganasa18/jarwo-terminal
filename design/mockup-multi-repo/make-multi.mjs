// Writes the mockups for a parent folder holding several repos (one agent
// session works across them all) and the sidebar as a tree: workspace ›
// repo or branch › sessions (M1–M4).
// Usage: node make-multi.mjs, then render with render-mockups.mjs.
import { writeFileSync } from "node:fs";

const ICON = (d, cls = "i") => `<svg class="${cls}" viewBox="0 0 24 24">${d.split("|").map((p) => `<path d="${p}"/>`).join("")}</svg>`;
const I = {
  branch: "M6 3v12|M18 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6z|M6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6z|M18 9a9 9 0 0 1-9 9",
  folder: "M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z",
  stack: "M12 3l9 5-9 5-9-5z|M3 13l9 5 9-5",
  repo: "M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3z|M5 17a3 3 0 0 1 3-3h11",
  caret: "M9 6l6 6-6 6",
  down: "M6 9l6 6 6-6",
  plus: "M12 5v14|M5 12h14",
  search: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14z|M20 20l-3.5-3.5",
  check: "M5 12l5 5 9-10",
  edit: "M4 20h4L19 9l-4-4L4 16z",
  file: "M6 3h9l4 4v14H6z|M14 3v5h5",
  term: "M4 5h16v14H4z|M7 9l3 3-3 3|M12 15h5",
  up: "M12 19V5|M6 11l6-6 6 6",
  clip: "M21 11l-9 9a5 5 0 0 1-7-7l9-9a3.5 3.5 0 0 1 5 5l-9 9a2 2 0 0 1-3-3l8-8",
  dots: "M5 12h.01|M12 12h.01|M19 12h.01",
  x: "M6 6l12 12|M18 6L6 18",
  git: "M12 3l9 9-9 9-9-9z|M12 8v5|M12 13l3 3",
  commit: "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z|M2 12h6|M16 12h6",
  info: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z|M12 11v5|M12 8h.01",
};
const RAIL = ["M4 5h16v14H4z|M7 9l3 3-3 3|M12 15h5", "M8 6l-6 6 6 6|M16 6l6 6-6 6", "M3 4h6v5H3z|M15 15h6v5h-6z|M6 9v6h9", "M4 4h16v16H4z|M4 9h16|M9 9v11", "M6 3h9l4 4v14H6z|M14 3v5h5|M9 12h7|M9 16h7", "M4 5h5v5H4z|M15 14h5v5h-5z|M6.5 10v6.5H15|M11 5h9|M17 2l3 3-3 3", I.git, "M12 8V4H8|M4 8h16v12H4z|M9 13h.01|M15 13h.01", "M4 19h16|M7 16v-5|M12 16V7|M17 16v-8"];
const agent = (a) => `<span class="a-agent ${a}">${a.toUpperCase()}</span>`;
const rail = `<nav class="rail">${RAIL.map((d, i) => `<div class="ri${i === 0 ? " on" : ""}">${ICON(d)}</div>`).join("")}<div class="fill"></div></nav>`;
const status = `<footer class="t-status">${agent("cc")}<span>78% 5j</span>${agent("cx")}<span>31% 5j</span><span>4 sesi jalan</span><span class="fill"></span></footer>`;

// ── Sidebar as a tree ───────────────────────────────────────────────────────
// A session row: agent logo, its label (workspace scope or task), state, age.
const sess = (a, label, state, tone, ago, on = false, depth = 2) => `<div class="tn sess d${depth}${on ? " on" : ""}" title="${state}"><span class="a-dot ${tone}"></span>${agent(a)}<span class="nm">${label}</span><small class="${tone}">${ago}</small></div>`;
const node = (depth, icon, name, extra = "", open = true, cls = "") => `<div class="tn d${depth} ${cls}">${ICON(open ? I.down : I.caret, "i car")}${ICON(icon, "i ico")}<b>${name}</b>${extra}</div>`;
const chip = (t, cls = "") => `<span class="ch ${cls}">${t}</span>`;
const tree = (focus = "acme") => `<aside class="side">
  <div class="brand"><span class="logo">J</span>Jarwo Terminal</div>
  <div class="m-sidebtn">＋ Sesi baru<span class="r"><span class="a-kbd">Ctrl T</span></span></div>
  <div class="m-sidebtn">${ICON(I.search)}Cari sesi<span class="r"><span class="a-kbd">Ctrl K</span></span></div>
  <div class="sec a-label">Workspace<span class="add">${ICON(I.plus)}</span></div>
  ${node(0, I.stack, "acme", chip("3 repo", "multi"))}
  ${sess("cc", "Semua repo", "bekerja", "busy", "1m", focus === "acme", 1)}
  ${node(1, I.repo, "web", chip("feat/checkout") + chip("+12", "add"))}
  ${sess("cx", "Validasi alamat", "minta izin", "warn", "4m", false)}
  ${node(1, I.repo, "api", chip("feat/checkout") + chip("+31", "add"))}
  ${node(1, I.repo, "mobile", chip("main"), false)}
  ${node(0, I.folder, "my-app", chip("main"))}
  ${node(1, I.branch, "feat/dlmodule", chip("+38", "add"), true, "br")}
  ${sess("cc", "Native dlmodule", "selesai", "ok", "18m", focus === "my-app")}
  ${node(1, I.branch, "review-relay", chip("worktree", "wt"), true, "br")}
  ${sess("oc", "Review hook relay", "menunggu", "", "22m", false)}
  ${node(0, I.folder, "jarwo-mobile", chip("main"), false)}
</aside>`;

const page = (file, variant, center, side = tree()) => writeFileSync(new URL(file, import.meta.url), `<!doctype html><html lang="id"><head><meta charset="utf-8"><link rel="stylesheet" href="atomic.css"><link rel="stylesheet" href="look.css"><link rel="stylesheet" href="multi.css"></head>
<body>
<div class="win">
  ${rail}
  ${side}
  <main class="t-page">${center}</main>
  ${status}
</div>
<div class="ribbon">${variant.split("·")[0].trim()}<b>${variant.split("·")[1].trim()}</b></div>
</body></html>
`);
const strip = (tabs, caps = true) => `<div class="tabs">${tabs}<span class="tab plus">${ICON(I.plus)}</span><span class="fill"></span><span class="more">${ICON(I.dots)}</span>${caps ? `<span class="caps"><span>—</span><span>☐</span><span>✕</span></span>` : ""}</div>`;
const tab = (a, t, on = false) => `<div class="tab${on ? " on" : ""}">${agent(a)}<span>${t}</span><span class="tx">${ICON(I.x)}</span></div>`;

// M1 · One session in the parent folder: the agent works across the repos.
const step = (icon, verb, repo, file, add = "") => `<div class="st">${ICON(icon)}<b>${verb}</b><span class="rp">${repo}</span><span class="tg">${file}</span>${add}</div>`;
page("01-sesi-lintas-repo.html", "Folder induk · M1 — satu sesi untuk semua repo, sidebar bertingkat", `<div class="col" style="flex:1">${strip(tab("cc", "acme · semua repo", true) + tab("cx", "web · Validasi alamat"))}
  <div class="chat">
    <div class="ch-head">${agent("cc")}<b>Claude Code</b><span class="where">${ICON(I.stack)}acme · 3 repo</span><span class="repos">${chip("web")}${chip("api")}${chip("mobile")}</span><span class="a-pill busy"><span class="a-dot busy"></span>bekerja</span><span class="fill"></span></div>
    <div class="thread">
      <div class="msg-you"><div class="bub">tolak alamat PO Box untuk pengiriman ekspres, di API dan form checkout web</div></div>
      <div class="turn"><div class="who">${agent("cc")}<b>Claude Code</b></div>
        <div class="steps"><div class="sm"><span class="cnt">5 langkah · 2 repo</span><span class="sc">${ICON(I.file)}Baca 3 file</span><span class="sc">${ICON(I.edit)}Ubah 2 file · +43 −6</span><span class="sc">${ICON(I.term)}2 perintah</span></div>
          <div class="st-list">
            ${step(I.file, "Baca", "api", "src/shipping/rules.ts")}
            ${step(I.edit, "Ubah", "api", "src/shipping/validators.ts", `<span class="add">+31</span><span class="del">−4</span>`)}
            ${step(I.edit, "Ubah", "web", "src/checkout/AddressForm.tsx", `<span class="add">+12</span><span class="del">−2</span>`)}
            ${step(I.term, "Jalankan", "api", "pnpm test shipping")}
          </div></div>
        <div class="ans"><p>API kini menolak PO Box untuk <code>express</code> dengan kode <code>PO_BOX_EXPRESS</code>; form checkout di web menampilkan pesannya di bawah kolom alamat. Mobile tidak perlu diubah: ia memakai pesan dari API.</p></div>
      </div>
    </div>
    <div class="cmp"><div class="cmp-in"><span class="ph">Pesan untuk Claude Code… (@ file di semua repo)</span></div><div class="cmp-bar"><span class="ctx">${ICON(I.clip)}</span><span class="ctx">${agent("cc")}Claude Code</span><span class="ctx">${ICON(I.stack)}acme · 3 repo</span><span class="fill"></span><span class="send">${ICON(I.up)}</span></div></div>
  </div></div>`);

// M2 · Adding a folder that holds several repos.
const repoRow = (name, br, note, on = true) => `<div class="rr">${`<span class="a-check${on ? " on" : ""}">${on ? ICON(I.check) : ""}</span>`}${ICON(I.repo)}<b>${name}</b><span class="ch">${br}</span><small>${note}</small></div>`;
page("02-tambah-folder-induk.html", "Folder induk · M2 — folder berisi beberapa repo dikenali", `<div class="col dim" style="flex:1">${strip(tab("cc", "acme · semua repo", true))}<div class="pane"></div></div>
  <div class="scrim"></div>
  <div class="dlg">
    <div class="dlg-h"><b>Tambah workspace</b><span class="fill"></span>${ICON(I.x)}</div>
    <div class="dlg-b">
      <div class="pathline">${ICON(I.folder)}<span>D:\\Dev\\acme</span></div>
      <div class="found">${ICON(I.info)}<div><b>Folder ini berisi 4 repo git</b><small>Bukan repo sendiri. Pilih cara memakainya.</small></div></div>
      <div class="opts">
        <div class="opt on"><span class="a-radio on"></span><div><b>Sebagai folder induk</b><small>Satu sesi agen bisa bekerja di semua repo sekaligus. Tiap repo tetap terlihat di bawahnya, dengan branch dan perubahannya.</small></div><span class="rec">disarankan</span></div>
        <div class="opt"><span class="a-radio"></span><div><b>Tiap repo jadi workspace sendiri</b><small>Seperti sekarang: satu sesi per repo.</small></div></div>
      </div>
      <div class="a-label">Repo di dalamnya</div>
      <div class="repos-list">
        ${repoRow("web", "feat/checkout", "Next.js · 12 file berubah")}
        ${repoRow("api", "feat/checkout", "Node · 3 file berubah")}
        ${repoRow("mobile", "main", "Flutter · bersih")}
        ${repoRow("docs-old", "main", "tidak disentuh sejak 2025", false)}
      </div>
    </div>
    <div class="dlg-f"><span>Repo yang tidak dicentang disembunyikan dari agen dan sidebar.</span><span class="fill"></span><span class="a-btn ghost">Batal</span><span class="a-btn pri">Tambah folder induk</span></div>
  </div>`);

// M3 · A new session: the whole parent folder, or one repo in it.
const place = (icon, name, sub, on = false, tag = "") => `<div class="pl${on ? " on" : ""}"><span class="a-radio${on ? " on" : ""}"></span>${ICON(icon)}<div><b>${name}</b><small>${sub}</small></div>${tag}</div>`;
page("03-sesi-baru-folder-induk.html", "Folder induk · M3 — sesi baru: semua repo atau satu repo", `<div class="col dim" style="flex:1">${strip(tab("cc", "acme · semua repo", true))}<div class="pane"></div></div>
  <div class="scrim"></div>
  <div class="dlg">
    <div class="dlg-h"><span class="ph">Sesi baru di <b>acme</b></span><span class="fill"></span><span class="a-kbd">Esc</span></div>
    <div class="dlg-b">
      <div class="a-label">Agen</div>
      <div class="agents">${["cc|Claude Code|2.4.12", "cx|Codex|0.174.0", "oc|OpenCode|1.19.6"].map((x, i) => { const [a, n, v] = x.split("|"); return `<div class="ag${i === 0 ? " on" : ""}">${agent(a)}<b>${n}</b><small>${v}</small></div>`; }).join("")}</div>
      <div class="a-label">Bekerja di</div>
      <div class="places">
        ${place(I.stack, "Semua repo (folder induk)", "D:\\Dev\\acme · agen melihat web, api, mobile", true, `<span class="rec">lintas repo</span>`)}
        ${place(I.repo, "web", "feat/checkout · 12 file berubah")}
        ${place(I.repo, "api", "feat/checkout · 3 file berubah")}
        ${place(I.repo, "mobile", "main · bersih")}
      </div>
      <div class="note">${ICON(I.info)}<span>Di folder induk, <code>@file</code> mencari di semua repo, dan pane Git memisahkan perubahan per repo.</span></div>
    </div>
    <div class="dlg-f"><span class="fill"></span><span class="a-btn pri">Mulai sesi</span></div>
  </div>`);

// M4 · Git for a parent folder: one row per repo, commit each or all with one message.
const gitRepo = (name, br, files, add, del, on = false) => `<div class="gr${on ? " on" : ""}">${ICON(I.down, "i car")}${ICON(I.repo)}<b>${name}</b><span class="ch">${br}</span><span class="fill"></span>${add || del ? `<span class="add">+${add}</span><span class="del">−${del}</span>` : ""}<span class="cnt${typeof files === "number" ? "" : " clean"}">${files}</span></div>`;
const f = (st, p, a, d) => `<div class="cf"><span class="a-check on">${ICON(I.check)}</span><span class="fs ${st}">${st}</span><span class="fp">${p}</span><span class="add">+${a}</span><span class="del">−${d}</span></div>`;
page("04-git-folder-induk.html", "Folder induk · M4 — pane Git: perubahan per repo", `<div class="col" style="flex:1">${strip(tab("cc", "acme · semua repo"), false)}<div class="pane chat-mini"><div class="mini-note">${agent("cc")}<span>Claude Code selesai · 2 repo berubah</span></div></div></div>
  <div class="vbar"></div>
  <div class="col" style="flex:1.1">${strip(`<div class="tab on">${ICON(I.git, "i gi")}<span>Git · acme</span><b class="cnt2">3</b><span class="tx">${ICON(I.x)}</span></div>`)}
    <div class="gp">
      <div class="gp-head"><span class="bchip">${ICON(I.stack)}acme · 3 repo</span><span class="fill"></span><span class="tabs2"><span class="on">Perubahan<b>15</b></span><span>Riwayat</span><span>Pull request</span></span></div>
      <div class="gp-body">
        ${gitRepo("web", "feat/checkout", 12, 58, 9, true)}
        <div class="files">${f("M", "src/checkout/AddressForm.tsx", 12, 2)}${f("M", "src/checkout/messages.ts", 4, 0)}${f("A", "src/checkout/po-box.test.ts", 22, 0)}<div class="more-files">dan 9 file lagi</div></div>
        ${gitRepo("api", "feat/checkout", 3, 43, 6)}
        <div class="files">${f("M", "src/shipping/validators.ts", 31, 4)}${f("A", "src/shipping/po-box.ts", 12, 2)}</div>
        ${gitRepo("mobile", "main", "bersih", 0, 0)}
        <div class="msg"><div class="a-label">Pesan commit</div><div class="msg-in">Tolak PO Box untuk pengiriman ekspres</div></div>
        <div class="acts"><span class="a-btn pri">${ICON(I.commit)}Commit di 2 repo</span><span class="a-btn">${ICON(I.up)}Commit &amp; push semua</span></div>
        <div class="note">${ICON(I.info)}<span>Satu pesan, satu commit di tiap repo yang berubah. Pull request dibuat per repo dan saling ditautkan.</span></div>
      </div>
    </div></div>`, tree("acme"));
