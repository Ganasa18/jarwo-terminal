// Git pane, redesigned around a diff viewer (GitKraken-like layout, the app's
// own theme): a file header (path, who changed it, Edit, state badge, File /
// Diff view, Blame, History, include), then Hunk / Split / Inline.
// Usage: node build.mjs, then render with mock-render.mjs.
import { writeFileSync } from "node:fs";

const ICON = (d, cls = "i") => `<svg class="${cls}" viewBox="0 0 24 24">${d.split("|").map((p) => `<path d="${p}"/>`).join("")}</svg>`;
const I = {
  branch: "M6 3v12|M18 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6z|M6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6z|M18 9a9 9 0 0 1-9 9",
  git: "M12 3l9 9-9 9-9-9z|M12 8v5|M12 13l3 3",
  commit: "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z|M2 12h6|M16 12h6",
  pr: "M6 3v12|M6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6z|M18 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6z|M18 15V8a3 3 0 0 0-3-3h-4|M13 2l-2 3 2 3",
  check: "M5 12l5 5 9-10", up: "M12 19V5|M6 11l6-6 6 6", down: "M6 9l6 6 6-6", upc: "M6 15l6-6 6 6",
  code: "M8 6l-6 6 6 6|M16 6l6 6-6 6", spark: "M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z",
  x: "M6 6l12 12|M18 6L6 18", plus: "M12 5v14|M5 12h14", minus: "M5 12h14", dots: "M5 12h.01|M12 12h.01|M19 12h.01",
  refresh: "M20 11a8 8 0 1 0-2.3 5.7|M20 4v7h-7", hist: "M3 12a9 9 0 1 0 3-6.7|M3 4v4h4|M12 7v5l3 2",
  blame: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8z|M4 21a8 8 0 0 1 16 0", file: "M6 3h9l4 4v14H6z|M14 3v5h5",
  edit: "M4 20h4L19 9l-4-4L4 16z|M13 7l4 4", expand: "M12 4v6|M9 7l3-3 3 3|M12 20v-6|M9 17l3 3 3-3",
  term: "M4 5h16v14H4z|M7 9l3 3-3 3|M12 15h5", copy: "M8 8h12v12H8z|M4 16V4h12",
};
const RAIL = ["M4 5h16v14H4z|M7 9l3 3-3 3|M12 15h5", "M8 6l-6 6 6 6|M16 6l6 6-6 6", "M3 4h6v5H3z|M15 15h6v5h-6z|M6 9v6h9", "M4 4h16v16H4z|M4 9h16|M9 9v11", "M6 3h9l4 4v14H6z|M14 3v5h5|M9 12h7|M9 16h7", "M4 6h4v4H4z|M10 8h4|M16 6h4v4h-4z|M18 10v4|M16 14h4v4h-4z|M14 16h-4|M4 14h4v4H4z", "M4 4h4v16H4z|M10 4h4v10h-4z|M16 4h4v7h-4z", "M12 8V4H8|M4 8h16v12H4z|M9 13h.01|M15 13h.01", "M4 19h16|M7 16v-5|M12 16V7|M17 16v-8"];
const agent = (a, t = a.toUpperCase()) => `<span class="a-agent ${a}">${t}</span>`;
const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
// [[word]] marks the words that changed inside a changed line.
const code = (s) => esc(s).replace(/\[\[(.*?)\]\]/g, "<mark>$1</mark>");
const plain = (s) => s.replace(/\[\[|\]\]/g, "");

// ── The file: rows of the diff, old number / new number / kind ────────────
// k: " " same, "+" added, "-" removed, "~" changed (old text a, new text b).
const HUNKS = [
  { head: "@@ -28,8 +28,11 @@ pub fn save(entry: &Entry)", rows: [
    [28, 28, " ", "pub fn save(entry: &Entry) -> Result<PathBuf> {"],
    [29, 29, " ", "    let root = config::data_dir()?;"],
    [30, 30, " ", "    let dir = root.join(\"backup\");"],
    [0, 31, "+", "    let stamp = Local::now().format(\"%Y%m%d\");"],
    [31, 32, "~", "    let name = [[entry.name.clone()]];", "    let name = [[format!(\"{}-{stamp}\", entry.name)]];"],
    [32, 33, " ", "    fs::create_dir_all(&dir)?;"],
    [0, 34, "+", "    let sum = checksum::md5(&entry.bytes);"],
    [33, 35, " ", "    fs::write(dir.join(&name), &entry.bytes)?;"],
    [0, 36, "+", "    manifest.add(&name, &sum)?;"],
    [34, 37, " ", "    Ok(dir.join(name))"],
    [35, 38, " ", "}"],
  ] },
  { gap: 22 },
  { head: "@@ -58,8 +61,10 @@ pub fn restore(name: &str)", rows: [
    [58, 61, " ", "pub fn restore(name: &str) -> Result<Entry> {"],
    [59, 62, " ", "    let path = backup_dir()?.join(name);"],
    [60, 63, "~", "    if !path.[[exists()]] {", "    if !path.[[try_exists()?]] {"],
    [61, 64, " ", "        bail!(\"no backup named {name}\");"],
    [62, 65, " ", "    }"],
    [63, 66, " ", "    let bytes = fs::read(&path)?;"],
    [0, 67, "+", "    let want = manifest::sum_of(name)?;"],
    [0, 68, "+", "    ensure!(checksum::md5(&bytes) == want, \"backup {name} is damaged\");"],
    [64, 69, " ", "    Ok(Entry { name: name.into(), bytes })"],
    [65, 70, " ", "}"],
  ] },
];
// Lines of the new file around the first change, for Inline and File view.
const TOP = [
  [20, "use crate::{checksum, config, manifest};"], [21, "use chrono::Local;"], [22, "use std::{fs, path::PathBuf};"], [23, ""],
  [24, "/// Writes one entry under data/backup, named by date,"], [25, "/// and records its md5 in the manifest."], [26, "#[tracing::instrument(skip(entry))]"], [27, ""],
];
const AFTER = [
  [39, ""], [40, "/// Lists the backups, newest first."], [41, "pub fn list() -> Result<Vec<String>> {"],
  [42, "    let mut names: Vec<_> = fs::read_dir(backup_dir()?)?"], [43, "        .filter_map(|e| e.ok())"],
  [44, "        .map(|e| e.file_name().to_string_lossy().into_owned())"], [45, "        .collect();"],
  [46, "    names.sort_by(|a, b| b.cmp(a));"], [47, "    Ok(names)"], [48, "}"],
];

const num = (n) => `<span class="no">${n || ""}</span>`;
const sign = (k) => `<span class="sg">${k === "+" ? "+" : k === "-" ? "−" : ""}</span>`;
const uline = (o, n, k, t) => `<div class="dl ${k === "+" ? "add" : k === "-" ? "del" : ""}">${num(o)}${num(n)}${sign(k)}<code>${code(t) || " "}</code></div>`;
const hunkHead = (h, note = "") => `<div class="dh-hunk"><code>${esc(h)}</code>${note}</div>`;
const gapRow = (n, cols = 1) => `<div class="dl-gap${cols === 2 ? " two" : ""}">${ICON(I.expand)}<span>${n} unchanged lines</span></div>`;

// Unified rows: a changed line is its old line then its new one.
function unified(rows) {
  return rows.map(([o, n, k, a, b]) => k === "~" ? uline(o, 0, "-", a) + uline(0, n, "+", b) : k === "+" ? uline(0, n, "+", a) : uline(o, n, " ", a)).join("");
}

function splitView(commit = "") {
  const side = (no, k, t) => no || t !== undefined ? `<div class="sl ${k}">${num(no)}${sign(k === "add" ? "+" : k === "del" ? "-" : "")}<code>${code(t) || " "}</code></div>` : `<div class="sl none"></div>`;
  let out = "";
  for (const h of HUNKS) {
    if (h.gap) { out += gapRow(h.gap, 2); continue; }
    out += `<div class="sp-head"><code>${esc(h.head)}</code></div>`;
    for (const [o, n, k, a, b] of h.rows) {
      if (k === " ") out += side(o, "", a) + side(n, "", a);
      else if (k === "+") out += `<div class="sl none"></div>` + side(n, "add", a);
      else out += side(o, "del", a) + side(n, "add", b);
    }
  }
  return `<div class="dv-split"><div class="sp-cols"><span>Before · ${commit ? "7d0b113" : "HEAD"}</span><span>After · ${commit || "working tree"}</span></div><div class="sp-grid">${out}</div></div>`;
}

function hunkView() {
  return `<div class="dv-hunks">${HUNKS.filter((h) => !h.gap).map((h, i) => `<section class="hk">${hunkHead(h.head, `<span class="hk-n">${i === 0 ? "+4 −1" : "+3 −1"}</span>`)}<div class="dv-uni">${unified(h.rows)}</div></section>`).join(`<div class="hk-skip">${ICON(I.expand)}22 unchanged lines between</div>`)}</div>`;
}

function inlineView() {
  const top = TOP.map(([n, t]) => uline(n - 0, n, " ", t)).join("");
  const after = AFTER.map(([n, t]) => uline(n - 3, n, " ", t)).join("");
  return `<div class="dv-inline"><div class="dv-uni">${top}${unified(HUNKS[0].rows)}${after}</div><div class="mini"><i style="top:21%;height:3%" class="add"></i><i style="top:25%;height:2%" class="del"></i><i style="top:27%;height:3%" class="add"></i><i style="top:33%;height:2%" class="add"></i><i style="top:72%;height:2%" class="del"></i><i style="top:74%;height:5%" class="add"></i><b style="top:0;height:46%"></b></div></div>`;
}

// File view: the file as it is now; changed lines marked in the gutter; Blame adds who/when.
const BLAME = { 20: ["me", "G", "Ganasa18", "3 weeks ago", "Add backup module"], 24: ["cc", "CC", "Claude Code", "2 days ago", "Write backups under data/backup"], 31: ["now", "", "You", "Not committed", ""], 33: ["cc", "CC", "Claude Code", "2 days ago", "Write backups under data/backup"], 34: ["now", "", "You", "Not committed", ""], 35: ["cc", "CC", "Claude Code", "2 days ago", "Write backups under data/backup"], 36: ["now", "", "You", "Not committed", ""], 37: ["me", "G", "Ganasa18", "3 weeks ago", "Add backup module"] };
function fileView(blame) {
  const lines = [...TOP, ...HUNKS[0].rows.filter((r) => r[1]).map((r) => [r[1], plain(r[2] === "~" ? r[4] : r[3]), r[2]]), ...AFTER];
  let who = null;
  const rows = lines.map(([n, t, k = " "]) => {
    if (BLAME[n]) who = BLAME[n];
    const first = !!BLAME[n];
    const bl = !blame ? "" : `<span class="bl${first ? " first" : ""}${who[0] === "now" ? " now" : ""}">${first ? (who[0] === "now" ? `<span class="bn">${ICON(I.edit)}</span><b>Not committed yet</b>` : `${agent(who[0], who[1])}<b>${who[2]}</b><small>${who[3]}</small>`) : ""}</span>`;
    const mark = k === "+" ? "add" : k === "~" ? "mod" : "";
    return `<div class="fl">${bl}<span class="no">${n}</span><span class="gm ${mark}"></span><code>${code(t) || " "}</code></div>`;
  }).join("");
  return `<div class="dv-file${blame ? " blame" : ""}">${rows}</div>`;
}

// ── The diff viewer's header ────────────────────────────────────────────────
function viewer({ view = "diff", mode = "split", blame = false, history = false, commit = "", narrow = false }) {
  const badge = commit ? `<span class="st-badge commit">${ICON(I.commit)}${commit}</span>` : `<span class="st-badge">Unstaged</span>`;
  const who = commit ? agent("cc") : agent("cc");
  const tools = `<span class="a-seg vseg"><span${view === "file" ? ' class="on"' : ""}>${ICON(I.file)}File View</span><span${view === "diff" ? ' class="on"' : ""}>${ICON(I.code)}Diff View</span></span>
      <span class="tb${blame ? " on" : ""}">${ICON(I.blame)}Blame</span><span class="tb${history ? " on" : ""}">${ICON(I.hist)}History</span>
      ${commit ? "" : `<span class="tb ico on" title="Included in the commit">${ICON(I.check)}</span>`}`;
  const head = `<div class="dv-head${narrow ? " narrow" : ""}">
    <div class="dv-path">${ICON(I.file)}<span class="dir">src/</span><b>backup.rs</b>${who}</div>
    ${narrow ? "" : `<span class="fill"></span>`}
    <span class="a-btn sm">${ICON(I.edit)}Edit in Code</span>${badge}
    ${narrow ? `</div><div class="dv-head narrow two">${tools}` : tools}
  </div>`;
  const modes = view === "diff" ? `<span class="a-seg dmode"><span${mode === "hunk" ? ' class="on"' : ""}>Hunk</span><span${mode === "split" ? ' class="on"' : ""}${narrow ? ' class="off"' : ""}>Split</span><span${mode === "inline" ? ' class="on"' : ""}>Inline</span></span>` : `<span class="dv-note">${blame ? "Who last changed each line" : "The file as it is now · changed lines are marked"}</span>`;
  const bar = `<div class="dv-bar">${modes}${view === "diff" ? `<span class="nav"><span class="ib">${ICON(I.upc)}</span><span class="ib">${ICON(I.down)}</span><span>Change 1 of 2</span></span>` : ""}<span class="fill"></span>${narrow && view === "diff" ? "" : `<span class="dv-cap">${view === "diff" ? "Whitespace shown" : "Line 31"}</span>`}<span class="add">+7</span><span class="del">−2</span></div>`;
  const body = view === "file" ? fileView(blame) : mode === "split" ? splitView(commit) : mode === "hunk" ? hunkView() : inlineView();
  return `<div class="dv">${head}${bar}<div class="dv-body">${body}</div></div>`;
}

// ── The Git pane around it ─────────────────────────────────────────────────
const gHead = `<div class="gp-head"><span class="cd-br">${ICON(I.branch)}feat/dlmodule${ICON(I.down, "i dd")}</span><span class="a-pill">${ICON(I.up)}2 not pushed</span><span class="fill"></span>
  <span class="a-seg gtabs"><span class="on">Changes<b>5</b></span><span>History</span><span>Pull request</span></span><span class="ib">${ICON(I.refresh)}</span></div>`;
const cfile = (name, add, del, st = "M", on = true, sel = false) => `<div class="cf${sel ? " sel" : ""}${on ? "" : " off"}"><span class="a-check${on ? " on" : ""}">${on ? ICON(I.check) : ""}</span><span class="fs ${st}">${st}</span><span class="fp">${name}</span><span class="add">+${add}</span><span class="del">−${del}</span></div>`;
const fileList = `<div class="cf-list">
  <div class="cf-head"><span class="a-check on part">${ICON(I.minus)}</span><b>4 of 5 files</b><span class="fill"></span><span class="add">+38</span><span class="del">−9</span></div>
  ${cfile("src/backup.rs", 7, 2, "M", true, true)}${cfile("src/manifest.rs", 7, 2)}${cfile("src/backup/checksum.rs", 18, 0, "A")}${cfile("tests/backup_test.rs", 6, 5)}${cfile("scratch/out.log", 140, 0, "A", false)}
</div>`;
const commitBox = (narrow = false) => `<div class="cmb">
  <div class="cmb-h"><span class="a-label">Commit message</span><span class="fill"></span><span class="lnk">${ICON(I.spark)}From the agent</span></div>
  <div class="cmb-in"><b>Save dlmodule backups with an md5 checksum</b><span>Dated file names under backup/, the checksum goes in the manifest.</span></div>
  <div class="cmb-acts${narrow ? " row" : ""}"><span class="a-btn pri">${ICON(I.commit)}Commit 4 files<span class="a-kbd k">Ctrl ↵</span></span>${narrow ? "" : `<div class="cmb-two">`}<span class="a-btn">${ICON(I.up)}Commit &amp; push</span><span class="a-btn">${ICON(I.pr)}Commit, then PR</span>${narrow ? "" : "</div>"}</div>
</div>`;

const FHIST = [
  ["", "Not committed", "You · now", "+7 −2", "now"],
  ["a41c9e2", "Write backups under data/backup", "Claude Code · 2 days ago", "+31 −4", "cc"],
  ["7d0b113", "Restore checks the file exists", "Codex · 5 days ago", "+6 −1", "cx"],
  ["3f9a2c0", "Add backup module", "Ganasa18 · 3 weeks ago", "+64 −0", "me"],
];
const historyCol = (on) => `<aside class="fh"><div class="fh-h"><b>History of backup.rs</b><span class="fill"></span><span class="ib">${ICON(I.x)}</span></div>
  ${FHIST.map(([h, s, w, n, a]) => `<div class="fh-row${h === on ? " on" : ""}">${a === "now" ? `<span class="bn">${ICON(I.edit)}</span>` : agent(a, a === "me" ? "G" : a.toUpperCase())}<div><b>${s}</b><small>${h ? `<code>${h}</code> · ` : ""}${w}</small></div><span class="fh-n">${n}</span></div>`).join("")}
</aside>`;

const strip = (tabs) => `<div class="tabs">${tabs}<span class="tab plus">${ICON(I.plus)}</span><span class="fill"></span><span class="more">${ICON(I.dots)}</span><span class="caps"><span>—</span><span>☐</span><span>✕</span></span></div>`;
const tTab = (on) => `<div class="tab${on ? " on" : ""}">${agent("cc")}<span>my-app</span><span class="tbr">${ICON(I.branch)}feat/dlmodule</span><span class="tx">${ICON(I.x)}</span></div>`;
const gTab = (on) => `<div class="tab git${on ? " on" : ""}">${ICON(I.git, "i gi")}<span>Git · my-app</span><b class="cnt">5</b><span class="tx">${ICON(I.x)}</span></div>`;
const sess = (a, ws, br, st, tone, ago, on = false) => `<div class="sess${on ? " on" : ""}"><div class="sess-t">${agent(a)}<b>${ws}</b><span class="sbr">${ICON(I.branch)}${br}</span><small>${ago}</small></div><div class="sess-s ${tone}">${st}</div></div>`;
const side = `<aside class="side">
  <div class="brand"><span class="logo">J</span>Jarwo Terminal</div>
  <div class="m-sidebtn">＋ New session<span class="r"><span class="a-kbd">Ctrl T</span></span></div>
  <div class="sec a-label">Workspaces</div>
  <div class="ws-row"><span class="a-dot ok"></span><b>my-app</b><span class="br">feat/dlmodule</span></div>
  <div class="ws-row"><span class="a-dot"></span><b>jarwo-mobile</b><span class="br">main</span></div>
  <div class="sec a-label">Sessions · 3 running</div>
  ${sess("cc", "my-app", "feat/dlmodule", "done · 5 files changed", "ok", "1m", true)}
  ${sess("cx", "jarwo-mobile", "main", "working · Edit pricing.css", "busy", "4m")}
  ${sess("oc", "my-app", "review-relay", "waiting for input", "", "18m")}
</aside>`;
const term = `<pre class="term"><b class="cc">✻ Claude Code</b> <i>v2.4.12</i>
<i>D:\\Dev\\my-app</i>

> save dlmodule backups with
  an md5 checksum

<b class="ok">●</b> Update(src/backup.rs)
  <i>└ 7 lines added, 2 removed</i>
<b class="ok">●</b> Write(src/backup/checksum.rs)
<b class="ok">●</b> Bash(cargo test backup)
  <i>└ 12 passed</i>

Done. Backups are saved under
backup/ with a dated name.

> <span class="cur">█</span></pre>`;

const RAILHTML = `<nav class="rail">${RAIL.map((d, i) => `<div class="ri${i === 0 ? " on" : ""}">${ICON(d)}</div>`).join("")}<div class="fill"></div></nav>`;
const page = (file, variant, center) => writeFileSync(new URL(file, import.meta.url), `<!doctype html><html lang="en"><head><meta charset="utf-8"><link rel="stylesheet" href="atomic.css"><link rel="stylesheet" href="look.css"><link rel="stylesheet" href="commit.css"><link rel="stylesheet" href="diff.css"></head>
<body>
<div class="win">
  ${RAILHTML}
  ${side}
  <main class="t-page">${center}</main>
  <footer class="t-status">${agent("cc")}<span>78% 5h</span>${agent("cx")}<span>31% 5h</span><span>3 sessions running</span><span class="fill"></span><span>Ctrl Shift G · open Git</span></footer>
</div>
<div class="ribbon">${variant.split("·")[0].trim()}<b>${variant.split("·")[1].trim()}</b></div>
</body></html>
`);

// The Git tab on its own (wide): files + commit on the left, the viewer on the right.
const wide = (opts, extra = "") => `<div class="col" style="flex:1">${strip(tTab(false) + gTab(true))}<div class="pane gpw"><div class="gp">${gHead}
  <div class="gx${extra ? " with-h" : ""}">${extra ? "" : `<div class="gx-left">${fileList}<span class="fill"></span>${commitBox()}</div>`}${viewer(opts)}${extra}</div></div></div></div>`;

page("01-split.html", "Git diff · D1 — Diff View, Split (default when the pane is wide)", wide({ mode: "split" }));
page("02-hunk.html", "Git diff · D2 — Hunk: only the changed parts", wide({ mode: "hunk" }));
page("03-inline.html", "Git diff · D3 — Inline: the whole file, changes in place", wide({ mode: "inline" }));
page("04-file-blame.html", "Git diff · D4 — File View with Blame", wide({ view: "file", blame: true }));
page("05-history.html", "Git diff · D5 — History of the file: a past commit", wide({ mode: "split", history: true, commit: "a41c9e2" }, historyCol("a41c9e2")));
page("06-narrow.html", "Git diff · D6 — beside the terminal: Split needs room, so Inline", `
  <div class="col" style="flex:1">${strip(tTab(true))}<div class="pane">${term}</div></div>
  <div class="vbar"></div>
  <div class="col gitcol">${strip(gTab(true))}<div class="pane focus gpw"><div class="gp">${gHead}<div class="gx-narrow">${fileList}${viewer({ mode: "inline", narrow: true })}${commitBox(true)}</div></div></div></div>`);
console.log("built 6 pages");
