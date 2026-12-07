// Writes the split-screen mockups (01–06): Windows-like drag and drop of a
// tab onto a pane's edge, Snap Layouts on the split button, Snap Assist for
// the empty sides, and resizing by the border between panes.
// Usage: node make-split.mjs, then render with render-mockups.mjs.
import { writeFileSync } from "node:fs";

const ICON = (d, cls = "i") => `<svg class="${cls}" viewBox="0 0 24 24">${d.split("|").map((p) => `<path d="${p}"/>`).join("")}</svg>`;
const RAIL = [
  "M4 5h16v14H4z|M7 9l3 3-3 3|M12 15h5", "M8 6l-6 6 6 6|M16 6l6 6-6 6", "M3 4h6v5H3z|M15 15h6v5h-6z|M6 9v6h9",
  "M4 4h16v16H4z|M4 9h16|M9 9v11", "M6 3h9l4 4v14H6z|M14 3v5h5|M9 12h7|M9 16h7",
  "M4 6h4v4H4z|M10 8h4|M16 6h4v4h-4z|M18 10v4|M16 14h4v4h-4z|M14 16h-4|M4 14h4v4H4z",
  "M4 4h4v16H4z|M10 4h4v10h-4z|M16 4h4v7h-4z", "M8 2v5|M16 2v5|M5 7h14v4a7 7 0 0 1-14 0z|M12 18v4",
  "M12 8V4H8|M4 8h16v12H4z|M9 13h.01|M15 13h.01", "M12 3v4|M12 17v4|M3 12h4|M17 12h4|M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z",
  "M4 19h16|M7 16v-5|M12 16V7|M17 16v-8",
];
const SPLIT_R = "M4 4h16v16H4z|M12 4v16";
const SPLIT_D = "M4 4h16v16H4z|M4 12h16";

// ── Sessions ────────────────────────────────────────────────────────────
const S = {
  dl: { a: "cc", t: "Native dlmodule", ws: "my-app", br: "feat/dlmodule", st: "bekerja · Edit backup.rs", tone: "busy", ago: "2m" },
  rb: { a: "cx", t: "Rapikan batch", ws: "my-app", br: "refactor/batch-io", st: "minta izin · cargo test", tone: "warn", ago: "5m" },
  hr: { a: "oc", t: "Review hook relay", ws: "my-app", br: "main", st: "menunggu input", tone: "", ago: "18m" },
  t3: { a: "ps", t: "Terminal 3", ws: "my-app", br: "main", st: "menunggu input", tone: "", ago: "20m" },
  fl: { a: "ps", t: "flutter run", ws: "jarwo-mobile", br: "main", st: "menunggu input", tone: "", ago: "3j" },
};
const agent = (a) => `<span class="a-agent ${a}">${a.toUpperCase()}</span>`;

// What each terminal shows (short lines: a narrow pane must not clip them).
const SCREEN = {
  dl: `<b class="cc">✻ Claude Code</b> <i>v2.4.12</i>
<i>D:\\Dev\\my-app (feat/dlmodule)</i>

> lanjutkan backup dlmodule

<b class="ok">●</b> Update(src/backup.rs)
  <i>└ 24 baris ditambah, 3 dihapus</i>
  <b class="ok">+ let sum = md5(&bytes);</b>
  <b class="err">- fs::write(out, bytes)?;</b>

<b class="cc">✻ Menulis manifest</b> <i>(38s)</i>`,
  rb: `<b>codex</b> <i>gpt-5.5 · high</i>
<i>D:\\Dev\\my-app (refactor/batch-io)</i>

> rapikan coding_batch

<b class="ok">●</b> Ran cargo test
  <i>└ 41 passed, 0 failed</i>
<b class="warn">? Izinkan cargo fmt --all</b>
  <i>[y] ya   [n] tidak</i>`,
  hr: `<b class="ok">opencode</b> <i>1.3.0</i>
<i>D:\\Dev\\my-app (main)</i>

> review hook relay

<b class="ok">●</b> Read relay/reply.rs
<b class="ok">●</b> 2 catatan untuk kamu
<i>menunggu input</i>`,
  t3: `<i>PS D:\\Dev\\my-app></i> git status
<i>On branch main</i>
<i>nothing to commit</i>
<i>PS D:\\Dev\\my-app></i> _`,
  fl: `<i>PS D:\\Dev\\jarwo-mobile></i> flutter run
<i>Launching on Windows</i>
<b class="ok">√</b> Built app.exe
<i>r Hot reload · q Quit</i>`,
};
const term = (id) => `<pre class="term">${SCREEN[id]}</pre>`;

// ── Parts ───────────────────────────────────────────────────────────────
const tab = (id, on = false, cls = "") => `<div class="tab${on ? " on" : ""} ${cls}">${agent(S[id].a)}<span>${S[id].t}</span><span class="x">✕</span></div>`;
const splitBtns = (hot = false) => `<span class="splits"><span class="sp-btn${hot ? " hot" : ""}">${ICON(SPLIT_R)}</span><span class="sp-btn">${ICON(SPLIT_D)}</span></span>`;
const caps = `<span class="caps"><span>—</span><span>☐</span><span>✕</span></span>`;
const acts = (files) => `${files ? `<span class="chip">‹› File <b>${files}</b></span>` : ""}<span class="a-seg"><span class="on">Terminal</span><span>Chat</span></span>`;
/** A group's tab strip: tabs, "+", the session actions, split buttons, and the window buttons on the last one. */
const strip = ({ tabs, last = false, files = 0, hot = false, marker = -1, drop = false }) => {
  const list = tabs.map(([id, on, cls], i) => (i === marker ? `<span class="ins"></span>` : "") + tab(id, on, cls)).join("") + (marker === tabs.length ? `<span class="ins"></span>` : "");
  return `<div class="tabs${drop ? " drop" : ""}">${list}<span class="tab plus">+</span><span class="fill"></span>${acts(files)}${splitBtns(hot)}${last ? caps : ""}</div>`;
};
/** The lower pane's foot (as today: title, agent, close). */
const foot = (id) => `<div class="foot">${agent(S[id].a)}<b>${S[id].t}</b><span>${S[id].ws} · ${S[id].br}</span><span class="fill"></span><span class="x">✕</span></div>`;
const pane = (id, { focus = false, below = false, dim = false, extra = "" } = {}) => `<div class="pane${focus ? " focus" : ""}${dim ? " dim" : ""}">${term(id)}${below ? foot(id) : ""}${extra}</div>`;
const snap = (cls, label, icon) => `<div class="snap ${cls}"><span class="snap-l">${ICON(icon)}${label}</span></div>`;
const vbar = (cls = "") => `<div class="vbar ${cls}"><i></i></div>`;
const hbar = (cls = "") => `<div class="hbar ${cls}"><i></i></div>`;

const side = (active, dragging = "") => `<aside class="side">
  <div class="brand"><span class="logo">J</span>Jarwo Terminal</div>
  <div class="m-sidebtn">＋ Sesi baru<span class="r"><span class="a-kbd">Ctrl T</span></span></div>
  <div class="m-sidebtn">Cari sesi<span class="r"><span class="a-kbd">Ctrl K</span></span></div>
  <div class="sec a-label">Sesi · 5 jalan</div>
  ${Object.entries(S).map(([id, s]) => `<div class="sess${id === active ? " on" : ""}${id === dragging ? " lifted" : ""}">
    <div class="sess-t"><span class="a-dot ${s.tone}"></span><b>${s.t}</b><small>${s.ago}</small></div>
    <div class="sess-w"><span class="ws">${s.ws}</span><span>${s.br}</span></div>
    <div class="sess-s ${s.tone}">${s.st}</div>
    <div>${agent(s.a)}</div>
  </div>`).join("")}
</aside>`;

const rail = `<nav class="rail">${RAIL.map((d, i) => `<div class="ri${i === 0 ? " on" : ""}">${ICON(d)}</div>`).join("")}<div class="fill"></div><div class="ri">${ICON("M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z|M12 2v3|M12 19v3|M2 12h3|M19 12h3")}</div></nav>`;
const status = `<footer class="t-status">${agent("cc")}<span>78% 5j</span>${agent("cx")}<span>31% 5j</span><span>5 sesi jalan · 1 bekerja · 1 minta izin</span><span class="fill"></span><span>my-app · feat/dlmodule</span></footer>`;

const CSS = `
.win { display: grid; grid-template-columns: 46px 250px 1fr; grid-template-rows: 1fr 26px; height: 100vh; }
.fill { flex: 1; }
.rail { grid-row: 1; background: var(--side); border-right: 1px solid var(--line); display: flex; flex-direction: column; align-items: center; gap: 4px; padding: 8px 0; color: var(--dim); }
.rail .ri { width: 32px; height: 32px; border-radius: var(--r-2); display: grid; place-items: center; }
.rail .ri.on { background: var(--card-2); color: var(--text); }
.side { background: var(--side); border-right: 1px solid var(--line); padding: 10px; display: flex; flex-direction: column; gap: 4px; overflow: hidden; }
.side .brand { display: flex; align-items: center; gap: 8px; height: 28px; padding: 0 6px; font-weight: 700; margin-bottom: 4px; }
.side .logo { width: 20px; height: 20px; border-radius: 6px; background: var(--card-2); display: grid; place-items: center; font-size: 11px; }
.side .sec { padding: 12px 6px 4px; }
.sess { display: grid; gap: 3px; padding: 8px 10px; border-radius: var(--r-3); }
.sess.on { background: var(--card); box-shadow: inset 0 0 0 1px var(--line); }
.sess.lifted { opacity: .45; box-shadow: inset 0 0 0 1px dashed var(--line-2); outline: 1px dashed var(--line-2); outline-offset: -1px; }
.sess-t { display: flex; align-items: center; gap: 8px; } .sess-t b { font-size: 12.5px; font-weight: 600; } .sess-t small { margin-left: auto; color: var(--dim); font-size: 11px; }
.sess-w { display: flex; gap: 6px; font-size: 11px; color: var(--muted); padding-left: 15px; } .sess-w .ws { background: var(--card-2); border-radius: 4px; padding: 0 5px; color: var(--text); }
.sess-s { font-size: 11px; color: var(--dim); padding-left: 15px; } .sess-s.busy { color: var(--busy); } .sess-s.warn { color: var(--warn); }
.sess > div:last-child { padding-left: 15px; }
.t-status { grid-column: 1 / -1; display: flex; align-items: center; gap: 12px; padding: 0 12px; border-top: 1px solid var(--line); background: var(--side); color: var(--muted); font-size: 11px; }

.t-page { position: relative; display: flex; flex-direction: row; min-width: 0; min-height: 0; overflow: hidden; background: var(--bg); }
.col { position: relative; display: flex; flex-direction: column; min-width: 0; min-height: 0; }
.cell { position: relative; display: flex; flex-direction: column; min-height: 0; }
.tabs { display: flex; align-items: stretch; height: 36px; flex: none; background: var(--side); border-bottom: 1px solid var(--line); min-width: 0; }
.tabs.drop { box-shadow: inset 0 -2px 0 var(--accent); background: color-mix(in srgb, var(--side) 80%, var(--accent) 12%); }
.tab { display: flex; align-items: center; gap: 8px; padding: 0 12px; border-right: 1px solid var(--line); color: var(--muted); font-size: 12.5px; white-space: nowrap; flex: none; }
.tab.on { background: var(--bg); color: var(--text); font-weight: 600; box-shadow: inset 0 2px 0 var(--accent); }
.tab .x { color: var(--dim); font-size: 11px; }
.tab.plus { padding: 0 12px; color: var(--muted); border-right: 0; }
.tab.gone { opacity: .35; }
.ins { width: 2px; margin: 6px -1px; background: var(--accent); border-radius: 2px; box-shadow: 0 0 0 3px rgb(135 153 171 / .25); flex: none; }
.chip { display: inline-flex; align-items: center; gap: 6px; align-self: center; height: 24px; padding: 0 9px; border-radius: 7px; background: var(--card); font-size: 11.5px; white-space: nowrap; box-shadow: inset 0 0 0 1px rgb(127 183 224 / .45); margin-right: 8px; }
.chip b { color: var(--warn); font: 700 10.5px var(--mono); }
.tabs .a-seg { align-self: center; margin-right: 6px; flex: none; }
.splits { display: flex; align-items: center; gap: 2px; padding: 0 6px; flex: none; }
.sp-btn { width: 26px; height: 26px; border-radius: 6px; display: grid; place-items: center; color: var(--muted); }
.sp-btn.hot { background: var(--card-2); color: var(--text); box-shadow: inset 0 0 0 1px var(--line-2); }
.caps { display: flex; align-items: center; gap: 20px; padding: 0 16px 0 10px; color: var(--muted); font-size: 12px; flex: none; }
.pane { position: relative; flex: 1; min-height: 0; padding: 10px 12px; display: flex; flex-direction: column; }
.pane.focus { box-shadow: inset 0 0 0 1px rgb(135 153 171 / .45); }
.pane.dim > .term { opacity: .5; }
.term { margin: 0; flex: 1; font: 12.5px/1.6 var(--mono); color: #cfcfd6; white-space: pre-wrap; overflow: hidden; }
.term i { color: var(--dim); font-style: normal; } .term b { font-weight: 500; }
.term .cc { color: var(--cc); } .term .ok { color: var(--ok); } .term .err { color: var(--err); } .term .warn { color: var(--warn); }
.foot { display: flex; align-items: center; gap: 8px; height: 30px; flex: none; margin: 0 -12px -10px; padding: 0 12px; border-top: 1px solid var(--line); background: var(--side); font-size: 12px; color: var(--muted); white-space: nowrap; }
.foot b { color: var(--text); font-weight: 600; }

/* The borders between panes: a thin line, a wide grab area; hovered or dragged it turns accent with a grip. */
.vbar { position: relative; width: 1px; flex: none; background: var(--line); }
.hbar { position: relative; height: 1px; flex: none; background: var(--line); }
.vbar.hot { width: 3px; margin: 0 -1px; background: var(--accent); z-index: 3; }
.hbar.hot { height: 3px; margin: -1px 0; background: var(--accent); z-index: 3; }
.vbar.hot i, .hbar.hot i { position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%); border-radius: 99px; background: var(--text); box-shadow: 0 0 0 3px var(--bg); }
.vbar.hot i { width: 5px; height: 34px; } .hbar.hot i { width: 34px; height: 5px; }
.size-tip { position: absolute; z-index: 6; display: flex; align-items: center; gap: 10px; padding: 6px 10px; border-radius: var(--r-3); background: var(--card-2); border: 1px solid var(--line-2); font-size: 12px; white-space: nowrap; box-shadow: 0 8px 24px rgb(0 0 0 / .45); }
.size-tip b { font: 700 12px var(--mono); } .size-tip small { color: var(--dim); font-size: 11px; }

/* Windows-like snap preview: a frosted rounded area where the tab will land. */
.snap { position: absolute; z-index: 4; border-radius: 12px; align-content: start; padding-top: 18%; background: rgb(135 153 171 / .16); border: 2px solid rgb(170 186 202 / .85); backdrop-filter: blur(3px); box-shadow: 0 0 0 1px rgb(0 0 0 / .4), 0 18px 50px rgb(0 0 0 / .35); display: grid; place-items: center; }
.snap-l { display: inline-flex; align-items: center; gap: 8px; padding: 8px 14px; border-radius: 99px; background: rgb(13 13 16 / .85); border: 1px solid var(--line-2); font-weight: 600; font-size: 12.5px; white-space: nowrap; }
.snap.r { top: 6px; right: 8px; bottom: 8px; width: calc(50% - 12px); }
.snap.b { left: 6px; right: 8px; bottom: 8px; height: calc(50% - 12px); }
.snap.c { inset: 6px; background: rgb(135 153 171 / .10); border-style: dashed; }

/* The tab being dragged, under the pointer. */
.drag-tab { position: absolute; z-index: 8; display: flex; align-items: center; gap: 8px; height: 32px; padding: 0 12px; border-radius: var(--r-3); background: var(--card-2); border: 1px solid var(--line-2); font-weight: 600; font-size: 12.5px; white-space: nowrap; box-shadow: 0 14px 36px rgb(0 0 0 / .55); transform: rotate(-1.5deg); }
.drag-tab small { color: var(--dim); font-weight: 400; font-size: 11px; }
.cursor { position: absolute; z-index: 9; width: 18px; height: 22px; }
.hint { position: absolute; z-index: 7; left: 50%; top: 52px; transform: translateX(-50%); display: flex; align-items: center; gap: 14px; padding: 7px 14px; border-radius: 99px; background: var(--card-2); border: 1px solid var(--line-2); font-size: 12px; color: var(--muted); white-space: nowrap; box-shadow: 0 8px 24px rgb(0 0 0 / .45); }
.hint b { color: var(--text); font-weight: 600; }
.hint .sep { width: 1px; height: 14px; background: var(--line-2); }

/* Snap Layouts: the flyout on the split button, like Windows 11's on maximize. */
.flyout { position: absolute; z-index: 8; width: 372px; padding: 14px; border-radius: 12px; background: var(--card); border: 1px solid var(--line-2); box-shadow: 0 18px 50px rgb(0 0 0 / .55); display: grid; gap: 12px; }
.flyout .h { display: flex; align-items: baseline; gap: 8px; } .flyout .h b { font-size: 13px; } .flyout .h small { color: var(--dim); font-size: 11.5px; }
.lays { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; }
.lay { display: grid; gap: 3px; padding: 4px; height: 62px; border-radius: 8px; background: var(--surface); border: 1px solid var(--line); }
.lay i { border-radius: 4px; background: var(--card-2); border: 1px solid var(--line-2); }
.lay i.hot { background: rgb(135 153 171 / .55); border-color: #c4d0dc; }
.lay.off { opacity: .4; }
.lay.c2 { grid-template-columns: 1fr 1fr; } .lay.c3 { grid-template-columns: 1fr 1fr 1fr; } .lay.r2 { grid-template-rows: 1fr 1fr; }
.lay.l12 { grid-template-columns: 1fr 1fr; grid-template-rows: 1fr 1fr; } .lay.l12 i:first-child { grid-row: 1 / 3; }
.lay.g4 { grid-template-columns: 1fr 1fr; grid-template-rows: 1fr 1fr; }
.lay.c64 { grid-template-columns: 1.6fr 1fr; }
.flyout .note { color: var(--dim); font-size: 11.5px; line-height: 1.45; }

/* Snap Assist: the sides left empty after a layout is picked offer the open sessions. */
.assist { flex: 1; min-height: 0; display: flex; flex-direction: column; gap: 10px; padding: 14px; background: color-mix(in srgb, var(--bg) 70%, var(--surface)); border: 2px dashed rgb(135 153 171 / .45); border-radius: 12px; margin: 8px; }
.assist.hot { border-style: solid; border-color: rgb(170 186 202 / .85); background: rgb(135 153 171 / .08); }
.assist .h { display: flex; align-items: center; gap: 8px; font-size: 12.5px; } .assist .h b { font-weight: 600; } .assist .h small { color: var(--dim); font-size: 11.5px; margin-left: auto; }
.picks { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
.pick { display: grid; gap: 6px; padding: 8px 10px; border-radius: var(--r-3); background: var(--card); border: 1px solid var(--line); min-width: 0; }
.pick.on { border-color: var(--text); }
.pick .top { display: flex; align-items: center; gap: 8px; font-size: 12px; font-weight: 600; white-space: nowrap; }
.pick .w { color: var(--dim); font-size: 11px; white-space: nowrap; }
.pick pre { margin: 0; height: 34px; overflow: hidden; font: 10px/1.6 var(--mono); color: var(--dim); background: var(--bg); border-radius: 4px; padding: 2px 6px; white-space: pre; }
.assist .new { display: flex; gap: 8px; }
.ribbon { left: 58px; bottom: 40px; max-width: 232px; flex-wrap: wrap; border-radius: 12px; } .ribbon b { white-space: normal; }
`;

const CURSOR = `<svg class="cursor" viewBox="0 0 18 22"><path d="M1 1l15 9-7 1.5L6 20z" fill="#fff" stroke="#000" stroke-width="1.2" stroke-linejoin="round"/></svg>`;

const page = (file, variant, center, { active = "dl", dragging = "" } = {}) => writeFileSync(new URL(file, import.meta.url), `<!doctype html><html lang="id"><head><meta charset="utf-8"><link rel="stylesheet" href="atomic.css"><style>${CSS}</style></head>
<body>
<div class="win">
  ${rail}
  ${side(active, dragging)}
  <main class="t-page">${center}</main>
  ${status}
</div>
<div class="ribbon">${variant.split("·")[0].trim()}<b>${variant.split("·")[1].trim()}</b></div>
</body></html>
`);

const hint = (what) => `<div class="hint">${what}<span class="sep"></span><span>Tepi pane = <b>bagi</b></span><span>Tengah = <b>jadi tab</b></span><span class="sep"></span><span><span class="a-kbd">Esc</span> batal</span></div>`;

// 01 · Drag a tab to the right edge: the right half lights up, like Windows Snap.
page("01-seret-tab-ke-kanan.html", "Split · 1 — seret tab ke tepi kanan", `
  <div class="col" style="flex:1">
    <div class="cell" style="flex:1">${strip({ tabs: [["dl", true], ["rb", false, "gone"], ["hr"]], last: true, files: 4 })}
      ${pane("dl", { focus: true, dim: true, extra: snap("r", "Bagi ke kanan", SPLIT_R) })}
    </div>
  </div>
  ${hint("<b>Rapikan batch</b>")}
  <div class="drag-tab" style="left:${1080 - 296}px;top:470px">${agent("cx")}Rapikan batch<small>my-app</small></div>
  <div style="position:absolute;left:${1092 - 296}px;top:492px">${CURSOR}</div>
`, { active: "dl" });

// 02 · Two panes; a session dragged from the sidebar onto the bottom of the right pane.
page("02-seret-sesi-ke-bawah.html", "Split · 2 — seret sesi dari sidebar ke bawah", `
  <div class="col" style="flex:1">
    <div class="cell" style="flex:1">${strip({ tabs: [["dl", true], ["hr"]] })}${pane("dl")}</div>
  </div>
  ${vbar()}
  <div class="col" style="flex:1">
    <div class="cell" style="flex:1">${strip({ tabs: [["rb", true]], last: true })}
      ${pane("rb", { focus: true, dim: true, extra: snap("b", "Bagi ke bawah", SPLIT_D) })}
    </div>
  </div>
  ${hint("<b>Terminal 3</b> dari sidebar")}
  <div class="drag-tab" style="left:${980 - 296}px;top:680px">${agent("ps")}Terminal 3<small>my-app</small></div>
  <div style="position:absolute;left:${992 - 296}px;top:702px">${CURSOR}</div>
`, { active: "rb", dragging: "t3" });

// 03 · Dropped in the middle of another pane: it joins that pane's tabs, at the marker.
page("03-lepas-di-tengah-jadi-tab.html", "Split · 3 — lepas di tengah = jadi tab", `
  <div class="col" style="flex:1">
    <div class="cell" style="flex:1">${strip({ tabs: [["dl", true], ["hr", false, "gone"]] })}${pane("dl")}</div>
  </div>
  ${vbar()}
  <div class="col" style="flex:1">
    <div class="cell" style="flex:1">${strip({ tabs: [["rb", true]], last: true, marker: 1, drop: true })}
      ${pane("rb", { dim: true, extra: snap("c", "Jadikan tab di pane ini", "M4 6h7v4H4z|M4 10h16v10H4z") })}
    </div>
  </div>
  ${hint("<b>Review hook relay</b>")}
  <div class="drag-tab" style="left:${1080 - 296}px;top:520px">${agent("oc")}Review hook relay<small>my-app</small></div>
  <div style="position:absolute;left:${1092 - 296}px;top:542px">${CURSOR}</div>
`, { active: "rb" });

// 04 · Result of 02, and resizing: drag the border; the sizes show while dragging; double-click = equal.
page("04-geser-batas-ukuran.html", "Split · 4 — geser batas untuk ubah ukuran", `
  <div class="col" style="flex:1.45">
    <div class="cell" style="flex:1">${strip({ tabs: [["dl", true], ["hr"]] })}${pane("dl", { focus: true })}</div>
  </div>
  ${vbar("hot")}
  <div class="col" style="flex:1">
    <div class="cell" style="flex:1.3">${strip({ tabs: [["rb", true]], last: true })}${pane("rb")}</div>
    ${hbar()}
    <div class="cell" style="flex:1">${pane("t3", { below: true })}</div>
  </div>
  <div class="size-tip" style="left:${1018 - 296 - 70}px;top:360px"><b>59%</b><span style="color:var(--dim)">│</span><b>41%</b><small>klik dua kali = sama rata</small></div>
  <div style="position:absolute;left:${1018 - 296 + 6}px;top:400px">${ICON("M8 12h8|M5 9l-3 3 3 3|M19 9l3 3-3 3")}</div>
`, { active: "dl" });

// 05 · Snap Layouts: hover the split button, pick where this session goes.
const lay = (cls, n, hot = -1, off = false) => `<div class="lay ${cls}${off ? " off" : ""}">${Array.from({ length: n }, (_, i) => `<i${i === hot ? ' class="hot"' : ""}></i>`).join("")}</div>`;
page("05-snap-layouts.html", "Split · 5 — Snap Layouts di tombol bagi", `
  <div class="col" style="flex:1">
    <div class="cell" style="flex:1">${strip({ tabs: [["dl", true], ["rb"], ["hr"]], last: true, files: 4, hot: true })}${pane("dl", { focus: true })}</div>
  </div>
  <div class="flyout" style="right:150px;top:40px">
    <div class="h"><b>Tata letak</b><small>pilih tempat untuk Native dlmodule</small></div>
    <div class="lays">
      ${lay("c2", 2)}${lay("c64", 2)}${lay("c3", 3)}
      ${lay("r2", 2)}${lay("l12", 3)}${lay("g4", 4, 0)}
    </div>
    <div class="note">Sisi yang kosong menawarkan sesi yang sedang terbuka. Tahan <span class="a-kbd">Shift</span> saat menyeret tab untuk menampilkan pilihan ini juga.</div>
  </div>
  <div style="position:absolute;left:900px;top:170px">${CURSOR}</div>
`, { active: "dl" });

// 06 · Snap Assist: 2×2 picked; the other three sides offer sessions to fill them.
const pick = (id, on = false) => `<div class="pick${on ? " on" : ""}"><div class="top">${agent(S[id].a)}${S[id].t}</div><div class="w">${S[id].ws} · ${S[id].br}</div><pre>${SCREEN[id].replace(/<[^>]+>/g, "").split("\n").slice(3, 5).join("\n")}</pre></div>`;
const assist = (hot, title, picks) => `<div class="assist${hot ? " hot" : ""}"><div class="h">${ICON("M4 4h16v16H4z|M12 4v16|M4 12h16")}<b>${title}</b><small>3 sisi kosong</small></div><div class="picks">${picks}</div><div class="new"><span class="a-btn sm">＋ Sesi baru di sini</span><span class="a-btn sm ghost">Biarkan kosong</span></div></div>`;
page("06-snap-assist.html", "Split · 6 — Snap Assist isi sisi kosong", `
  <div class="col" style="flex:1">
    <div class="cell" style="flex:1">${strip({ tabs: [["dl", true]], files: 4 })}${pane("dl", { focus: true })}</div>
    ${hbar()}
    <div class="cell" style="flex:1">${assist(false, "Sisi kiri bawah", pick("t3") + pick("fl"))}</div>
  </div>
  ${vbar()}
  <div class="col" style="flex:1">
    <div class="cell" style="flex:1">${assist(true, "Pilih sesi untuk kanan atas", pick("rb", true) + pick("hr") + pick("t3") + pick("fl"))}</div>
    ${hbar()}
    <div class="cell" style="flex:1">${assist(false, "Sisi kanan bawah", pick("hr") + pick("t3"))}</div>
  </div>
`, { active: "dl" });
