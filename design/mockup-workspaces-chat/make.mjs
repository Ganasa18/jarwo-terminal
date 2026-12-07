// Writes the mockups for isolated workspaces (W1–W3: a git worktree per
// session, so agents work side by side without touching each other's files)
// and the redesigned Chat mode (C1–C3).
// Usage: node make.mjs, then render with render-mockups.mjs.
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

const page = (file, variant, center, sideHtml = side()) => writeFileSync(new URL(file, import.meta.url), `<!doctype html><html lang="id"><head><meta charset="utf-8"><link rel="stylesheet" href="atomic.css"><link rel="stylesheet" href="look.css"></head>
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

// W1 · New session: the folder is busy, so a worktree is offered (and preselected).
page("w1-sesi-baru-worktree.html", "Workspace · W1 — sesi baru di worktree terisolasi", `
  <div class="col" style="flex:1">
    <div class="cell" style="flex:1">${strip(tab("cc", "Native dlmodule", true, "backup-checksum"), true)}
      <div class="pane dim">${term(`<b class="cc">✻ Claude Code</b> <i>v2.4.12</i>
<i>~\\.jarwo\\worktrees\\my-app\\backup-checksum</i>

> lanjutkan backup dlmodule

<b class="ok">●</b> Update(src/backup.rs)
  <i>└ 24 baris ditambah, 3 dihapus</i>`)}</div>
    </div>
  </div>
  <div class="scrim"></div>
  <div class="dlg">
    <div class="dlg-h">${ICON(I.term)}<span class="ph">Agen apa? (claude, codex, opencode…)</span><span class="chipws">my-app</span></div>
    <div class="dlg-sec a-label">Agen</div>
    <div class="ag on">${agent("cx")}<b>Codex</b><span class="v">0.162.0 · ✓ ChatGPT Pro</span></div>
    <div class="ag">${agent("cc")}<b>Claude Code</b><span class="v">2.4.12 · ✓ Claude Max</span></div>
    <div class="ag">${agent("oc")}<b>OpenCode</b><span class="v">1.8.4 · ✓ 3 provider</span></div>
    <div class="env">
      <div class="env-h"><b>Tempat kerja</b><span class="warnline">${ICON(I.warn)}Claude Code sedang mengubah file di my-app</span></div>
      <div class="env-opts">
        <div class="opt">${ICON(I.folder)}<div><b>Folder utama</b><small>Langsung di my-app (main). Bisa bentrok dengan agen lain.</small></div><span class="a-radio"></span></div>
        <div class="opt on">${ICON(I.layers)}<div><b>Worktree terisolasi</b><small>Salinan kerja sendiri di branch baru. Agen lain tidak terganggu.</small></div><span class="a-radio on"></span></div>
      </div>
      <div class="env-f">
        <label class="m-field"><span>Branch baru</span><span class="a-input">${ICON(I.branch)}jarwo/rapikan-batch</span></label>
        <label class="m-field"><span>Dari</span><span class="a-input">main ▾</span></label>
      </div>
      <div class="setup">${ICON(I.check)}<span>Setelah dibuat: salin <code>.env</code>, jalankan <code>pnpm install</code></span><span class="link">Ubah</span></div>
    </div>
    <div class="dlg-f"><span>Worktree disimpan di ~\\.jarwo\\worktrees\\my-app</span><span class="fill"></span><span class="a-kbd">↵</span> buat<span class="a-kbd">Ctrl ↵</span> bagi kanan<span class="a-kbd">Esc</span> tutup</div>
  </div>
`, side("dl"));

// W2 · Three agents side by side, each in its own worktree; the sidebar groups them under the workspace.
page("w2-agen-berdampingan.html", "Workspace · W2 — tiga agen berdampingan, masing-masing worktree", `<i data-three hidden></i>
  <div class="col" style="flex:1">
    <div class="cell" style="flex:1">${strip(tab("cc", "Native dlmodule", true, "backup-checksum"))}
      <div class="pane">${term(`<b class="cc">✻ Claude Code</b>
<i>…\\worktrees\\my-app\\backup-checksum</i>

<b class="ok">●</b> Update(src/backup.rs)
  <b class="ok">+ let sum = md5(&bytes);</b>

<b class="cc">✻ Menulis manifest</b> <i>(38s)</i>`)}</div>
    </div>
  </div>
  <div class="vbar"></div>
  <div class="col" style="flex:1">
    <div class="cell" style="flex:1">${strip(tab("cx", "Rapikan batch", true, "rapikan-batch"))}
      <div class="pane focus">${term(`<b>codex</b> <i>gpt-5.5 · high</i>
<i>…\\worktrees\\my-app\\rapikan-batch</i>

<b class="ok">●</b> Ran cargo test
  <i>└ 41 passed, 0 failed</i>
<b class="warn">? Izinkan cargo fmt --all</b>`)}</div>
    </div>
  </div>
  <div class="vbar"></div>
  <div class="col" style="flex:1">
    <div class="cell" style="flex:1">${strip(tab("oc", "Review hook relay", true, "review-relay"), true)}
      <div class="pane">${term(`<b class="ok">opencode</b> <i>1.3.0</i>
<i>…\\worktrees\\my-app\\review-relay</i>

<b class="ok">●</b> 2 catatan diperbaiki
<b class="ok">✓ Selesai.</b> <i>siap digabung</i>`)}
        <div class="ready">${ICON(I.check)}<div><b>Siap digabung ke main</b><small>3 file · +38 −12 · tes lulus</small></div><span class="a-btn sm">Tinjau</span></div>
      </div>
    </div>
  </div>
`, side("rb"));

// W3 · A worktree done: review its changes, then merge, open a PR, or discard.
const fileRow = (name, add, del, st = "M") => `<div class="frow"><span class="fs ${st}">${st}</span><span class="fp">${name}</span><span class="add">+${add}</span><span class="del">−${del}</span></div>`;
page("w3-gabung-worktree.html", "Workspace · W3 — tinjau lalu gabung worktree", `
  <div class="review">
    <div class="rv-head">
      ${agent("oc")}<div><b>Review hook relay</b><small>${ICON(I.branch)}jarwo/review-relay → main · 2 commit · dibuat 18 menit lalu</small></div>
      <span class="fill"></span><span class="a-pill ok">${ICON(I.check)}Tes lulus 24/24</span><span class="a-pill">Tanpa konflik</span>
    </div>
    <div class="rv-body">
      <div class="rv-files">
        <div class="a-label">File berubah · 3</div>
        ${fileRow("src/relay/reply.rs", 21, 9)}
        ${fileRow("src/relay/normalize.rs", 6, 3)}
        ${fileRow("src/relay/tests.rs", 11, 0, "A")}
        <div class="a-label" style="margin-top:14px">Ringkasan agen</div>
        <p class="sum">ACK izin sekarang dipotong setelah 800 ms bila notch tidak menjawab. Satu tes baru untuk timeout.</p>
      </div>
      <div class="rv-diff">
        <div class="dh">relay/reply.rs</div>
<pre><i>  42</i>  let ack = notch.wait(id);
<i>  43</i> <b class="del">-  if ack.is_none() { return; }</b>
<i>  43</i> <b class="add">+  let ack = timeout(Duration::from_millis(800), ack)</b>
<i>  44</i> <b class="add">+      .await</b>
<i>  45</i> <b class="add">+      .unwrap_or(Ack::Terminal);</b>
<i>  46</i>  reply.send(ack)?;</pre>
      </div>
    </div>
    <div class="rv-acts">
      <span class="a-btn pri">${ICON(I.merge)}Gabung ke main</span>
      <span class="a-btn">${ICON(I.pr)}Buat pull request</span>
      <span class="a-btn">${ICON(I.term)}Buka di terminal</span>
      <span class="fill"></span>
      <span class="a-btn danger ghost">${ICON(I.trash)}Buang worktree</span>
    </div>
    <p class="rv-note">Setelah digabung, worktree dan branch-nya dihapus. Sesi agen tetap ada di sidebar.</p>
  </div>
`, side("hr"));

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

const first = `
  ${you("lanjutkan backup dlmodule, simpan ke folder backup dengan checksum", "10.42")}
  ${turn("cc", "Claude Code", "10.42", `${steps(`<span class="cnt">6 langkah</span>${chips([I.file, "Baca 2 file"], [I.edit, "Ubah 2 file · +24 −3"], [I.term, "1 perintah"])}`)}
    <div class="ans"><p>Manifest kini menyimpan <code>md5</code> tiap entri; <code>backup.rs</code> menulis ke <code>backup/</code> dengan nama bertanggal.</p></div>`)}`;
const second = (open) => `
  ${you("kartu harga di HP berantakan, rapikan jaraknya jadi 24px", "10.51")}
  ${turn("cc", "Claude Code", "10.51", `${look}
    ${steps(`<span class="cnt">3 langkah</span>${chips([I.search, "Cari 1"], [I.edit, "Ubah pricing.css · +6 −6"])}`, open ? `<div class="st-list">${st(I.search, "Cari", "\"card-gap\" di web/")}${st(I.edit, "Ubah", "web/pricing.css", `<span class="add">+6</span><span class="del">−6</span>`)}${st(I.eye, "Lihat", "web/pricing.html · 390px", `<span class="src">MCP</span>`)}</div>` : "")}
    <div class="ans"><p>Jarak antar-kartu sekarang 24px di layar HP; padding dalam kartu tetap 16px.</p></div>`)}`;
const thread = first + second(false);


// C1 · The conversation, as a chat: bubbles for the owner, the agent's turn with folded steps, a live "working" line.
page("c1-chat-percakapan.html", "Chat · C1 — percakapan lebih rapi", `
  <div class="col" style="flex:1">
    <div class="cell" style="flex:1">${strip(tab("cc", "Native dlmodule", true), true).replace('<span class="on">Terminal</span><span>Chat</span>', '<span>Terminal</span><span class="on">Chat</span>')}
      <div class="chat">
        ${chatHead("cc", "Native dlmodule", "my-app", "feat/dlmodule", "bekerja", "busy", false)}
        <div class="thread">${thread}
          ${working("cc", "Edit backup.rs", "38 dtk")}
        </div>
        ${composer("Claude Code", "cc", "my-app", "feat/dlmodule")}
      </div>
    </div>
  </div>
`, side("dl"));

// C2 · The agent asks permission (a card above the box) and the Activity panel is open.
const actPanel = `<aside class="act">
  <div class="ac"><div class="ah"><b>Tugas</b><small>3/4</small></div><div class="a-bar"><i style="width:75%"></i></div>
    <div class="td done">${ICON(I.check)}Baca modul backup lama</div><div class="td done">${ICON(I.check)}Tulis manifest + checksum</div><div class="td done">${ICON(I.check)}Simpan ke folder backup</div><div class="td now"><span class="spin"></span>Jalankan cargo test</div></div>
  <div class="ac"><div class="ah"><b>File berubah</b><small>3</small></div>
    ${fileRow("manifest.rs", 18, 2)}${fileRow("backup.rs", 6, 1)}${fileRow("pricing.css", 6, 6)}</div>
  <div class="ac"><div class="ah"><b>Perintah</b><small>2</small></div><div class="cmd">${ICON(I.term)}<code>cargo check -p band-tool</code><span class="okk">✓</span></div><div class="cmd">${ICON(I.term)}<code>cargo test -p band-tool</code><span class="spin"></span></div></div>
  <div class="ac"><div class="ah"><b>Dilihat agen</b><small>2</small></div><div class="thumbs"><div class="mini sm"><b>Pilih paket</b><i></i><u></u></div><div class="mini sm"><b>Pilih paket</b><i></i><u></u></div></div></div>
</aside>`;
const askCard = `<div class="askc">${ICON(I.warn)}<div><b>Claude Code minta izin menjalankan</b><code>cargo test -p band-tool</code></div><span class="fill"></span><span class="a-btn sm ghost">Jawab di terminal</span><span class="a-btn sm">Tolak</span><span class="a-btn sm ok">Izinkan</span></div>`;
page("c2-chat-izin-aktivitas.html", "Chat · C2 — minta izin + panel aktivitas", `
  <div class="col" style="flex:1">
    <div class="cell" style="flex:1">${strip(tab("cc", "Native dlmodule", true), true).replace('<span class="on">Terminal</span><span>Chat</span>', '<span>Terminal</span><span class="on">Chat</span>')}
      <div class="chat with-act">
        <div class="chat-main">
          ${chatHead("cc", "Native dlmodule", "my-app", "feat/dlmodule", "minta izin", "warn", true)}
          <div class="thread">${second(true)}</div>
          ${composer("Claude Code", "cc", "my-app", "feat/dlmodule", askCard)}
        </div>
        ${actPanel}
      </div>
    </div>
  </div>
`, side("dl"));

// C3 · Chat in half a window, beside the terminal of another session (split).
page("c3-chat-setengah-layar.html", "Chat · C3 — chat di pane sempit (split)", `
  <div class="col" style="flex:1.1">
    <div class="cell" style="flex:1">${strip(tab("cx", "Rapikan batch", true))}
      <div class="pane">${term(`<b>codex</b> <i>gpt-5.5 · high</i>
<i>D:\\Dev\\my-app (refactor/batch-io)</i>

> rapikan coding_batch

<b class="ok">●</b> Ran cargo test
  <i>└ 41 passed, 0 failed</i>`)}</div>
    </div>
  </div>
  <div class="vbar"></div>
  <div class="col" style="flex:1">
    <div class="cell" style="flex:1">${strip(tab("cc", "Native dlmodule", true), true).replace('<span class="on">Terminal</span><span>Chat</span>', '<span>Terminal</span><span class="on">Chat</span>')}
      <div class="chat narrow">
        ${chatHead("cc", "Native dlmodule", "my-app", "feat/dlmodule", "bekerja", "busy", false)}
        <div class="thread">
          ${you("kartu harga di HP berantakan, rapikan jaraknya jadi 24px", "10.51")}
          ${turn("cc", "Claude Code", "10.51", `${look}${steps(`<span class="cnt">3 langkah</span>${chips([I.edit, "pricing.css · +6 −6"])}`)}<div class="ans"><p>Jarak antar-kartu sekarang 24px di layar HP.</p></div>`)}
          ${working("cc", "cargo test", "12 dtk")}
        </div>
        ${composer("Claude Code", "cc", "my-app", "feat/dlmodule")}
      </div>
    </div>
  </div>
`, side("dl"));
