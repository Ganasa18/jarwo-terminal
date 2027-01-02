// How layers are drawn: effects, scales, patterns, strokes, shaders, light,
// motion, text on paths, and the tools that make them.
import assert from "node:assert/strict";
import { test } from "node:test";
import { usage } from "../src/domains/design/model/components.ts";
import { toSinglePage, toReact, toScreenPage } from "../src/domains/design/export/export.ts";
import { parseMarkup, toMarkup } from "../src/domains/design/model/markup/markup.ts";
import { group } from "../src/domains/design/model/arrange.ts";
import { css, emptyDoc, overHtml, textHtml, shape, shapeHtml, vectorHtml } from "../src/domains/design/model/document.ts";
import { FONTS, fontsUrl } from "../src/domains/design/render/fonts.ts";
import { sliceView } from "../src/domains/design/render/picture.ts";
import { resmooth } from "../src/domains/design/components/canvas/tools/pencil.ts";
import { families, mergeComponents, screenGroups, tidyText, words } from "../src/domains/design/model/side-groups.ts";
import { applyOps, type Op } from "../src/domains/design/model/ops.ts";

test("hand-made effects: torn edges, noise, brushes, progressive blur and refracting glass read, write and draw", () => {
  const doc = emptyDoc();
  const [n] = parseMarkup(doc, '<Frame w="200" h="100"><Rect name="Paper" w="100" h="60" fill="#fff" texture="torn 22 18 clip"/><Rect name="Grain" w="60" h="60" noise="duo #f5a341 0.8 55%"/><Line name="Under" w="100" stroke="#c4552d" strokeW="6" brush="honky-tonk 3"/><Rect name="Photo" w="80" h="80" blur="progressive 0 14 35% 180"/><Rect name="Glass" w="80" h="40" glass="refract 40 frost 6 disperse 0.3 light 45"/><Rect name="Dots" w="20" h="20" texture="grain 12%"/></Frame>');
  const [paper, grain, under, photo, glass, dots] = n.children!;
  assert.deepEqual([paper.effects![0].type, paper.effects![0].kind, paper.effects![0].size, paper.effects![0].radius, paper.effects![0].clip], ["texture", "torn", 22, 18, true]);
  assert.equal(dots.texture, "grain 12%", "a pattern stays a fill");
  assert.deepEqual([grain.effects![0].mode, grain.effects![0].color, grain.effects![0].density], ["duo", "#f5a341", 55]);
  assert.deepEqual(under.brush, { kind: "honky-tonk", seed: 3 });
  assert.deepEqual([photo.effects![0].progressive, photo.effects![0].end, photo.effects![0].from], [true, 14, 35]);
  assert.deepEqual([glass.effects![0].refract, glass.effects![0].frost, glass.effects![0].light], [40, 6, 45]);
  const out = toMarkup(doc, n, 3);
  for (const piece of ['texture="torn 22 18 clip"', 'noise="duo #f5a341 0.8 55%"', 'brush="honky-tonk 3"', 'blur="progressive 0 14 35% 180"', 'glass="refract 40 frost 6 disperse 0.3 light 45"', 'texture="grain 12%"']) assert.ok(out.includes(piece), piece);
  for (const x of [paper, grain, under, photo]) assert.match(css(x, n, doc).filter ?? "", /url\("data:image\/svg\+xml,/);
  assert.match(css(glass, n, doc)["backdrop-filter"] ?? "", /^url\("data:image\/svg\+xml,.*blur\(6px\) saturate\(1\.4\)$/);
  assert.match(css(glass, n, doc)["box-shadow"] ?? "", /inset/);
  assert.throws(() => parseMarkup(doc, '<Line brush="crayon"/>'), /brush="crayon"/);
});

test("a golden scale: type on steps of 1.618, spacing on Fibonacci", () => {
  const a = applyOps(emptyDoc(), [{ op: "tokens", direction: "editorial", scale: "golden 16" }]);
  const st = a.doc.styles!;
  assert.deepEqual(["meta", "body", "subtitle", "title", "headline", "display"].map((k) => st[k].fontSize), [13, 16, 20, 26, 33, 42]);
  assert.equal(st.title.fontFamily, "Lora", "the direction's family stays");
  assert.deepEqual(Object.values(a.doc.numbers!).filter((_, i, all) => i >= all.length - 7).map((v) => v.light), [3, 5, 8, 13, 21, 34, 55]);
  assert.deepEqual(a.doc.scale, { kind: "golden", base: 16 });
  assert.match(a.notes.join(" "), /Golden scale: text styles meta 13/);
  assert.throws(() => applyOps(emptyDoc(), [{ op: "tokens", scale: "silver" }]), /golden 16/);
});

test("a pattern fill: a watercolour tile repeated at a scale and spacing, with a blend", () => {
  const doc = emptyDoc();
  const [n] = parseMarkup(doc, '<Rect w="200" h="200" fill="#f8d7e0" fills="pattern watercolor #f06595 scale 150 gap 10 0 align center seed 3 80% soft-light"/>');
  const f = n.fills![0];
  assert.deepEqual([f.kind, f.pattern, f.color, f.scale, f.gap, f.align, f.seed, f.opacity, f.blend], ["pattern", "watercolor", "#f06595", 150, [10, 0], "center", 3, 0.8, "soft-light"]);
  assert.match(toMarkup(doc, n, 1), /fills="pattern watercolor #f06595 scale 150 gap 10 0 align center seed 3 80% soft-light"/);
  const s = css(n, null, doc);
  assert.match(s["background-image"] ?? "", /url\("data:image\/svg\+xml,/);
  assert.match(s["background-size"] ?? "", /^198px 180px/);
  assert.match(s["background-repeat"] ?? "", /^repeat/);
  assert.throws(() => parseMarkup(doc, '<Rect fills="pattern plaid"/>'), /one of watercolor/);
});

test("dynamic stroke: the outline wobbles by frequency, wiggle and smoothen; written back as markup", () => {
  const doc = emptyDoc();
  const [n] = parseMarkup(doc, '<Ellipse w="200" h="200" fill="#f5b041" stroke="#f5b041" strokeW="8" dynamic="7 30 50 4"/>');
  assert.deepEqual(n.strokeDynamic, { freq: 7, wiggle: 30, smooth: 50, seed: 4 });
  assert.match(toMarkup(doc, n, 1), /dynamic="7 30 50 4"/);
  assert.match(css(n, null, doc).filter ?? "", /url\("data:image\/svg\+xml,/);
});

test("shaders: flowing colour and halftone dots read and write back", () => {
  const doc = emptyDoc();
  const [n] = parseMarkup(doc, '<Frame w="300" h="200"><Rect name="Liquid" w="100" h="100" shader="liquid #ff6b6b #845ef7 #339af0 scale 1.5 seed 2"/><Rect name="Dots" w="120" h="120" art="portrait 2" shader="halftone #1d3557 on #f1faee dot 8 angle 30 contrast 130 square invert"/><Line name="L" w="100" stroke="#000" strokeW="4" profile="taper" reverse="true"/><Vector name="V" w="10" h="10" path="M0 0L10 10" viewBox="10 10" stroke="#000" join="bevel"/></Frame>');
  const [liquid, dots, line, vec] = n.children!;
  assert.deepEqual([liquid.effects![0].kind, liquid.effects![0].colors, liquid.effects![0].size, liquid.effects![0].seed], ["liquid", ["#ff6b6b", "#845ef7", "#339af0"], 1.5, 2]);
  const d = dots.effects![0];
  assert.deepEqual([d.kind, d.color, d.colors, d.size, d.angle, d.contrast, d.dotShape, d.invert], ["halftone", "#1d3557", ["#f1faee"], 8, 30, 130, "square", true]);
  const out = toMarkup(doc, n, 2);
  for (const piece of ['shader="liquid #ff6b6b #845ef7 #339af0 scale 1.5 seed 2"', 'shader="halftone #1d3557 on #f1faee dot 8 angle 30 contrast 130 square invert"', 'profile="taper"', 'reverse="true"', 'join="bevel"']) assert.ok(out.includes(piece), piece);
  assert.match(css(dots, n, doc).filter ?? "", /url\("data:image\/svg\+xml,/);
  assert.match(css(line, n, doc)["mask-image"] ?? "", /linear-gradient/);
  assert.match(vectorHtml(vec), /stroke-linejoin="bevel"/);
});

test("a liquid frame keeps its label: the shader is a background under the children, not a filter over them", () => {
  const doc = emptyDoc();
  const [tab] = parseMarkup(doc, '<Row name="Graph" w="120" h="34" radius="8" fill="#1a1530" shader="liquid #7c5cff #4b2fd6 #a78bfa"><Text color="#ffffff">Graph</Text></Row>');
  const s = css(tab, null, doc);
  assert.equal(s.filter ?? "", "", "a filter would paint over the label");
  assert.match(s["background-image"] ?? "", /^url\("data:image\/svg\+xml,.*feTurbulence/);
  assert.equal(s["background-color"], "#1a1530");
  // A shape with nothing in it keeps the filter, so its blend mixes with the fill.
  const [rect] = parseMarkup(doc, '<Rect w="100" h="100" shader="liquid #ff6b6b #845ef7"/>');
  assert.match(css(rect, null, doc).filter ?? "", /url\("data:image\/svg\+xml,/);
});

test("a picture's mode and adjustments: crop, tile, exposure … shadows", () => {
  const doc = emptyDoc();
  const png = "data:image/png;base64,iVBORw0KGgo=";
  const [n] = parseMarkup(doc, `<Frame w="300" h="200"><Rect name="Crop" w="100" h="100" image="${png}" fit="crop 180" focus="60 30" adjust="exposure 20 contrast 15 saturation -30 temperature 40 shadows 25"/><Rect name="Tile" w="100" h="100" image="${png}" fit="tile 25"/></Frame>`);
  const [crop, tile] = n.children!;
  assert.deepEqual([crop.imageFit, crop.imageScale, crop.adjust], ["crop", 180, { exposure: 20, contrast: 15, saturation: -30, temperature: 40, shadows: 25 }]);
  const out = toMarkup(doc, n, 2);
  assert.ok(out.includes('fit="crop 180"') && out.includes('fit="tile 25"') && out.includes('adjust="exposure 20 contrast 15 saturation -30 temperature 40 shadows 25"'), out);
  const c = css(crop, n, doc);
  assert.match(c.background ?? c["background-size"] ?? "", /180%/);
  assert.match(c.filter ?? "", /^url\("data:image\/svg\+xml,/);
  const t = css(tile, n, doc);
  assert.match((t.background ?? "") + (t["background-repeat"] ?? ""), /repeat/);
  assert.match(t.background ?? t["background-size"] ?? "", /25% auto/);
});

test("a custom dash spreads evenly round a closed shape and draws in SVG, not a border", () => {
  const doc = emptyDoc();
  const [n] = parseMarkup(doc, `<Frame w="300" h="300"><Ellipse name="Ticks" w="200" h="200" stroke="$ink" strokeW="24" dash="14 10"/><Rect name="Card" w="100" h="60" radius="12" stroke="#222" strokeW="2" dash="2 6 round"/><Vector name="V" w="10" h="10" path="M0 0 L10 10" stroke="#222" dash="4 2 square"/></Frame>`);
  const [ring, card, vec] = n.children!;
  assert.deepEqual(ring.strokeDash, { dash: 14, gap: 10 });
  assert.deepEqual(card.strokeDash, { dash: 2, gap: 6, cap: "round" });
  const out = toMarkup(doc, n, 2);
  assert.ok(out.includes('dash="14 10"') && out.includes('dash="2 6 round"') && out.includes('dash="4 2 square"'), out);
  assert.equal(css(ring, n, doc).border, undefined);
  // 24 wide inside a 200 circle: centre line r=88, about 553 px → 23 dashes of 24.
  const svg = shapeHtml(ring);
  assert.match(svg, /<ellipse pathLength="552"[^>]*style="cx:50%;cy:50%;rx:calc\(50% - 12px\)/);
  assert.match(svg, /;stroke:var\(--t-ink\)"/);
  assert.match(shapeHtml(card), /<rect pathLength="[^"]+"[^>]*stroke-linecap="round"[^>]*style="x:1px;y:1px;width:calc\(100% - 2px\);height:calc\(100% - 2px\);rx:11px/);
  // A frame that hugs: its outline follows the laid-out box, without an exact spread.
  const [hug] = parseMarkup(doc, `<Row h="hug" stroke="#222" strokeW="6" strokeAlign="outside" dash="0 12 round"><Text>Back</Text></Row>`);
  assert.doesNotMatch(shapeHtml(hug), /pathLength/);
  assert.match(shapeHtml(hug), /x:-3px;y:-3px;width:calc\(100% \+ 6px\)/);
  assert.match(vectorHtml(vec), /stroke-linecap="square"/);
  assert.match(vectorHtml(vec), /stroke-dasharray="4 2"/);
  assert.throws(() => parseMarkup(doc, `<Rect w="10" h="10" stroke="#000" dash="4 2 zigzag"/>`), /butt \| round \| square/);
});

test("display fonts ask Google only for what they have; a gradient written as fill is taken as one", () => {
  const url = fontsUrl(["Cinzel", "Bebas Neue", "DM Serif Display", "Cormorant Garamond"]);
  assert.match(url, /family=Cinzel:wght@400;500;600;700;800;900&family=Bebas\+Neue&family=DM\+Serif\+Display:ital@0;1&family=Cormorant\+Garamond:ital,wght@/);
  const doc = emptyDoc();
  assert.equal(parseMarkup(doc, `<Rect w="10" h="10" fill="radial at 50 50 #fff #fff0"/>`)[0].gradient?.kind, "radial");
  assert.throws(() => parseMarkup(doc, `<Rect w="10" h="10" fill="pattern grid #000"/>`), /fills= for a pattern/);
  // Each family is in the table of what Google has, or its request would ask for nothing but the plain weight.
  for (const f of FONTS) assert.ok(fontsUrl([f]).includes(f.replace(/ /g, "+")), f);
  // A place written as in CSS; a word that is no colour painted nothing.
  assert.deepEqual(parseMarkup(doc, `<Rect w="10" h="10" gradient="linear 180 #000 #fff 62% #f00"/>`)[0].gradient?.stops.map((s) => s.at), [0, 62, 100]);
  assert.throws(() => parseMarkup(doc, `<Rect w="10" h="10" gradient="linear 180 #000 62 #fff"/>`), /"62" is no colour/);
});

test("a drawing takes a gradient and can be a mask; a line takes custom dashes; text keeps its meant line breaks", () => {
  const doc = emptyDoc();
  const [v] = parseMarkup(doc, `<Vector w="40" h="20" viewBox="40 20" path="M0 0H40V20Z" gradient="linear 180 #a993ff #a993ff00"/>`);
  assert.match(vectorHtml(v), /<linearGradient id="g-[\w-]+".*fill="url\(#g-/);
  const [f] = parseMarkup(doc, `<Frame w="100" h="100"><Vector mask="true" x="10" y="0" w="80" h="90" viewBox="80 90" path="M0 0H80V80Q40 100 0 80Z" fill="#000"/><Rect x="0" y="0" w="100" h="100" fill="#f00"/></Frame>`);
  assert.match(css(f.children![1], f).mask, /^url\("data:image\/svg\+xml.*"\) 10px 0px \/ 80px 90px no-repeat$/);
  const [l] = parseMarkup(doc, `<Line w="100" h="0" stroke="#000000" strokeW="2" dash="6 4"/>`);
  assert.match(css(l, null).background, /repeating-linear-gradient\(90deg,#000000 0 6px,transparent 0 10px\)/);
  const [t] = parseMarkup(doc, `<Text size="20">Perahu <br/>
    ke  bulan</Text>`);
  assert.equal(t.text, "Perahu\nke bulan");
  assert.match(toMarkup(doc, t), /Perahu<br\/>ke bulan/);
  assert.equal(parseMarkup(doc, `<Text>satu\\ndua</Text>`)[0].text, "satu\ndua");
});

test("a pattern fill made from a group of the design, also painted into text", () => {
  const ops: Op[] = [
    { op: "tokens", tokens: { line: "#ffffff" } },
    { op: "component", name: "Scratches", markup: `<Frame name="Scratches" w="200" h="100"><Ellipse x="10" y="20" w="160" h="50" rotation="-20" stroke="$line" strokeW="1"/><Star x="150" y="10" w="20" h="20" fill="#ffffff"/></Frame>` },
    { op: "screen", name: "T", w: 400, h: 200, markup: `<Frame fill="#111"><Text size="80" gradient="linear 180 #ffffff #a090ff" fills="pattern source Scratches scale 50 40% screen">Liyue</Text></Frame>` },
  ];
  const { doc } = applyOps(emptyDoc(), ops);
  const t = doc.screens[0].children![0];
  const f = t.fills![0];
  assert.equal(f.source, "Scratches");
  assert.match(f.tile ?? "", /<ellipse transform="translate\(10 20\) rotate\(-20 80 25\)"[^>]*stroke="#ffffff"/);
  assert.match(f.tile ?? "", /<polygon/);
  assert.deepEqual(f.tileSize, [200, 100]);
  const c = css(t, doc.screens[0], doc);
  assert.equal(c["background-clip"], "text");
  assert.equal(c.color, "transparent");
  assert.match(c["background-size"] ?? "", /^100px 50px/);
  assert.match(toMarkup(doc, t, 0), /fills="pattern source Scratches scale 50 40% screen"/);
  const gone = applyOps(doc, [{ op: "screen", name: "U", w: 100, h: 100, markup: `<Rect w="100" h="100" fills="pattern source Nowhere"/>` }]);
  assert.match(gone.notes.join("\n"), /Pattern source not found \(or empty\): Nowhere/);
});

test("<Text text=\"…\"/> means the same as words inside; an empty Text is refused", () => {
  const doc = emptyDoc();
  const [f] = parseMarkup(doc, `<Col><Text size="13" text="Warung Bu Wati"/><Text size="13">Kasir pagi</Text></Col>`);
  assert.deepEqual(f.children!.map((c) => c.text), ["Warung Bu Wati", "Kasir pagi"]);
  assert.throws(() => parseMarkup(doc, `<Col><Text size="13"/></Col>`), /is empty: put the words inside/);
});

test("a Text glows along its letters: stacked shadows become drop-shadows, not a box shadow", () => {
  const doc = emptyDoc();
  const [f] = parseMarkup(doc, `<Col><Text size="80" gradient="linear 180 #fff #a090ff" shadow="0 0 32 0 #7c5cffcc, 0 0 6 0 #ffffff99">Liyue</Text><Rect w="10" h="10" shadow="0 4 14 0 #00000033"/></Col>`);
  const [t, r] = f.children!;
  const c = css(t, f, doc);
  assert.equal(c["box-shadow"], undefined);
  assert.match(c.filter ?? "", /drop-shadow\(0px 0px 16px #7c5cffcc\) drop-shadow\(0px 0px 3px #ffffff99\)/);
  assert.match(css(r, f, doc)["box-shadow"] ?? "", /0px 4px 14px/);
  assert.match(toMarkup(doc, t, 0), /shadow="0 0 32 0 #7c5cffcc, 0 0 6 0 #ffffff99"/);
});

test("ends cut a bar into a ribbon, a pointed button or a flag, in px at any width", () => {
  const doc = emptyDoc();
  const [f] = parseMarkup(doc, `<Col><Row name="Ribbon" h="56" pad="0 40" fill="#4b4aa8" ends="notch 18" align="center"><Text size="24" color="#fff">Hunter</Text></Row><Rect name="Pro" w="200" h="48" stroke="#ddd" ends="point 14"/></Col>`);
  const [ribbon, pro] = f.children!;
  assert.deepEqual(ribbon.ends, { kind: "notch", size: 18 });
  assert.equal(css(ribbon, f, doc)["clip-path"], "polygon(0 0, 100% 0, calc(100% - 18px) 50%, 100% 100%, 0 100%, 18px 50%)");
  assert.match(css(pro, f, doc)["clip-path"] ?? "", /^polygon\(14px 0, calc\(100% - 14px\) 0, 100% 50%/);
  assert.match(toMarkup(doc, f, 2), /ends="notch 18"[\s\S]*ends="point 14"/);
  assert.throws(() => parseMarkup(doc, `<Rect w="10" h="10" ends="wave 4"/>`), /notch \| point \| flag/);
});

test("ambient light lies over a frame's children and fades inside it; colour may be a token", () => {
  const doc = emptyDoc();
  doc.tokens!.lamp = { light: "#ffe4b0", dark: "#ffd080" };
  const [f] = parseMarkup(doc, `<Frame w="400" h="300" fill="#2a1d14" light="$lamp 70% at 35 0 size 85 vignette 45"><Rect w="100" h="100" fill="#fff"/></Frame>`);
  assert.deepEqual(f.light, { color: "$lamp", intensity: 70, at: [35, 0], size: 85, vignette: 45 });
  const over = overHtml(f);
  assert.match(over, /radial-gradient\(circle at 35% 0%, color-mix\(in srgb, var\(--t-lamp\) 70%, transparent\) 0,[^;]*transparent 85%\);mix-blend-mode:screen/);
  assert.match(over, /rgb\(0 0 0 \/ 0.45\) 100%\);mix-blend-mode:multiply/);
  // The exported page draws the light after the children, so it lies over them.
  const { doc: d2 } = applyOps(emptyDoc(), [{ op: "screen", name: "L", w: 200, h: 200, markup: `<Frame fill="#222" light="#ffe4b0 60%"><Rect w="50" h="50" fill="#fff"/></Frame>` }]);
  const page = toSinglePage(d2, "Light");
  assert.ok(page.indexOf("mix-blend-mode:screen") > page.indexOf("data-name=\"Rectangle\""), "light after the children");
  assert.match(toMarkup(doc, f, 0), /light="\$lamp 70% at 35 0 size 85 vignette 45"/);
  assert.throws(() => parseMarkup(doc, `<Frame w="10" h="10" light="#fff bright"/>`), /"bright" is not one of them/);
});

test("a brush edge frays only the edge; torn and rough move the edge, not the text inside", () => {
  const doc = emptyDoc();
  const [f] = parseMarkup(doc, `<Frame w="300" h="300"><Rect name="P" w="200" h="200" art="portrait 2" texture="brush 22 seed 4"/><Frame name="Card" w="200" h="100" fill="#fff" texture="rough 5 2"><Text size="20">Hunt</Text></Frame></Frame>`);
  const [p, card] = f.children!;
  const fp = decodeURIComponent(css(p, f, doc).filter ?? "");
  assert.match(fp, /feGaussianBlur in="SourceAlpha" stdDeviation="8.8"/);
  assert.match(fp, /seed="4"/);
  assert.match(fp, /<feComposite in="SourceGraphic" in2="cut" operator="in"\/>/);
  assert.match(decodeURIComponent(css(card, f, doc).filter ?? ""), /feDisplacementMap in="SourceAlpha"[^>]*result="edge"\/><feComposite in="SourceGraphic" in2="edge" operator="in"/);
  assert.match(toMarkup(doc, p, 0), /texture="brush 22 seed 4"/);
});

test("<Repeat> copies one shape round a circle, along a line or in a grid, stepping size and opacity", () => {
  const doc = emptyDoc();
  const [f] = parseMarkup(doc, `<Frame w="400" h="400"><Repeat name="Ticks" x="20" y="20" count="4" radius="100" scale="1 0.5" opacity="1 0.4"><Rect w="10" h="20" fill="#c8a24a"/></Repeat><Repeat name="Bars" mode="linear" count="3" dx="20"><Rect w="10" h="40" fill="#333"/></Repeat><Repeat name="Dots" cols="3" count="6" gap="4 4"><Ellipse w="8" h="8" fill="#333"/></Repeat></Frame>`);
  const [ticks, bars, dots] = f.children!;
  assert.equal(ticks.name, "Ticks");
  assert.deepEqual([ticks.x, ticks.y, ticks.w, ticks.h], [20, 20, 220, 220]);
  assert.equal(ticks.children!.length, 4);
  const [top, right] = ticks.children!;
  // First at the top, upright; the next a quarter turn on, facing out.
  assert.deepEqual([top.x, top.y, top.rotation], [105, 0, undefined]);
  assert.equal(right.rotation, 90);
  assert.deepEqual([ticks.children![3].w, ticks.children![3].opacity], [5, 0.4]);
  assert.deepEqual(bars.children!.map((c) => c.x), [0, 20, 40]);
  assert.deepEqual([bars.w, bars.h], [50, 40]);
  assert.deepEqual(dots.children!.map((c) => [c.x, c.y]), [[0, 0], [12, 0], [24, 0], [0, 12], [12, 12], [24, 12]]);
  assert.throws(() => parseMarkup(doc, `<Repeat count="3"><Rect w="1" h="1"/><Rect w="1" h="1"/></Repeat>`), /repeats one shape/);
  assert.throws(() => parseMarkup(doc, `<Repeat count="999"><Rect w="1" h="1"/></Repeat>`), /1\.\.360/);
});

test("animate and sprite move in the canvas and exported pages, and are still in pictures", () => {
  const { doc } = applyOps(emptyDoc(), [{ op: "screen", name: "A", w: 300, h: 300, markup: `<Col fill="#111"><Text size="20" color="#fff" animate="fade-up 400 delay 120">Hi</Text><Rect name="Coin" w="64" h="64" image="data:image/png;base64,iVBORw0KGgo=" sprite="8 frames 12 fps" animate="float"/></Col>` }]);
  const [t, coin] = doc.screens[0].children!;
  assert.deepEqual(t.animate, { kind: "fade-up", ms: 400, delay: 120 });
  assert.equal(css(t, doc.screens[0], doc).animation, "dw-fade-up 400ms cubic-bezier(.2,.7,.2,1) 120ms both");
  const c = css(coin, doc.screens[0], doc);
  assert.equal(c["background-size"], "800% 100%");
  assert.equal(c.animation, "dw-float 2400ms ease-in-out 0ms infinite, dw-sprite 667ms steps(8, jump-none) infinite");
  assert.match(toSinglePage(doc, "x"), /@keyframes dw-fade-up/);
  assert.match(toScreenPage(doc, doc.screens[0]), /\*\{animation:none!important\}/);
  assert.match(toReact(doc).find((f) => f.path === "tokens.css")!.content, /@keyframes dw-sprite/);
  assert.match(toMarkup(doc, coin, 0), /animate="float 2400" sprite="8 frames 12 fps"|sprite="8 frames 12 fps"[^>]*animate="float 2400"/);
  assert.throws(() => parseMarkup(doc, `<Rect w="1" h="1" animate="bounce"/>`), /fade \| fade-up/);
  assert.throws(() => parseMarkup(doc, `<Rect w="1" h="1" sprite="1 frames"/>`), /picture strip/);
});

test("text on a path: a seal round a circle, a title on an arc, a wave; it needs a box", () => {
  const doc = emptyDoc();
  const [f] = parseMarkup(doc, `<Frame w="400" h="300"><Text w="200" h="200" onPath="circle" size="16" letterSpacing="4" color="#fff">GUILD OF HUNTERS</Text><Text w="300" h="100" onPath="arc 200" size="40">Mistwood</Text></Frame>`);
  const [seal, arc] = f.children!;
  const html = textHtml(seal);
  assert.match(html, /<path id="dwtp\d+" d="M100 181.6 A81.6 81.6 0 0 1 100 18.4 A81.6 81.6 0 0 1 100 181.6"/);
  assert.match(html, /<textPath href="#dwtp\d+" startOffset="50%" text-anchor="middle">GUILD OF HUNTERS<\/textPath>/);
  assert.match(textHtml(arc), /d="M0 [\d.]+ A200 200 0 0 1 300 [\d.]+"/);
  assert.match(toMarkup(doc, seal, 0), /onPath="circle"/);
  assert.throws(() => parseMarkup(doc, `<Text onPath="circle" size="12">x</Text>`), /needs w and h/);
  assert.throws(() => parseMarkup(doc, `<Text w="10" h="10" onPath="spiral">x</Text>`), /"arc 140"/);
});

test("hover and press go to exported pages and React as data attributes with one sheet", () => {
  const { doc } = applyOps(emptyDoc(), [{ op: "screen", name: "H", w: 300, h: 200, markup: `<Col fill="#fff"><Row name="Buy" h="48" pad="0 24" radius="24" fill="#111" align="center" hover="lift" press="shrink"><Text size="16" color="#fff">Buy now</Text></Row></Col>` }]);
  const page = toSinglePage(doc, "x");
  assert.match(page, /data-name="Buy" data-hover="lift" data-press="shrink"/);
  assert.match(page, /\[data-hover=lift\]:hover\{translate:0 -3px/);
  const react = toReact(doc);
  assert.match(react.map((f) => f.content).join("\n"), /data-hover="lift" data-press="shrink"/);
  assert.match(react.find((f) => f.path === "tokens.css")!.content, /\[data-press=shrink\]:active/);
  assert.match(toMarkup(doc, doc.screens[0].children![0], 0), /hover="lift" press="shrink"/);
  assert.doesNotMatch(toSinglePage(applyOps(emptyDoc(), [{ op: "screen", name: "P", w: 10, h: 10, markup: `<Rect w="10" h="10" fill="#000"/>` }]).doc, "y"), /data-hover/);
  assert.throws(() => parseMarkup(doc, `<Rect w="1" h="1" hover="wobble"/>`), /lift \| glow/);
});

test("an operation without op but with markup and a size is a screen; otherwise the error lists the ops", () => {
  const { doc } = applyOps(emptyDoc(), [{ name: "Kasir", w: 390, h: 844, markup: `<Col fill="#fff"><Text size="14">Kasir</Text></Col>` } as unknown as Op]);
  assert.equal(doc.screens[0].name, "Kasir");
  assert.throws(() => applyOps(emptyDoc(), [{ name: "x" } as unknown as Op]), /each operation needs "op": layout, fill, approve, screen, component/);
});

test("op pencil: points become a few smooth curves in the parent, like the pencil tool", () => {
  const wobble = Array.from({ length: 60 }, (_, i) => [10 + i * 4, 100 + Math.sin(i / 6) * 30 + (i % 2)] as [number, number]);
  const { doc } = applyOps(emptyDoc(), [
    { op: "screen", name: "S", w: 300, h: 200, markup: `<Col fill="#fff" pad="16"><Text size="14">Tap here</Text></Col>` },
    { op: "pencil", name: "S", points: wobble, stroke: "#c2553a", width: 4 },
  ]);
  const v = doc.screens[0].children!.at(-1)!;
  assert.equal(v.type, "vector");
  assert.equal(v.absolute, true, "over an auto layout it is placed by hand");
  assert.deepEqual([v.stroke, v.strokeW], ["#c2553a", 4]);
  const curves = (v.path!.match(/C/g) ?? []).length;
  assert.ok(curves >= 2 && curves <= 12, String(curves));
  assert.throws(() => applyOps(doc, [{ op: "pencil", name: "S", points: [[1, 1]] }]), /at least 2/);
});

test("a slice marks an area to export: kept in markup, left out of pages, its view is its screen's area", () => {
  const { doc } = applyOps(emptyDoc(), [{ op: "screen", name: "Quest", w: 300, h: 400, markup: `<Frame fill="#f4f1ea"><Rect name="Hero" x="20" y="60" w="260" h="160" fill="#8a6440"/><Slice name="hero" x="20" y="60" w="260" h="160" export="png 3"/></Frame>` }]);
  const s = doc.screens[0];
  const slice = s.children!.find((c) => c.slice)!;
  assert.deepEqual(slice.slice, { format: "png", scale: 3 });
  assert.match(toMarkup(doc, s, 2), /<Slice id="[^"]+" name="hero" w="260" h="160" x="20" y="60" export="png 3"\/>/);
  assert.doesNotMatch(toSinglePage(doc, "x"), /data-name="hero"/);
  assert.match(toSinglePage(doc, "x"), /data-name="Hero"/);
  const view = sliceView(doc, slice)!;
  assert.deepEqual([view.w, view.h, view.clip], [260, 160, true]);
  assert.deepEqual([view.children![0].x, view.children![0].y], [-20, -60]);
  assert.throws(() => parseMarkup(doc, `<Rect w="1" h="1" export="png"/>`), /for a <Slice>/);
});

test("a pencil stroke keeps its samples, so the Inspector can smooth it again in place", () => {
  const wobble = Array.from({ length: 60 }, (_, i) => [10 + i * 4, 100 + Math.sin(i / 6) * 30 + (i % 2) * 2] as [number, number]);
  const { doc } = applyOps(emptyDoc(), [
    { op: "screen", name: "S", w: 300, h: 200, markup: `<Frame fill="#fff"/>` },
    { op: "pencil", name: "S", points: wobble, smooth: 60 },
  ]);
  const v = doc.screens[0].children![0];
  assert.equal(v.pencil!.samples.length, 60);
  const smooth = (v.path!.match(/C/g) ?? []).length;
  const before = [v.x, v.y];
  resmooth(v, 0);
  const rough = (v.path!.match(/[CL]/g) ?? []).length;
  assert.ok(rough > smooth, `${rough} > ${smooth}`);
  assert.equal(v.pencil!.smooth, 0);
  assert.ok(Math.abs(v.x - before[0]) < 3 && Math.abs(v.y - before[1]) < 5, "stays where it was");
});

test("tidy panel: copies sit under their screen, components group by family, look-alikes merge", () => {
  const btn = (n: string, w = 120) => ({ op: "component", name: n, markup: `<Row name="${n}" w="${w}" h="44" fill="#111"><Text size="14" color="#fff">${n}</Text></Row>` }) as Op;
  const scr = (n: string, more = "") => ({ op: "screen", name: n, w: 200, h: 200, markup: `<Col fill="#fff">${more}</Col>` }) as Op;
  const { doc } = applyOps(emptyDoc(), [
    btn("Button"), btn("Primary button"), btn("Button 2"), btn("Card", 300), btn("Product card", 300), btn("Chip", 60),
    scr("Welcome", "<Button/><Button/><PrimaryButton/>"), scr("Welcome copy"), scr("Cart"), scr("Cart 2"), scr("Done"),
  ]);
  const groups = screenGroups(doc.screens);
  assert.deepEqual(groups.map((g) => [g.screen.name, g.copies.map((c) => c.name)]), [["Welcome", ["Welcome copy"]], ["Cart", ["Cart 2"]], ["Done", []]]);
  const uses = usage(doc);
  const { groups: fams, others } = families(doc.components!, uses);
  assert.deepEqual(fams.map((f) => [f.name, f.members.map((m) => m.c.name)]), [["Button", ["Button", "Primary button", "Button 2"]], ["Card", ["Card", "Product card"]]]);
  assert.ok(fams[0].alike && fams[0].members.find((m) => m.c.name === "Button 2")!.alike);
  assert.deepEqual(others!.members.map((m) => m.c.name), ["Chip"]);
  assert.match(tidyText(doc, uses), /2 screen copies; components that look alike: Button ×3, Card ×2; 4 components unused/);
  const keep = doc.components!.find((c) => c.name === "Button")!.id;
  const drop = doc.components!.filter((c) => c.name !== "Button" && words(c.name).includes("button")).map((c) => c.id);
  assert.equal(mergeComponents(doc, keep, drop), 1);
  assert.equal(usage(doc).get(keep), 3);
  assert.equal(doc.components!.filter((c) => words(c.name).includes("button")).length, 1);
});
