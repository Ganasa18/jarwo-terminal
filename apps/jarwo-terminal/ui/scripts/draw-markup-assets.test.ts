// Markup details and pictures from outside: spans, stand-ins, icons, objects,
// photos, scrims, prototypes, rings and measuring.
import assert from "node:assert/strict";
import { test } from "node:test";
import { resolved } from "../src/domains/design/model/components.ts";
import { toPrototypePage, toSinglePage } from "../src/domains/design/export/export.ts";
import { parseMarkup, parseTags, toMarkup } from "../src/domains/design/model/markup/markup.ts";
import { distances } from "../src/domains/design/model/arrange.ts";
import { css, emptyDoc, shape } from "../src/domains/design/model/document.ts";
import { words } from "../src/domains/design/model/side-groups.ts";
import { ICON_PATHS } from "../src/domains/design/data/icons.ts";
import { clearAssets, relevance, resolveAssets } from "../src/domains/design/references/assets.ts";
import { findObject } from "../src/domains/design/data/objects.ts";
import { readPalette } from "../src/domains/design/references/ref-palette.ts";
import { gradientText } from "../src/domains/design/render/paint.ts";
import type { Backend } from "../src/app/backend.ts";
import { applyOps, type Op } from "../src/domains/design/model/ops.ts";

test("spaces beside a span are kept; CSS-style attribute names are understood", () => {
  const doc = emptyDoc();
  const [t] = parseMarkup(doc, `<Text size="30">Mau seduh <Span italic="true">apa</Span> hari ini?</Text>`);
  assert.equal(t.text, "Mau seduh apa hari ini?");
  assert.deepEqual(t.runs!.map((r) => r.text), ["Mau seduh ", "apa", " hari ini?"]);
  const [u] = parseMarkup(doc, `<Text fontFamily="Lora" fontSize="18" fontWeight="700">\n  Hello   world\n</Text>`);
  assert.deepEqual([u.text, u.fontFamily, u.fontSize, u.fontWeight], ["Hello world", "Lora", 18, 700]);
});

test("drink and food stand-ins: a cup and a plate from above, on a warm table", () => {
  const doc = emptyDoc();
  const [f] = parseMarkup(doc, `<Col><Rect name="Cup" w="160" h="160" art="drink 2"/><Rect name="Plate" w="160" h="160" art="food 1"/></Col>`);
  const [cup, plate] = f.children!;
  assert.deepEqual(cup.art, { kind: "drink", seed: 2 });
  const bg = css(cup, f, doc)["background-image"] ?? "";
  assert.match(bg, /#fbfaf7 0 27%/);
  assert.match(bg, /linear-gradient\(\d+deg, #f1ebe1, #d9c8ac\)$/);
  assert.match(css(plate, f, doc)["background-image"] ?? "", /#fbfaf7 0 33%/);
});

test("icons: each Lucide shape starts where it should, and its pairs stay relative", () => {
  // A joined relative "m" moved arrow heads off their shafts; an "M" in its place turned the
  // following pairs into absolute lines (search got crossed out). "M0 0m…" is both right.
  assert.equal(ICON_PATHS["arrow-right"], "M5 12h14M0 0m12 5 7 7-7 7");
  assert.equal(ICON_PATHS["search"], "M3 11a8 8 0 1 0 16 0a8 8 0 1 0 -16 0M0 0m21 21-4.3-4.3");
  // Every shape after the first that moves relatively starts from the origin.
  const bad = Object.entries(ICON_PATHS).filter(([, d]) => /(?<!M0 0)(?<=[\d.zZ])m-?[\d.]/.test(d));
  assert.ok(bad.length < 25, `${bad.length} icons join a relative move: ${bad.slice(0, 3).map(([k]) => k).join(", ")}`);
});

test("a row with space-between and no width fills its parent, so its ends can spread", () => {
  const doc = emptyDoc();
  const [f] = parseMarkup(doc, `<Col w="900"><Row justify="space-between"><Text size="12">Left</Text><Text size="12">Right</Text></Row><Row w="200" justify="space-between"><Text size="12">a</Text></Row><Row gap="8"><Text size="12">b</Text></Row></Col>`);
  assert.deepEqual(f.children!.map((c) => c.sizeW), ["fill", "fixed", "hug"]);
});

test("objects and photos by name: fetched once before the markup, the credit kept on the layer", async () => {
  clearAssets();
  const asked: string[] = [];
  const backend = {
    assetObject: async (path: string) => (asked.push(`object ${path}`), "data:image/png;base64,iVBORw0KGgo="),
    assetPhotos: async (q: string) => (asked.push(`photos ${q}`), [{ id: "de441509-2e6d-425a-8fe9-042c9847ce81", title: "latte art", creator: "Phil Denton", license: "by-sa", license_version: "2.0" }]),
    assetPhoto: async (id: string) => (asked.push(`photo ${id}`), "data:image/jpeg;base64,/9j/4AAQ"),
  } as unknown as Backend;
  assert.equal(findObject("coffee"), "hot beverage");
  assert.equal(findObject("Croissant"), "croissant");
  assert.equal(findObject("zzzz"), null);
  const ops = [{ op: "screen", name: "S", w: 390, h: 400, markup: `<Col><Image w="60" h="60" src="object:coffee"/><Frame w="fill" h="200" src="photo:Latte  Art"/><Image w="60" h="60" src="object:coffee"/></Col>` }] as Op[];
  const credits = await resolveAssets(backend, ops);
  assert.deepEqual(asked, ["object Hot beverage/3D/hot_beverage_3d.png", "photos latte art", "photo de441509-2e6d-425a-8fe9-042c9847ce81"]);
  assert.match(credits[0], /"latte art" by Phil Denton, BY-SA 2\.0 \(Openverse\)/);
  const { doc } = applyOps(emptyDoc(), ops);
  const [obj, photo] = doc.screens[0].children!;
  assert.equal(obj.imageFit, "contain");
  assert.match(photo.credit ?? "", /Phil Denton/);
  assert.match(toMarkup(doc, obj, 0), /src="object:coffee"/);
  await assert.rejects(resolveAssets(backend, [{ op: "screen", name: "T", w: 10, h: 10, markup: `<Image w="9" h="9" src="object:qwertyuiop"/>` }]), /no such 3D object/);
});

test("forms small models write are understood instead of costing a turn", () => {
  const doc = emptyDoc();
  const [f] = parseMarkup(doc, `<Col pad="34 20 55" fill="linear 180 #2a211b00 #2a211be0"><Frame name="Sheet" w="390" h="200" radius="26 26 0 0" fill="#fff"/><Row strokeW="1" stroke="#ddd" strokeSides="b"><Text size="14" textAlign="end">Rp 26.000</Text></Row><Text size="16">Kopi <Span family="Lora" italic="true">susu</Span></Text></Col>`);
  assert.deepEqual(f.layout!.pad, [34, 20, 55, 20]);
  assert.equal(f.gradient?.kind, "linear");
  const [sheet, row, t] = f.children!;
  assert.deepEqual(sheet.radii, [26, 26, 0, 0]);
  assert.equal(css(sheet, f, doc)["border-radius"], "26px 26px 0px 0px");
  assert.match(toMarkup(doc, sheet, 0), /radius="26 26 0 0"/);
  assert.deepEqual(row.strokeSides, [0, 0, 1, 0]);
  assert.equal(row.children![0].textAlign, "right");
  assert.equal(t.runs![1].family, "Lora");
  assert.throws(() => applyOps(emptyDoc(), [{ op: "screen", name: "S", w: 100, h: 100, markup: `<Col fill="#fff"><Frame name="Isi" w="10" h="10"/></Col>` }, { op: "add", parent: "Konten", markup: `<Rect w="1" h="1"/>` }]), /Frames: S \(.*\), Isi \(/);
});

test("a photo is taken only when its title or tags show the thing asked for", async () => {
  clearAssets();
  assert.equal(relevance({ id: "x", title: "Princeton Inc magazine", tags: ["poster"] }, ["kintamani", "honey"]), 0);
  assert.equal(relevance({ id: "x", title: "Coffee beans close up", tags: ["roast", "arabica"] }, ["roasted", "coffee", "beans"]), 4);
  // One shared word is not enough (a shop got cadets and a razor blade, 2026-11-09).
  assert.equal(relevance({ id: "x", title: "Cadets at the breakfast table", tags: ["military", "school"] }, ["ceramic", "bowls", "breakfast", "table"]), 0);
  assert.equal(relevance({ id: "x", title: "Gillette blade", tags: ["razor", "plate", "metal"] }, ["ceramic", "serving", "plate"]), 0);
  assert.equal(relevance({ id: "x", title: "Handmade ceramic plates", tags: ["pottery", "serving"] }, ["ceramic", "serving", "plate"]), 5);
  assert.equal(relevance({ id: "x", title: "Comfortable chair", tags: [] }, ["table"]), 0);
  const backend = {
    assetPhotos: async () => [{ id: "de441509-2e6d-425a-8fe9-042c9847ce81", title: "Old portrait", tags: ["woman"] }],
    assetPhoto: async () => "data:image/jpeg;base64,/9j/4AAQ",
  } as unknown as Backend;
  await assert.rejects(resolveAssets(backend, [{ op: "screen", name: "S", w: 10, h: 10, markup: `<Frame w="9" h="9" src="photo:oat milk barista"/>` }]), /no photo that shows it; use src="object:/);
});

test("a reference read out in words: background, ink and the brand accent from the pixels", () => {
  // 100 pixels: 70 off-white, 12 dark brown text, 10 orange, 8 teal.
  const px = new Uint8ClampedArray(400);
  const put = (from: number, to: number, c: number[]) => { for (let i = from; i < to; i++) px.set([...c, 255], i * 4); };
  put(0, 70, [252, 250, 247]);
  put(70, 82, [55, 23, 3]);
  put(82, 92, [242, 101, 34]);
  put(92, 100, [41, 189, 236]);
  const words = readPalette(px);
  assert.match(words, /background #fcfaf7/);
  assert.match(words, /ink #371703/);
  assert.match(words, /accent #f26522 \(orange\), second accent #29bdec \(teal\)/);
  assert.match(words, /light, warm, saturated/);
});

test("text laid on a photo gets a scrim under it, from the side it sits on, unless the agent painted one", async () => {
  clearAssets();
  const backend = {
    assetPhotos: async () => [{ id: "de441509-2e6d-425a-8fe9-042c9847ce81", title: "salad bowl", tags: ["salad"] }],
    assetPhoto: async () => "data:image/jpeg;base64,/9j/4AAQ",
  } as unknown as Backend;
  const ops = [{ op: "screen", name: "S", w: 390, h: 300, markup: `<Col><Frame name="Low" w="350" h="220" src="photo:salad bowl"><Text x="20" y="150" size="24" color="#ffffff">Sambal ijo</Text></Frame><Frame name="Mine" w="350" h="220" src="photo:salad bowl" fills="#00000080"><Text x="20" y="150" size="24" color="#ffffff">x</Text></Frame><Frame name="Bare" w="350" h="220" src="photo:salad bowl"/></Col>` }] as Op[];
  await resolveAssets(backend, ops);
  const { doc } = applyOps(emptyDoc(), ops);
  const [low, mine, bare] = doc.screens[0].children!;
  assert.match(gradientText(low.fills![0].gradient!), /^linear 180 #00000000@0 #00000000@38 #00000099@68 #000000cc@100$/);
  assert.equal(mine.fills!.length, 1, "the agent's own paint is kept");
  assert.equal(bare.fills, undefined, "no text, no scrim");
});

test("<CategoryTile> is a 3D object on a soft tile with its label, fetched like src=object", async () => {
  clearAssets();
  const asked: string[] = [];
  const backend = { assetObject: async (p: string) => (asked.push(p), "data:image/png;base64,iVBORw0KGgo=") } as unknown as Backend;
  const ops = [{ op: "screen", name: "S", w: 390, h: 200, markup: `<Row gap="16"><CategoryTile object="pizza" label="Pizza"/><CategoryTile object="coffee" label="Kopi" shape="circle" tint="#f6e3cf" size="64"/></Row>` }] as Op[];
  await resolveAssets(backend, ops);
  assert.deepEqual(asked, ["Pizza/3D/pizza_3d.png", "Hot beverage/3D/hot_beverage_3d.png"]);
  const { doc } = applyOps(emptyDoc(), ops);
  const [pizza, kopi] = doc.screens[0].children!;
  const [tile, label] = pizza.children!;
  assert.deepEqual([tile.w, tile.radius, label.text], [72, 20, "Pizza"]);
  assert.equal(tile.children![0].imageFit, "contain");
  assert.deepEqual([kopi.children![0].radius, kopi.children![0].fill], [32, "#f6e3cf"]);
  assert.throws(() => parseMarkup(doc, `<CategoryTile label="x"/>`), /needs object=/);
});

test("a clickable prototype: link and transition kept in markup, the page shows one screen and taps go", () => {
  const { doc } = applyOps(emptyDoc(), [
    { op: "screen", name: "Beranda", w: 390, h: 400, markup: `<Col fill="#fff"><Row name="Kartu" h="60" fill="#e8744f" link="Detail" transition="fade"><Text size="14">Sate</Text></Row></Col>` },
    { op: "screen", name: "Detail", w: 390, h: 400, markup: `<Col fill="#fff"><Row name="Kembali" w="44" h="44" fill="#eee" link="back"><Text size="14">x</Text></Row></Col>` },
  ]);
  const card = doc.screens[0].children![0];
  assert.deepEqual([card.link, card.transition], ["Detail", "fade"]);
  assert.match(toMarkup(doc, card, 0), /link="Detail" transition="fade"/);
  const page = toPrototypePage(doc, "P");
  assert.match(page, /<section class="proto on" data-screen="Beranda"/);
  assert.match(page, /<section class="proto" data-screen="Detail"/);
  assert.match(page, /data-link="Detail" data-transition="fade"/);
  assert.match(page, /data-link="back" data-transition="slide"/);
  assert.throws(() => parseMarkup(doc, `<Rect w="1" h="1" transition="zoom"/>`), /slide \/ fade \/ none/);
});

test("stagger plays a frame's animate on each child in turn", () => {
  const doc = emptyDoc();
  const [f] = parseMarkup(doc, `<Col stagger="80" animate="fade-up 400 delay 100"><Text size="14">a</Text><Text size="14">b</Text><Text size="14" animate="pop 300">c</Text></Col>`);
  assert.equal(f.animate, undefined);
  assert.deepEqual(f.children!.map((c) => [c.animate?.kind, c.animate?.delay ?? 0]), [["fade-up", 100], ["fade-up", 180], ["pop", 0]]);
  assert.match(toMarkup(doc, f, 2), /animate="fade-up 400 delay 180"/);
});

test("variant changes are read like markup: a stand-in by name draws, a wrong layer is told", () => {
  const variants = { Satu: { Foto: { art: "landscape 1" } }, Dua: { Foto: { art: "landscape 2", fill: "#ffffff" } } };
  const out = applyOps(emptyDoc(), [
    { op: "component", name: "Kartu", markup: `<Col name="Kartu" w="200"><Image name="Foto" w="200" h="100" art="landscape 1"/></Col>`, properties: [{ name: "gambar", type: "variant", default: "Satu", variants } as never] },
    { op: "screen", name: "S", w: 400, h: 400, markup: `<Col w="400" h="400"><Kartu gambar="Dua"/></Col>` },
  ]);
  const photo = resolved(out.doc, out.doc.screens[0]).children![0].children![0];
  assert.deepEqual(photo.art, { kind: "landscape", seed: 2 });
  assert.equal(photo.fill, "#ffffff");
  assert.ok(toSinglePage(out.doc, "x").length > 0);
  assert.throws(() => applyOps(emptyDoc(), [{ op: "component", name: "K", markup: `<Col name="K" w="20"><Rect name="A" w="10" h="10"/></Col>`, properties: [{ name: "v", type: "variant", default: "x", variants: { x: { B: { fill: "#000" } } } } as never] }]), /no layer "B" in K\. Its layers: K, A/);
});

test("Ring puts different items evenly round a circle, the leading shape on the line, spokes to each", () => {
  const doc = emptyDoc();
  const item = (t: string) => `<Col gap="10" align="center"><Frame w="96" h="96" radius="48"/><Text size="12">${t}</Text></Col>`;
  const [ring] = parseMarkup(doc, `<Ring radius="200" ring="#e8c07a 1" spokes="#e8c07a 1 from 100">${["A", "B", "C", "D", "E", "F", "G"].map(item).join("")}</Ring>`);
  const kids = ring.children!;
  assert.equal(kids.filter((k) => k.name === "Circle").length, 1);
  assert.equal(kids.filter((k) => k.name === "Spoke").length, 7);
  const cells = kids.filter((k) => k.layout);
  assert.equal(cells.length, 7);
  const c = ring.w / 2;
  // Each disc's centre: the cell's centre moved up by the label below it.
  const label = 12 * 1.35, drop = (96 + 10 + label) / 2 - 48;
  const dist = cells.map((k) => Math.hypot(k.x + k.w / 2 - c, k.y + k.h / 2 - drop - c));
  for (const d of dist) assert.ok(Math.abs(d - 200) < 0.1, `distance ${d}`);
  assert.ok(Math.abs(cells[0].x + cells[0].w / 2 - c) < 0.01, "the first item at the top");
  assert.throws(() => parseMarkup(doc, `<Ring radius="10"><Rect w="4" h="4"/></Ring>`), /20\.\.2000/);
  assert.throws(() => parseMarkup(doc, `<Ring spokes="1 2"><Rect w="4" h="4"/></Ring>`), /a colour first/);
});

test("a bare attribute reads as true, as in HTML", () => {
  const [t] = parseTags('<Text size="14" underline italic="false">Kenapa tiap Selasa?</Text>');
  assert.deepEqual(t.attrs, { size: "14", underline: "true", italic: "false" });
  assert.equal(t.kids[0], "Kenapa tiap Selasa?");
});

test("Alt inside a screen measures the four gaps to its edges", () => {
  const gaps = distances({ id: "a", x: 20, y: 100, w: 300, h: 40 }, { id: "s", x: 0, y: 0, w: 390, h: 844 });
  assert.deepEqual(gaps.map((g) => g.value), [20, 70, 100, 704]);
});
