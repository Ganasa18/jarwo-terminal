// Writes the mockups for a Git pane (K1–K6): changes + commit, history graph
// (GitLens-like), pull request, and line blame in the editor. Git is a tab
// like a terminal, so it splits side by side with the agent's terminal.
// Usage: node make-commit.mjs, then render with render-mockups.mjs.
import { writeFileSync } from "node:fs";

const ICON = (d, cls = "i") => `<svg class="${cls}" viewBox="0 0 24 24">${d.split("|").map((p) => `<path d="${p}"/>`).join("")}</svg>`;
const I = {
  branch: "M6 3v12|M18 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6z|M6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6z|M18 9a9 9 0 0 1-9 9",
  git: "M12 3l9 9-9 9-9-9z|M12 8v5|M12 13l3 3",
  commit: "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z|M2 12h6|M16 12h6",
  pr: "M6 3v12|M6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6z|M18 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6z|M18 15V8a3 3 0 0 0-3-3h-4|M13 2l-2 3 2 3",
  hist: "M3 12a9 9 0 1 0 3-6.7|M3 4v4h4|M12 7v5l3 2",
  check: "M5 12l5 5 9-10",
  up: "M12 19V5|M6 11l6-6 6 6",
  code: "M8 6l-6 6 6 6|M16 6l6 6-6 6",
  swap: "M4 8h13l-3-3|M20 16H7l3 3",
  spark: "M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z",
  warn: "M12 3l10 18H2z|M12 10v5|M12 18h.01",
  ext: "M14 4h6v6|M20 4l-9 9|M18 14v6H4V6h6",
  copy: "M8 8h12v12H8z|M4 16V4h12",
  x: "M6 6l12 12|M18 6L6 18",
  down: "M6 9l6 6 6-6",
  arrow: "M5 12h14|M13 6l6 6-6 6",
  plus: "M12 5v14|M5 12h14",
  search: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14z|M20 20l-3.5-3.5",
  refresh: "M20 11a8 8 0 1 0-2.3 5.7|M20 4v7h-7",
  undo: "M9 14L4 9l5-5|M4 9h11a5 5 0 0 1 0 10h-3",
  cherry: "M7 17a3 3 0 1 0 0 .1z|M17 17a3 3 0 1 0 0 .1z|M7 14c1-6 4-9 8-10|M17 14c0-5-1-8-2-10",
  diff: "M6 3v12|M6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6z|M18 3a3 3 0 1 0 0 6 3 3 0 0 0 0-6z|M18 9v12|M15 18h6",
  user: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8z|M4 21a8 8 0 0 1 16 0",
  cal: "M4 6h16v14H4z|M4 10h16|M8 3v5|M16 3v5",
  dots: "M5 12h.01|M12 12h.01|M19 12h.01",
  split: "M4 5h16v14H4z|M12 5v14",
  splitd: "M4 5h16v14H4z|M4 12h16",
  one: "M4 5h16v14H4z",
  chat: "M4 5h16v11H9l-5 4z",
  term: "M4 5h16v14H4z|M7 9l3 3-3 3|M12 15h5",
  eye: "M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z|M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z",
};
const RAIL = ["M4 5h16v14H4z|M7 9l3 3-3 3|M12 15h5", "M8 6l-6 6 6 6|M16 6l6 6-6 6", "M3 4h6v5H3z|M15 15h6v5h-6z|M6 9v6h9", "M4 4h16v16H4z|M4 9h16|M9 9v11", "M6 3h9l4 4v14H6z|M14 3v5h5|M9 12h7|M9 16h7", "M4 6h4v4H4z|M10 8h4|M16 6h4v4h-4z|M18 10v4|M16 14h4v4h-4z|M14 16h-4|M4 14h4v4H4z", "M4 4h4v16H4z|M10 4h4v10h-4z|M16 4h4v7h-4z", "M12 8V4H8|M4 8h16v12H4z|M9 13h.01|M15 13h.01", "M4 19h16|M7 16v-5|M12 16V7|M17 16v-8"];
const agent = (a) => `<span class="a-agent ${a}">${a.toUpperCase()}</span>`;
const rail = (on = 0) => `<nav class="rail">${RAIL.map((d, i) => `<div class="ri${i === on ? " on" : ""}">${ICON(d)}</div>`).join("")}<div class="fill"></div></nav>`;
const status = `<footer class="t-status">${agent("cc")}<span>78% 5j</span>${agent("cx")}<span>31% 5j</span><span>3 sesi jalan</span><span class="fill"></span><span>Ctrl Shift G · buka Git</span></footer>`;

// Sidebar: workspaces, then sessions labelled by agent logo + workspace + branch.
const sess = (a, ws, br, st, tone, ago, on = false, pr = "") => `<div class="sess${on ? " on" : ""}"><div class="sess-t">${agent(a)}<b>${ws}</b><span class="sbr">${ICON(I.branch)}${br}</span><small>${ago}</small></div><div class="sess-s ${tone}">${st}${pr ? `<span class="prc">${ICON(I.pr)}${pr}</span>` : ""}</div></div>`;
const side = (branch, pr = "") => `<aside class="side">
  <div class="brand"><span class="logo">J</span>Jarwo Terminal</div>
  <div class="m-sidebtn">＋ Sesi baru<span class="r"><span class="a-kbd">Ctrl T</span></span></div>
  <div class="sec a-label">Workspace</div>
  <div class="ws-row"><span class="a-dot ok"></span><b>my-app</b><span class="br">${branch}</span></div>
  <div class="ws-row"><span class="a-dot"></span><b>jarwo-mobile</b><span class="br">main</span></div>
  <div class="sec a-label">Sesi · 3 jalan</div>
  ${sess("cc", "my-app", branch, pr ? "selesai · PR dibuka" : "selesai · 5 file berubah", "ok", "1m", true, pr)}
  ${sess("cx", "jarwo-mobile", "main", "bekerja · Edit pricing.css", "busy", "4m")}
  ${sess("oc", "my-app", "review-relay", "menunggu input", "", "18m")}
</aside>`;

// Tabs: a terminal session tab, and the Git tab (one per workspace).
const tTab = (a, ws, br, on) => `<div class="tab${on ? " on" : ""}">${agent(a)}<span>${ws}</span><span class="tx">${ICON(I.x)}</span></div>`;
const gTab = (ws, n, on) => `<div class="tab git${on ? " on" : ""}">${ICON(I.git, "i gi")}<span>Git · ${ws}</span>${n ? `<b class="cnt">${n}</b>` : ""}<span class="tx">${ICON(I.x)}</span></div>`;
// The clean strip: tabs, +, then only ⋯ (everything else lives in its menu).
const strip = (tabs, _extra = "", caps = false) => `<div class="tabs">${tabs}<span class="tab plus">${ICON(I.plus)}</span><span class="fill"></span><span class="more">${ICON(I.dots)}</span>${caps ? `<span class="caps"><span>—</span><span>☐</span><span>✕</span></span>` : ""}</div>`;
const termChips = () => "";
const gitChip = () => "";
const prChip = "";
const term = (short = false) => `<pre class="term"><b class="cc">✻ Claude Code</b> <i>v2.4.12</i>
<i>D:\\Dev\\my-app</i>

> simpan backup dlmodule ke folder
  backup dengan checksum md5

<b class="ok">●</b> Update(src/backup.rs)
  <i>└ 24 baris ditambah, 3 dihapus</i>
<b class="ok">●</b> Write(src/backup/checksum.rs)
  <i>└ 5 baris</i>
<b class="ok">●</b> Bash(cargo test backup)
  <i>└ 12 passed</i>
${short ? "" : `
Selesai. Backup kini disimpan di
backup/ dengan nama bertanggal, dan
checksum md5 dicatat di manifest.

> <span class="cur">█</span>`}</pre>`;

export const page = (file, variant, branch, center, pr = "", railOn = 0) => writeFileSync(new URL(file, import.meta.url), `<!doctype html><html lang="id"><head><meta charset="utf-8"><link rel="stylesheet" href="atomic.css"><link rel="stylesheet" href="look.css"><link rel="stylesheet" href="commit.css"></head>
<body>
<div class="win">
  ${rail(railOn)}
  ${side(branch, pr)}
  <main class="t-page">${center}</main>
  ${status}
</div>
<div class="ribbon">${variant.split("·")[0].trim()}<b>${variant.split("·")[1].trim()}</b></div>
</body></html>
`);
// Terminal on the left, Git on the right (the split the drag-drop makes).
const split = (branch, gitBody, gitN, chip) => `
  <div class="col" style="flex:1">${strip(tTab("cc", "my-app", branch, true), termChips(chip))}<div class="pane">${term()}</div></div>
  <div class="vbar"></div>
  <div class="col gitcol">${strip(gTab("my-app", gitN, true), "", true)}<div class="pane focus gpw">${gitBody}</div></div>`;


// K0 · The clean strip: tabs, +, ⋯. The menu holds what the chips used to.
const mi = (icon, text, right = "", cls = "") => `<div class="mi ${cls}">${ICON(icon)}<span>${text}</span><span class="fill"></span>${right}</div>`;
const menu = `<div class="menu">
  <div class="mseg"><span class="on">${ICON(I.term)}Terminal</span><span>${ICON(I.chat)}Chat</span></div>
  <div class="msep"></div>
  ${mi(I.git, "Buka Git", `<b class="mc">5</b><span class="a-kbd">Ctrl Shift G</span>`, "hl")}
  ${mi(I.code, "File berubah", `<b class="mc">5</b>`)}
  ${mi(I.eye, "Tinjau perubahan agen")}
  ${mi(I.swap, "Pindah agen")}
  <div class="msep"></div>
  ${mi(I.split, "Bagi ke kanan", `<span class="a-kbd">Alt Shift →</span>`)}
  ${mi(I.splitd, "Bagi ke bawah", `<span class="a-kbd">Alt Shift ↓</span>`)}
  ${mi(I.one, "Satukan jadi satu layar", `<span class="a-kbd">Alt Shift 0</span>`)}
</div>`;
page("00-strip-bersih.html", "Git · K0 — strip atas bersih: tab, +, ⋯", "feat/dlmodule", `
  <div class="col" style="flex:1">${strip(tTab("cc", "my-app", "", true))}<div class="pane">${term()}</div>${menu}</div>
  <div class="vbar"></div>
  <div class="col" style="flex:1">${strip(tTab("cx", "jarwo-mobile", "", true), "", true)}<div class="pane">${`<pre class="term"><b>codex</b> <i>v0.174.0 · D:\\Dev\\jarwo-mobile</i>

> rapikan jarak kartu harga di HP

<b class="ok">●</b> Edit(web/pricing.css)
  <i>└ +6 −6</i>
<b class="warn">◦</b> Validating… <i>(4s · esc to interrupt)</i></pre>`}</div></div>`);

// ── Git pane parts ─────────────────────────────────────────────────────────
const gHead = (branch, tab, ahead = "", n = 5) => `<div class="gp-head"><span class="cd-br">${ICON(I.branch)}${branch}${ICON(I.down, "i dd")}</span>${ahead}<span class="fill"></span>
  <span class="a-seg gtabs"><span class="${tab === "ch" ? "on" : ""}">Perubahan${n ? `<b>${n}</b>` : ""}</span><span class="${tab === "hi" ? "on" : ""}">Riwayat</span><span class="${tab === "pr" ? "on" : ""}">Pull request</span></span>
  <span class="ib">${ICON(I.refresh)}</span></div>`;
const file = (name, add, del, st = "M", on = true, sel = false) => `<div class="cf${sel ? " sel" : ""}${on ? "" : " off"}"><span class="a-check${on ? " on" : ""}">${on ? ICON(I.check) : ""}</span><span class="fs ${st}">${st}</span><span class="fp">${name}</span><span class="add">+${add}</span><span class="del">−${del}</span></div>`;
const files = (all = true) => `<div class="cf-box">
  <div class="cf-head"><span class="a-check on">${ICON(I.check)}</span><b>${all ? "4 dari 5 file" : "4 file"}</b><span class="fill"></span><span class="add">+38</span><span class="del">−9</span></div>
  ${file("src/backup.rs", 24, 3, "M", true, all)}
  ${file("src/manifest.rs", 7, 2)}
  ${file("src/backup/checksum.rs", 5, 0, "A")}
  ${file("tests/backup_test.rs", 2, 4)}
  ${all ? file("scratch/out.log", 140, 0, "A", false) : ""}
</div>`;
const diff = `<div class="rv-diff"><div class="dh">src/backup.rs<span class="fill"></span><span class="add">+24</span><span class="del">−3</span><span class="ib sm">${ICON(I.ext)}</span></div>
<pre><i>@@ -31,9 +31,14 @@ pub fn save(entry: &amp;Entry)</i>
<i>31</i>  let dir = root.join("backup");
<i>32</i> <b class="del">-  let name = entry.name.clone();</b>
<i>32</i> <b class="add">+  let stamp = Local::now().format("%Y%m%d");</b>
<i>33</i> <b class="add">+  let name = format!("{}-{stamp}", entry.name);</b>
<i>34</i>  fs::create_dir_all(&amp;dir)?;
<i>35</i> <b class="add">+  let sum = checksum::md5(&amp;entry.bytes);</b>
<i>36</i>  fs::write(dir.join(&amp;name), &amp;entry.bytes)?;
<i>37</i> <b class="add">+  manifest.add(&amp;name, &amp;sum);</b></pre></div>`;
const message = (title, body) => `<div class="msg"><div class="msg-h"><span class="a-label">Pesan commit</span><span class="fill"></span><span class="ai">${ICON(I.spark)}Tulis dari ringkasan agen</span></div>
  <div class="msg-in"><b>${title}</b><span>${body}</span></div></div>`;

// K1 · Changes + commit, beside the agent that made them.
page("01-git-perubahan.html", "Git · K1 — pane Git di samping terminal: commit", "feat/dlmodule", split("feat/dlmodule", `<div class="gp">
  ${gHead("feat/dlmodule", "ch", `<span class="a-pill">${ICON(I.up)}2 belum di-push</span>`)}
  <div class="gp-body">
    ${files()}
    ${diff}
    ${message("Simpan backup dlmodule dengan checksum md5", "Nama file bertanggal di backup/, checksum dicatat di manifest.")}
    <div class="cd-acts"><span class="a-btn pri wide">${ICON(I.commit)}Commit 4 file<span class="kb">Ctrl ↵</span></span><span class="a-btn">${ICON(I.up)}Commit &amp; push</span></div>
  </div>
</div>`, 5, gitChip(5, true)));

// K2 · History graph (GitLens-like), the Git tab at full width.
const LX = [12, 30, 48];
const COL = ["var(--violet)", "var(--busy)", "var(--ok)"];
const graph = ({ node, dash = false, v = [], up = [], dn = [] }) => {
  const seg = v.map(([l, part]) => `<path stroke="${COL[l]}" d="M${LX[l]} ${part === "bot" ? 17 : 0}V${part === "top" ? 17 : 34}"/>`).join("");
  const ups = up.map((l) => `<path stroke="${COL[l]}" d="M${LX[l]} 0C${LX[l]} 10 ${LX[node]} 8 ${LX[node]} 17"/>`).join("");
  const dns = dn.map((l) => `<path stroke="${COL[l]}" d="M${LX[node]} 17C${LX[node]} 26 ${LX[l]} 24 ${LX[l]} 34"/>`).join("");
  const dot = `<circle cx="${LX[node]}" cy="17" r="5" fill="${dash ? "var(--bg)" : COL[node]}" stroke="${COL[node]}" ${dash ? 'stroke-dasharray="2 2"' : ""}/>`;
  return `<svg viewBox="0 0 92 34">${seg}${ups}${dns}${dot}</svg>`;
};
const ref = (cls, text, icon = I.branch) => `<span class="ref ${cls}">${ICON(icon)}${text}</span>`;
const by = (a, name) => `<span class="who2">${a === "me" ? `<span class="me">Y</span>` : agent(a)}<span>${name}</span></span>`;
const row = (g, msg, refs, who, ago, hash, cls = "") => `<div class="hr ${cls}"><span class="g">${graph(g)}</span><span class="m">${refs}<span class="t">${msg}</span></span>${who}<span class="ago">${ago}</span><span class="h">${hash}</span></div>`;
const hist = `
  ${row({ node: 0, dash: true, v: [[0, "bot"]] }, "Belum di-commit · 5 file", "", `<span class="who2"></span>`, "sekarang", "", "wip")}
  ${row({ node: 0, v: [[0, "both"]] }, "Simpan backup dlmodule dengan checksum md5", ref("head", "feat/dlmodule"), by("cc", "Claude Code"), "2 jam", "a41c9e2", "sel")}
  ${row({ node: 0, v: [[0, "both"]] }, "Manifest mencatat checksum", "", by("cc", "Claude Code"), "3 jam", "7d03b18")}
  ${row({ node: 0, v: [[0, "both"]] }, "Tes backup", ref("remote", "origin/feat/dlmodule"), by("me", "kamu"), "5 jam", "e92f5a0")}
  ${row({ node: 1, v: [[0, "both"], [1, "bot"]], dn: [2] }, "Gabung review-relay", ref("main", "main") + ref("prr", "#41", I.pr), by("me", "kamu"), "1 hari", "c8bf17b")}
  ${row({ node: 2, v: [[0, "both"], [1, "both"], [2, "both"]] }, "Potong ACK izin setelah 800 ms", "", by("oc", "OpenCode"), "1 hari", "3f1a0d4")}
  ${row({ node: 1, v: [[1, "both"]], up: [0, 2] }, "Relay hook kirim ulang saat putus", "", by("cx", "Codex"), "2 hari", "9b2e771")}
  ${row({ node: 1, v: [[1, "both"]] }, "Pisah domain session dan workspace", ref("remote", "v0.9.0", I.check), by("me", "kamu"), "3 hari", "1c871f9")}
  ${row({ node: 1, v: [[1, "top"]] }, "README: screenshot Pipeline", "", by("me", "kamu"), "4 hari", "dac2e01")}`;
page("02-git-riwayat.html", "Git · K2 — riwayat commit ala GitLens", "feat/dlmodule", `<div class="col" style="flex:1">${strip(tTab("cc", "my-app", "feat/dlmodule", false) + gTab("my-app", 5, true), "", true)}
  <div class="gp full">
    ${gHead("feat/dlmodule", "hi", `<span class="a-pill">${ICON(I.up)}2 belum di-push</span>`)}
    <div class="hist">
      <div class="h-main">
        <div class="h-bar"><span class="a-input">${ICON(I.search)}Cari pesan, file, penulis, atau hash</span><span class="a-input sel">${ICON(I.branch)}Semua branch${ICON(I.down)}</span><span class="a-input sel">${ICON(I.user)}Semua penulis${ICON(I.down)}</span></div>
        <div class="h-cols"><span>Grafik</span><span>Pesan</span><span>Penulis</span><span>Kapan</span><span>Hash</span></div>
        ${hist}
      </div>
      <div class="h-side">
        <div class="ttl">Simpan backup dlmodule dengan checksum md5</div>
        <div class="meta">
          <div>${ICON(I.user)}${agent("cc")}<span>Claude Code · sesi my-app</span></div>
          <div>${ICON(I.cal)}<span>Senin, 7 Des 10.42 · 2 jam lalu</span></div>
          <div>${ICON(I.commit)}<code>a41c9e2</code><span class="ib sm">${ICON(I.copy)}</span><span>induk <code>7d03b18</code></span></div>
        </div>
        <div class="a-label">3 file · <span class="add">+31</span> <span class="del">−3</span></div>
        <div class="flist">
          <div class="cf"><span class="fs">M</span><span class="fp">src/backup.rs</span><span class="add">+24</span><span class="del">−3</span></div>
          <div class="cf"><span class="fs A">A</span><span class="fp">src/backup/checksum.rs</span><span class="add">+5</span><span class="del">−0</span></div>
          <div class="cf"><span class="fs">M</span><span class="fp">src/lib.rs</span><span class="add">+2</span><span class="del">−0</span></div>
        </div>
        <div class="h-acts">
          <span class="a-btn">${ICON(I.diff)}Lihat diff</span><span class="a-btn">${ICON(I.branch)}Branch dari sini</span>
          <span class="a-btn">${ICON(I.cherry)}Cherry-pick</span><span class="a-btn danger">${ICON(I.undo)}Revert</span>
        </div>
      </div>
    </div>
  </div></div>`);

// K3 · Pull request, beside the terminal.
const commitRow = (hash, msg, a) => `<div class="cr">${a === "me" ? `<span class="me sm">Y</span>` : agent(a)}<span class="cm">${msg}</span><span class="hash">${hash}</span></div>`;
const checkRow = (icon, tone, text) => `<div class="ck ${tone}">${ICON(icon)}<span>${text}</span></div>`;
page("03-git-pull-request.html", "Git · K3 — buat pull request dari pane Git", "feat/dlmodule", split("feat/dlmodule", `<div class="gp">
  ${gHead("feat/dlmodule", "pr", `<span class="a-pill">${ICON(I.up)}3 belum di-push</span>`, 0)}
  <div class="gp-body">
    <div class="fld"><span class="a-label">Gabung ke</span>
      <div class="flow"><span class="bchip">${ICON(I.branch)}feat/dlmodule</span>${ICON(I.arrow, "i arr")}<span class="a-input sel">${ICON(I.branch)}main<span class="fill"></span>${ICON(I.down)}</span></div></div>
    <div class="fld"><span class="a-label">Judul</span><div class="a-input">Simpan backup dlmodule dengan checksum md5</div></div>
    <div class="fld"><div class="lbl-row"><span class="a-label">Deskripsi</span><span class="fill"></span><span class="ai">${ICON(I.spark)}Tulis dari ringkasan agen</span></div>
      <div class="desc"><p><b>## Ringkasan</b></p><p>- Backup disimpan di <code>backup/</code> dengan nama bertanggal</p><p>- Checksum md5 tiap file dicatat di manifest</p><p><b>## Tes</b></p><p>- <code>cargo test backup</code>: 12 lulus</p></div></div>
    <div class="card"><div class="a-label">Yang masuk · 3 commit · 6 file <span class="add">+124</span> <span class="del">−31</span></div>
      ${commitRow("a41c9e2", "Simpan backup dlmodule dengan checksum md5", "cc")}
      ${commitRow("7d03b18", "Manifest mencatat checksum", "cc")}
      ${commitRow("e92f5a0", "Tes backup", "me")}</div>
    <div class="checks">${checkRow(I.check, "ok", "Tanpa konflik dengan main")}${checkRow(I.up, "busy", "3 commit di-push dulu")}${checkRow(I.check, "ok", "gh sudah masuk")}</div>
    <div class="opts"><span class="popt"><span class="a-check"></span>Draft</span><span class="popt"><span class="a-check on">${ICON(I.check)}</span>Buka di browser setelah dibuat</span></div>
    <div class="cd-acts"><span class="a-btn pri wide">${ICON(I.pr)}Push &amp; buat pull request</span></div>
  </div>
</div>`, 0, gitChip(3, true)).replace('<b class="cnt">0</b>', ""));

// K4 · On main: a PR needs its own branch, so one is offered.
page("04-git-di-main.html", "Git · K4 — masih di main, buat branch dulu", "main", split("main", `<div class="gp">
  ${gHead("main", "ch")}
  <div class="gp-body">
    <div class="onmain">${ICON(I.warn)}<div><b>Kamu sedang di main</b><small>Untuk pull request, commit ke branch baru. Perubahan yang belum di-commit ikut pindah.</small></div></div>
    <div class="fld"><span class="a-label">Branch baru</span><div class="a-input mono">${ICON(I.branch)}feat/backup-checksum</div><small class="hint">Ditebak dari pesan commit · bisa diubah</small></div>
    ${files(false)}
    ${message("Simpan backup dlmodule dengan checksum md5", "Nama file bertanggal di backup/, checksum dicatat di manifest.")}
    <div class="cd-acts"><span class="a-btn pri wide">${ICON(I.plus)}Buat branch &amp; commit</span><span class="a-btn">${ICON(I.pr)}Branch, commit, lalu PR</span></div>
    <div class="alt">atau <u>commit langsung ke main</u></div>
  </div>
</div>`, 4, gitChip(4, true)));

// K5 · Done: the PR is open; its chip shows on the terminal's strip and in the sidebar.
page("05-git-pr-dibuat.html", "Git · K5 — pull request dibuat", "feat/dlmodule", split("feat/dlmodule", `<div class="gp">
  ${gHead("feat/dlmodule", "pr", `<span class="a-pill ok">${ICON(I.check)}Sinkron</span>`, 0)}
  <div class="gp-body">
    <div class="ok-box">
      <span class="big">${ICON(I.check)}</span>
      <div class="ok-t"><b>Pull request #42 dibuat</b><span>Simpan backup dlmodule dengan checksum md5</span></div>
      <div class="link"><span class="u">github.com/my-org/my-app/pull/42</span><span class="a-btn sm">${ICON(I.copy)}Salin</span></div>
      <div class="flow c"><span class="a-pill ok">Terbuka</span><span class="a-pill busy"><span class="spin"></span>2 cek berjalan</span><span class="a-pill">0 review</span></div>
      <div class="ok-acts"><span class="a-btn pri">${ICON(I.ext)}Buka di GitHub</span><span class="a-btn">${ICON(I.hist)}Lihat riwayat</span></div>
    </div>
    <div class="note">${ICON(I.pr)}<span>Commit berikutnya di <code>feat/dlmodule</code> ikut masuk ke PR #42. Tanda <b>PR #42</b> di sidebar membuka PR-nya.</span></div>
  </div>
</div>`, 0, prChip).replace('<b class="cnt">0</b>', ""), "#42");

// K6 · Line blame and the file's history in the editor (GitLens-like).
const L = (n, code, opt = "") => `<div class="ln${opt.includes("cur") ? " cur" : ""}"><i>${n}</i><span class="bar ${opt.includes("n") ? "n" : opt.includes("c") ? "c" : ""}"></span><span class="src">${code}</span>${opt.includes("cur") ? `<span class="blame">Claude Code · 2 jam lalu · a41c9e2</span>` : ""}</div>`;
const fe = (msg, a, who, ago, hash, on = false) => `<div class="fe${on ? " sel" : ""}"><span class="dot${on ? " on" : ""}"></span><div><b>${msg}</b><small>${a === "me" ? `<span class="me sm">Y</span>` : agent(a)}${who} · ${ago} · <code>${hash}</code></small></div></div>`;
page("06-blame-riwayat-file.html", "Git · K6 — blame per baris dan riwayat file di editor", "feat/dlmodule", `<div class="col" style="flex:1">${strip(tTab("cc", "my-app", "feat/dlmodule", false) + `<div class="tab on">${ICON(I.code, "i gi")}<span>IDE · my-app</span></div>` + gTab("my-app", 5, false), "", true)}
  <div class="ide">
    <div class="ed">
      <div class="ed-tabs"><div class="ed-tab on">backup.rs</div><div class="ed-tab">manifest.rs</div></div>
      <div class="crumb"><span>src › backup.rs › save</span><span class="fill"></span><span class="lens">${ICON(I.user)}3 penulis</span><span class="lens">${ICON(I.hist)}Terakhir: Claude Code, 2 jam lalu</span></div>
      <div class="code">
        ${L(28, `<span class="cmt">/// Simpan satu entri ke backup/ dengan checksum.</span>`)}
        ${L(29, `<span class="k">pub fn</span> <span class="f">save</span>(entry: &amp;Entry, manifest: &amp;<span class="k">mut</span> Manifest) -&gt; Result&lt;String&gt; {`)}
        ${L(30, `    <span class="k">let</span> root = workspace_root()?;`)}
        ${L(31, `    <span class="k">let</span> dir = root.join(<span class="s">"backup"</span>);`)}
        ${L(32, `    <span class="k">let</span> stamp = Local::now().format(<span class="s">"%Y%m%d"</span>);`, "n cur")}
        ${L(33, `    <span class="k">let</span> name = <span class="f">format!</span>(<span class="s">"{}-{stamp}"</span>, entry.name);`, "n")}
        ${L(34, `    fs::create_dir_all(&amp;dir)?;`)}
        ${L(35, `    <span class="k">let</span> sum = checksum::<span class="f">md5</span>(&amp;entry.bytes);`, "n")}
        ${L(36, `    fs::write(dir.join(&amp;name), &amp;entry.bytes)?;`)}
        ${L(37, `    manifest.<span class="f">add</span>(&amp;name, &amp;sum);`, "n")}
        ${L(38, `    Ok(name)`, "c")}
        ${L(39, `}`)}
        <div class="hover">
          <div class="hh">${agent("cc")}<b>Claude Code</b><small>sesi my-app · 7 Des 10.42 · 2 jam lalu</small></div>
          <div class="ttl">Simpan backup dlmodule dengan checksum md5</div>
          <div class="hh"><code>a41c9e2</code><span class="add">+24</span><span class="del">−3</span><small>di branch feat/dlmodule</small></div>
          <div class="hl"><span>Lihat perubahan baris ini</span><span>Buka commit</span><span>Versi sebelumnya</span></div>
        </div>
      </div>
    </div>
    <div class="fh">
      <div class="fh-h">${ICON(I.hist, "i gi")}Riwayat file<small>backup.rs · 5 commit</small></div>
      ${fe("Belum di-commit: stamp + checksum", "cc", "Claude Code", "sekarang", "—")}
      ${fe("Simpan backup dlmodule dengan checksum md5", "cc", "Claude Code", "2 jam", "a41c9e2", true)}
      ${fe("Tes backup", "me", "kamu", "5 jam", "e92f5a0")}
      ${fe("Relay hook kirim ulang saat putus", "cx", "Codex", "2 hari", "9b2e771")}
      ${fe("Backup pertama", "me", "kamu", "2 mg", "40aa1e9")}
    </div>
  </div></div>`, "", 1);
