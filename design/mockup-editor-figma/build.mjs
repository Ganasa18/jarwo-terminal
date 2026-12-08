// Builds the Figma-style editor mockups from shared pieces: node build.mjs
import { writeFileSync } from "node:fs";
const I = (d) => `<span data-i="${d}"></span>`;
const ic = {
  move: "M5 3l14 8-6 2-2 6z", frame: "M8 3v18|M16 3v18|M3 8h18|M3 16h18", rect: "M4 6h16v12H4z",
  pen: "M4 20l3-1L18 8l-2-2L5 17z|M14 6l4 4|M4 20l3-4", text: "M5 6V4h14v2|M12 4v16|M9 20h6",
  comment: "M20 11.5a8 8 0 0 1-11.6 7.1L4 20l1.4-4.2A8 8 0 1 1 20 11.5z", spark: "M12 3l2 6 6 2-6 2-2 6-2-6-6-2 6-2z",
  plus: "M12 5v14|M5 12h14", minus: "M5 12h14", chev: "M6 9l6 6 6-6", comp: "M12 2l3 3-3 3-3-3z|M5 9l3 3-3 3-3-3z|M19 9l3 3-3 3-3-3z|M12 16l3 3-3 3-3-3z",
  dots: "M5 12h1|M11.5 12h1|M18 12h1", eye: "M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z|M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z",
  vars: "M8 4H7a3 3 0 0 0-3 3v2l-2 3 2 3v2a3 3 0 0 0 3 3h1|M16 4h1a3 3 0 0 1 3 3v2l2 3-2 3v2a3 3 0 0 1-3 3h-1", play: "M7 5l12 7-12 7z",
  al: "M4 4v16|M8 8h10|M8 14h6", ah: "M12 4v16|M6 8h12|M8 14h8", ar: "M20 4v16|M6 8h10|M10 14h6", at: "M4 4h16|M8 8v10|M14 8v6", av: "M4 12h16|M8 6v12|M14 8v8", ab: "M4 20h16|M8 6v10|M14 10v6",
  rot: "M4 12a8 8 0 1 0 2.3-5.7|M4 4v4h4", fliph: "M12 3v18|M9 7L4 17h5z|M15 7l5 10h-5z", flipv: "M3 12h18|M7 9l10-5v5z|M7 15l10 5v-5z", radius: "M4 20V11a7 7 0 0 1 7-7h9",
  opac: "M12 3a9 9 0 1 0 0 18z|M12 3a9 9 0 0 1 0 18", lock: "M6 11h12v9H6z|M8 11V8a4 4 0 0 1 8 0v3", tl: "M4 6h16|M4 12h10|M4 18h14", tc: "M4 6h16|M7 12h10|M5 18h14", tr2: "M4 6h16|M10 12h10|M6 18h14",
  hug: "M8 4L4 8l4 4|M16 4l4 4-4 4|M4 8h16", img: "M4 5h16v14H4z|M4 16l5-5 4 4 3-3 4 4", hand: "M8 13V5a1.5 1.5 0 0 1 3 0v6|M11 11V4a1.5 1.5 0 0 1 3 0v7|M14 11V6a1.5 1.5 0 0 1 3 0v8a7 7 0 0 1-7 7c-3 0-4.5-1.5-6-4l-2-3.5a1.5 1.5 0 0 1 2.5-1.5L8 15",
  ellipse: "M12 5a8 7 0 1 0 0 14 8 7 0 0 0 0-14z", line: "M5 19L19 5", arrow: "M5 19L19 5|M10 5h9v9", poly: "M12 4l8 15H4z", star: "M12 3l2.6 5.6 6 .7-4.5 4.1 1.2 6L12 16.5 6.7 19.4l1.2-6L3.4 9.3l6-.7z",
  section: "M4 4h16v16H4z|M4 8h8V4", slice: "M5 19L19 5|M8 5h11v11", grid: "M4 4h7v7H4z|M13 4h7v7h-7z|M4 13h7v7H4z|M13 13h7v7h-7z", layout: "M4 4h16v16H4z|M4 10h16|M10 10v10",
  search: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14z|M20 20l-3.5-3.5", trash: "M5 7h14|M9 7V4h6v3|M7 7l1 13h8l1-13", group: "M4 4h6v6H4z|M14 14h6v6h-6z|M10 7h4v7", copy: "M8 8h12v12H8z|M4 16V4h12",
  menu: "M4 7h16|M4 12h16|M4 17h16", motion: "M4 16c4 0 4-8 8-8s4 8 8 8", ref: "M4 5h16v14H4z|M8 15l3-3 2 2 3-3",
};
const chev = `<span class="dd">${I(ic.chev)}</span>`;

const left = ({ tab = "Layers", sel = "" }) => `
  <div class="file"><span class="logo">${I(ic.menu)}</span><b>aplikasi</b><small>my-app</small><span class="a-dot ok"></span><span class="sp"></span><span class="dd">${I(ic.chev)}</span></div>
  <div class="ltabs"><span${tab === "Layers" ? ' class="on"' : ""}>Layers</span><span${tab === "Assets" ? ' class="on"' : ""}>Assets</span></div>
  ${tab === "Layers" ? `
  <div class="sideh">Pages<span class="sp"></span><span class="add">${I(ic.plus)}</span></div>
  <div class="pg on">Page 1</div>
  <div class="pg">Flows</div>
  <div class="sideline"></div>
  <div class="sideh">Layers</div>
  <div class="tree">
    <div class="tr scr${sel ? " in" : ""}"><span class="tw">▾</span><span class="k">${I(ic.frame)}</span><span class="n">Login</span></div>
    <div class="tr l1${sel === "Title" ? " on" : sel ? " in" : ""}"><span class="tw"></span><span class="k">${I(ic.text)}</span><span class="n">Title</span></div>
    <div class="tr l1${sel ? " in" : ""}"><span class="tw"></span><span class="k">${I(ic.text)}</span><span class="n">Subtitle</span></div>
    <div class="tr l1${sel === "Email" ? " on" : sel ? " in" : ""}"><span class="tw">▸</span><span class="k">${I(ic.layout)}</span><span class="n">Email</span></div>
    <div class="tr l1${sel ? " in" : ""}"><span class="tw">▸</span><span class="k">${I(ic.layout)}</span><span class="n">Password</span></div>
    <div class="tr l1${sel ? " in" : ""}"><span class="tw">▸</span><span class="k">${I(ic.comp)}</span><span class="n">Sign in button</span></div>
    <div class="tr l1${sel ? " in" : ""}"><span class="tw"></span><span class="k">${I(ic.text)}</span><span class="n">Forgot password</span></div>
    <div class="tr scr"><span class="tw">▸</span><span class="k">${I(ic.frame)}</span><span class="n">Dashboard</span></div>
  </div>` : `
  <div class="a-input search">${I(ic.search)}<span style="color:var(--dim)">Search assets</span></div>
  <div class="sideh">Components<small>1</small><span class="sp"></span><span class="add">${I(ic.plus)}</span></div>
  <div class="chip"><span class="th">${I(ic.comp)}</span><div><b>Sign in button</b><small>3 variants · used 2×</small></div></div>
  <div class="sideh">Motions<small>1</small><span class="sp"></span><span class="add">${I(ic.plus)}</span></div>
  <div class="chip"><span class="th">${I(ic.motion)}</span><div><b>Card in</b><small>600 ms · fade up</small></div></div>
  <div class="sideh">Built-in motions<small>13</small></div>
  <p class="sidenote">Fade up, Float, Pulse and 10 more: click one to copy it into this design.</p>`}`;

const canvas = (extra = "", on = "") => `
      <div class="frame-lbl${on === "Login" ? " on" : ""}" style="left:70px;top:110px">Login</div>
      <div class="lg ph" style="left:70px;top:128px;width:170px;height:368px"><div class="bd"><div class="h"></div><div class="s"></div><div class="f"></div><div class="f"></div><div class="b"></div><div class="l"></div></div></div>
      <div class="frame-lbl" style="left:272px;top:110px">Dashboard</div>
      <div class="lg" style="left:272px;top:128px;width:500px;height:312px"><div class="hd"><i></i><u></u></div><div class="bd"><div class="cards"><i></i><i></i><i></i></div></div></div>
      ${extra}`;

const bar = ({ tool = "move", ask = "" }) => {
  const t = (k, d, dd = true) => `<span class="t${tool === k ? " on" : ""}">${I(d)}</span>${dd ? `<span class="t dd">${I(ic.chev)}</span>` : ""}`;
  return `<div class="tbar">${t("move", ic.move)}${t("frame", ic.frame)}${t("rect", ic.rect)}${t("pen", ic.pen)}${t("text", ic.text, false)}${t("comment", ic.comment, false)}
    <span class="sep"></span>${ask ? `<span class="ask">${I(ic.spark)}Ask agent about ${ask}</span>` : `<span class="t">${I(ic.spark)}</span>`}</div>`;
};

const right = (tab, body) => `
    <aside class="rp">
      <div class="share"><span class="m-agent"><span class="a-agent cc">CC</span><b>Claude Code</b></span><span class="who">${I(ic.chev)}</span><span class="sp"></span>
        <span class="play" title="Preview">${I(ic.play)}<span class="c">${I(ic.chev)}</span></span><span class="exp">Export</span></div>
      <div class="rtabs"><span${tab === "Design" ? ' class="on"' : ""}>Design</span><span${tab === "Agent" ? ' class="on"' : ""}>Agent</span><span class="sp"></span><span class="zoom">42%${I(ic.chev)}</span></div>
      <div class="rp-b">${body}</div>
    </aside>`;

const sec = (h, body = "", acts = "", empty = false) => `<div class="sec${empty ? " empty" : ""}"><div class="sec-h">${h}<span class="sp"></span>${acts}</div>${body}</div>`;
const ib = (d, on = false) => `<span class="ib${on ? " on" : ""}">${I(d)}</span>`;
const cap = (t) => `<div class="cap">${t}</div>`;
const cap2 = (a, b) => `<div class="row2"><div class="cap">${a}</div><div class="cap">${b}</div></div>`;
const fld = (label, value, extra = "") => `<div class="fld"><i>${label}</i><b>${value}</b>${extra}</div>`;

const page = (variant, side, cv, rp) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><link rel="stylesheet" href="atomic.css"><link rel="stylesheet" href="mock.css"><link rel="stylesheet" href="figma.css"></head>
<body data-active="desain" data-tabs="Design" data-variant="${variant}">
<template id="side">${side}</template>
<template id="page"><div class="ed"><div class="canvas">${cv}</div>${rp}</div></template>
<script src="shell.js"></script>
</body></html>`;

// 1 Nothing selected
const nothing = [
  sec("Page", `<div class="fld"><span class="sw" style="background:#0b0b0e"></span><b>0B0B0E</b><span class="r">100%</span></div>
    <div class="kv">2 screens<span class="a-btn sm">${I(ic.grid)}Tidy up</span></div>`),
  sec("Variables", `<div class="lnkb">${I(ic.vars)}Colours, numbers, text styles<span class="r">12</span></div>`, ib(ic.plus)),
  sec("References <small>0</small>", `<p class="muted">Pictures the agent designs from. Drop or paste them on the canvas.</p>`, ib(ic.plus)),
  sec("Export", "", ib(ic.plus), true),
].join("");
writeFileSync("01-nothing-selected.html", page("Figma layout · 1 Nothing selected", left({}),
  canvas() + bar({}) + `<div class="tip" style="left:493px;top:690px">Comment<em>C</em></div>`, right("Design", nothing)));

// 2 Frame tool
const sizes = `<div class="sec">
  <div class="sec-h">Frame<span class="sp"></span><small>click a size or drag</small></div>
  <div class="a-input">${I(ic.search)}<span style="color:var(--dim)">Search sizes</span></div>
  <div class="sz">
    <div class="g c">Recent</div>
    <div class="it on">iPhone 16<span class="r">393×852</span></div>
    <div class="it">Desktop<span class="r">1440×900</span></div>
    <div class="g"><span class="tw">▾</span>Phone<span class="r">9</span></div>
    <div class="it">iPhone 16 Pro<span class="r">402×874</span></div>
    <div class="it">iPhone 16 Pro Max<span class="r">440×956</span></div>
    <div class="it">iPhone SE<span class="r">375×667</span></div>
    <div class="it">Android Compact<span class="r">412×917</span></div>
    <div class="it">Galaxy S24<span class="r">360×780</span></div>
    <div class="it" style="color:var(--dim)">Show 4 more</div>
    <div class="g c"><span class="tw">▸</span>Tablet<span class="r">5</span></div>
    <div class="g c"><span class="tw">▸</span>Desktop<span class="r">5</span></div>
    <div class="g c"><span class="tw">▸</span>Presentation<span class="r">3</span></div>
    <div class="g c"><span class="tw">▸</span>Watch, paper, social<span class="r">12</span></div>
  </div></div>
  ${sec("Custom size", `<div class="row2x">${fld("W", "1200")}${fld("H", "630")}${ib(ic.plus)}</div>`)}`;
const fmenu = `<div class="tmenu" style="left:calc(50% - 150px)">
  <div class="it on">${I(ic.frame)}Frame<em>F</em></div><div class="it">${I(ic.section)}Section<em>Shift S</em></div><div class="it">${I(ic.slice)}Slice<em>S</em></div></div>`;
writeFileSync("02-frame-tool.html", page("Figma layout · 2 Frame tool", left({}),
  canvas(`<div class="drawing" style="left:640px;top:150px;width:150px;height:290px"><span class="tag">393 × 852</span></div>`) + fmenu + bar({ tool: "frame" }), right("Design", sizes)));

// 3 Text selected
const handles = `<i class="h" style="left:-4px;top:-4px"></i><i class="h" style="right:-4px;top:-4px"></i><i class="h" style="left:-4px;bottom:-4px"></i><i class="h" style="right:-4px;bottom:-4px"></i>`;
const textSel = `<div class="nm"><b>Title</b><small>Text</small>${ib(ic.comp)}${ib(ic.dots)}</div>` + [
  sec("Position", cap("Alignment") + `<div class="row2"><div class="icons"><span>${I(ic.al)}</span><span>${I(ic.ah)}</span><span>${I(ic.ar)}</span></div><div class="icons"><span>${I(ic.at)}</span><span>${I(ic.av)}</span><span>${I(ic.ab)}</span></div></div>
    ${cap("Position")}<div class="row2">${fld("X", "20")}${fld("Y", "96")}</div>
    ${cap("Rotation")}<div class="row2">${fld(I(ic.rot), "0°")}<div class="icons"><span>${I(ic.fliph)}</span><span>${I(ic.flipv)}</span></div></div>`),
  sec("Layout", cap("Dimensions") + `<div class="row2x">${fld("W", "96")}${fld("H", "40")}${ib(ic.lock)}</div>
    ${cap("Resizing")}<div class="row2x"><div class="fld"><i>W</i><span class="t">Hug</span>${chev}</div><div class="fld"><i>H</i><span class="t">Hug</span>${chev}</div>${ib(ic.hug)}</div>`),
  sec("Typography", `<div class="fld"><span class="t">DM Sans</span>${chev}</div>
    <div class="row2"><div class="fld"><span class="t">Bold</span>${chev}</div>${fld("Size", "30")}</div>
    <div class="row2">${fld("Line", "1.35")}${fld("Spacing", "0")}</div>
    <div class="row2"><div class="icons"><span class="on">${I(ic.tl)}</span><span>${I(ic.tc)}</span><span>${I(ic.tr2)}</span></div><div class="icons"><span style="font-style:italic;font-family:serif">I</span><span style="text-decoration:underline">U</span><span style="text-decoration:line-through">S</span></div></div>`, ib(ic.vars)),
  sec("Appearance", cap2("Opacity", "Corner radius") + `<div class="row2">${fld(I(ic.opac), "100%")}${fld(I(ic.radius), "0")}</div>`, ib(ic.eye)),
  sec("Fill", `<div class="fld"><span class="sw" style="background:#1d1f27"></span><b>$ink</b><span class="r">100%</span></div>`, ib(ic.vars) + ib(ic.plus)),
  sec("Stroke", "", ib(ic.plus), true),
  sec("Effects", "", ib(ic.plus), true),
  sec("Motion", "", ib(ic.plus), true),
  sec("Export", "", ib(ic.plus), true),
].join("");
writeFileSync("03-text-selected.html", page("Figma layout · 3 Text selected", left({ sel: "Title" }),
  canvas(`<div class="picked" style="left:79px;top:165px;width:86px;height:14px">${handles}<span class="tag">96 × 40</span></div>`, "Login") + bar({ ask: "Title" }), right("Design", textSel)));

// 4 More menu (⋯) on a selected layer
const emailSel = `<div class="nm"><b>Email</b><small>Auto layout</small>${ib(ic.comp)}<span class="ib on">${I(ic.dots)}</span></div>` + [
  sec("Position", cap("Position") + `<div class="row2">${fld("X", "20")}${fld("Y", "164")}</div>`),
  sec("Auto layout", `<div class="row2">${fld("W", "Fill")}${fld("H", "Hug")}</div><div class="row2">${fld("Gap", "6")}${fld("Pad", "0")}</div>`, ib(ic.minus)),
  sec("Appearance", cap2("Opacity", "Corner radius") + `<div class="row2">${fld(I(ic.opac), "100%")}${fld(I(ic.radius), "8")}</div>`, ib(ic.eye)),
  sec("Fill", "", ib(ic.plus), true),
  sec("Stroke", `<div class="fld"><span class="sw" style="background:#dfe2ea"></span><b>$line</b><span class="r">1</span></div>`, ib(ic.plus)),
].join("");
const more = `<div class="more" style="right:14px;top:132px">
  <div class="it hov">${I(ic.comp)}Create component<em>Ctrl Alt K</em></div>
  <div class="it">${I(ic.group)}Group selection<em>Ctrl G</em></div>
  <div class="it">${I(ic.frame)}Frame selection<em>Ctrl Alt G</em></div>
  <div class="it">${I(ic.copy)}Duplicate<em>Ctrl D</em></div>
  <hr>
  <div class="it">${I(ic.lock)}Lock<em>Ctrl Shift L</em></div>
  <div class="it">${I(ic.eye)}Hide<em>Ctrl Shift H</em></div>
  <hr>
  <div class="it">${I(ic.ref)}Save as reference</div>
  <div class="it" style="color:var(--err)">${I(ic.trash)}Delete<em>Del</em></div></div>`;
const rp4 = right("Design", emailSel).replace("</aside>", more + "</aside>").replace('<aside class="rp">', '<aside class="rp" style="position:relative">');
writeFileSync("04-more-menu.html", page("Figma layout · 4 More menu", left({ sel: "Email" }),
  canvas(`<div class="picked" style="left:80px;top:194px;width:150px;height:16px">${handles}<span class="tag">Fill × 40</span></div>`, "Login") + bar({ ask: "Email" }), rp4));

// 5 Assets + Agent tab
const chat = `<div class="chat">
  <div class="msg me"><div class="bub">Make the title bigger and warmer, the login should feel friendly.</div><small>about Title · Login</small></div>
  <div class="msg"><div class="bub">Title is now 34 px, weight 700, colour $ink-warm. I kept the field labels at 13 px so the title leads.</div><small>3 layers changed · Undo</small></div>
  <div class="compose">
    <div><span class="ctxchip">${I(ic.text)}Title · Login ✕</span></div>
    <div class="ph">Ask about the selection, or describe a change…</div>
    <div class="ft"><span class="a-btn ghost sm">+ Attach</span><span class="sp"></span><span class="a-btn pri sm">Send</span></div>
  </div></div>`;
writeFileSync("05-assets-agent.html", page("Figma layout · 5 Assets and Agent", left({ tab: "Assets" }),
  canvas(`<div class="picked" style="left:79px;top:165px;width:86px;height:14px">${handles}</div>`, "Login") + bar({ ask: "Title" }), right("Agent", chat)));
console.log("built");
