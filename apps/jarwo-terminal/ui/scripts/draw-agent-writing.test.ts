// What agents write: their first real runs, the kit, paint, pictures, style
// directions, the reference library and versions of a screen.
import assert from "node:assert/strict";
import { test } from "node:test";
import { toMarkup } from "../src/domains/design/model/markup/markup.ts";
import { css, emptyDoc, normalize, shape, type DrawNode } from "../src/domains/design/model/document.ts";
import { applyOps } from "../src/domains/design/model/ops.ts";
import { cleanTags, matches, protectedIds, referenceNodes, score, unknownTags, withoutReferences } from "../src/domains/design/references/refs.ts";

test("from the first real run: line height in px, absolute in a layout, an instance keeps its component's place", () => {
  const { doc } = applyOps(emptyDoc(), [
    { op: "component", name: "Nav", markup: '<Row name="Nav" x="0" y="790" w="390" h="54"><Text>x</Text></Row>' },
    { op: "screen", name: "A", w: 390, h: 844, markup: '<Frame><Nav/><Nav y="10"/></Frame>' },
    { op: "screen", name: "B", w: 390, h: 844, markup: '<Col pad="20"><Text name="T" lineHeight="28">a</Text><Text name="U" lineHeight="1.4">b</Text><Rect name="R" absolute="true" x="300" y="-10" w="50" h="50" rotation="12"/></Col>' },
  ]);
  const [nav, other] = doc.screens[0].children!;
  assert.deepEqual([nav.x, nav.y], [0, 790]);
  assert.equal(other.y, 10);
  const b = doc.screens[1];
  const of = (name: string) => css(b.children!.find((n) => n.name === name)!, b, doc);
  assert.equal(of("T")["line-height"], "28px");
  assert.equal(of("U")["line-height"], "1.4");
  const r = of("R");
  assert.deepEqual([r.position, r.left, r.top], ["absolute", "300px", "-10px"]);
  assert.match(toMarkup(doc, b), /absolute="true"/);
});

test("what agents write first: style, a text layer by name, overlap by a negative gap, rings, groups and grids that fit", () => {
  const { doc } = applyOps(emptyDoc(), [
    { op: "tokens", styles: { h1: { fontSize: 30 } } },
    { op: "component", name: "Tombol", markup: '<Row name="Tombol" w="200" h="48"><Text name="Label">Pay</Text></Row>' },
    { op: "screen", name: "A", w: 390, h: 844, markup: '<Col pad="20"><Text name="T" style="h1">Hi</Text><Tombol Label="Bayar"/><Row name="Stack" gap="-8"><Ellipse name="A1" w="32" h="32" fill="#f00"/><Ellipse name="A2" w="32" h="32" fill="#0f0"/></Row><Ellipse name="Ring" w="100" h="100" gradient="angular 0 #f00@0 #f00@40 #00f@40 #00f@100"/><Group name="G"><Rect x="0" y="0" w="12" h="12"/><Rect x="20" y="6" w="12" h="12"/></Group><Grid name="Grid" cols="2"><Col name="Cell"><Text>a</Text></Col></Grid><Col name="Hug"><Text>long</Text></Col></Col>' },
  ]);
  const root = doc.screens[0];
  const by = (name: string, list = root.children!): DrawNode | undefined => {
    for (const n of list) {
      if (n.name === name) return n;
      const hit = n.children && by(name, n.children);
      if (hit) return hit;
    }
  };
  assert.equal(by("T")!.textStyle, "h1");
  const button = root.children!.find((n) => n.type === "instance")!;
  assert.equal(button.over?.Label?.text, "Bayar");
  const stack = by("Stack")!;
  assert.equal(css(stack, root, doc).gap, "0px");
  assert.equal(css(by("A2")!, stack, doc)["margin-left"], "-8px");
  assert.match(css(by("Ring")!, root, doc).background, /^conic-gradient\(from 0deg,#f00 0%,#f00 40%,#00f 40%,#00f 100%\)$/);
  assert.match(toMarkup(doc, by("Ring")!), /gradient="angular 0 #f00@0 #f00@40 #00f@40 #00f@100"/);
  assert.deepEqual([by("G")!.w, by("G")!.h], [32, 18]);
  assert.equal(by("Cell")!.sizeW, "fill");
  assert.equal(css(by("Hug")!, root, doc)["max-width"], "100%");
});

test("the kit: icons by name, a status bar, charts from data, and a wrong icon names close ones", () => {
  const { doc } = applyOps(emptyDoc(), [{ op: "screen", name: "K", w: 390, h: 844, markup: '<Frame><StatusBar color="#111"/><Icon name="bell" size="20" color="$ink" x="10" y="60"/><Chart type="donut" data="50 30 20" size="120" x="10" y="100" value="Rp 2 jt"/><Chart type="bar" data="2 4 8" labels="S M T" highlight="2" x="10" y="240" w="200"/><Chart type="line" data="1 3 2 5" x="10" y="400" dot="3"/><Chart type="ring" data="72" size="60" x="200" y="100"/><Chart type="progress" data="40" w="200" x="10" y="560"/></Frame>' }]);
  const [bar, bell, donut, bars, line, ring, progress] = doc.screens[0].children!;
  assert.equal(bar.name, "StatusBar");
  assert.equal(bar.children!.length, 2);
  assert.equal(bell.type, "vector");
  assert.deepEqual([bell.w, bell.vb, bell.stroke], [20, [24, 24], "$ink"]);
  assert.ok(bell.path!.startsWith("M"));
  assert.equal(donut.children!.filter((c) => c.type === "vector").length, 3);
  assert.equal(donut.children!.at(-1)!.name, "Centre");
  assert.equal(bars.children!.length, 3);
  assert.equal(bars.children![2].children![0].h > bars.children![0].children![0].h, true);
  assert.deepEqual(line.children!.map((c) => c.name), ["Line", "Dot"]);
  assert.equal(ring.children!.length, 2);
  assert.equal(progress.children![0].w, 80);
  assert.throws(() => applyOps(emptyDoc(), [{ op: "screen", name: "X", markup: '<Frame><Icon name="notification-bell"/></Frame>' }]), /close: .*bell/);
});

test("layered paint: fills with blend, strokes as rings, texture, art, glass, smooth corners, a mask, read back as markup", () => {
  const { doc } = applyOps(emptyDoc(), [{ op: "screen", name: "P", w: 390, h: 844, markup: '<Frame><Rect name="Card" x="20" y="20" w="300" h="180" radius="24" smooth="0.6" fill="#183a2c" fills="noise 12% overlay; radial at 80 10 #d4f36b66 #d4f36b00 screen" strokes="#ffffff40 1 inside; #000 2 outside" texture="lines 120 #d4f36b 12%" blend="multiply"/><Rect name="Glass" x="40" y="220" w="200" h="100" glass="16"/><Rect name="Photo" x="20" y="340" w="160" h="160" art="portrait 3"/><Ellipse name="M" x="200" y="340" w="100" h="100" mask="true"/><Rect name="Under" x="190" y="330" w="140" h="140" fill="#f00"/></Frame>' }]);
  const s = doc.screens[0];
  const by = (name: string) => s.children!.find((n) => n.name === name)!;
  const card = css(by("Card"), s, doc);
  assert.match(card["background-image"], /^repeating-linear-gradient.*url\("data:image\/svg\+xml.*radial-gradient\(circle at 80% 10%/);
  assert.match(card["background-blend-mode"], /normal, overlay, screen/);
  assert.equal(card["background-color"], "#183a2c");
  assert.match(card["box-shadow"], /inset 0 0 0 1px #ffffff40, 0 0 0 2px #000/);
  assert.equal(card["mix-blend-mode"], "multiply");
  assert.match(card["corner-shape"], /superellipse\(1\.72\)/);
  assert.match(css(by("Glass"), s, doc)["backdrop-filter"], /blur\(16px\)/);
  assert.match(css(by("Photo"), s, doc)["background-image"], /radial-gradient\(ellipse 19% 16%/);
  assert.equal(css(by("M"), s, doc).visibility, "hidden");
  assert.equal(css(by("Under"), s, doc)["clip-path"], "ellipse(50px 50px at 60px 60px)");
  const back = toMarkup(doc, by("Card"));
  assert.match(back, /fills="noise 12% overlay; radial at 80 10 #d4f36b66@0 #d4f36b00@100 screen"/);
  assert.match(back, /strokes="#ffffff40 1; #000 2 outside"/);
  assert.match(back, /smooth="0.6"/);
  const again = applyOps(doc, [{ op: "replace", id: by("Card").id, markup: back }]).doc;
  assert.deepEqual(again.screens[0].children![0].fills, by("Card").fills);
});

test("a picture by its source: the document's own, or an error that says what to do", () => {
  const url = "data:image/png;base64,iVBORw0KGgo=";
  const { doc } = applyOps(emptyDoc(), [{ op: "screen", name: "I", markup: `<Frame><Image name="A" src="assets/a.png" image="${url}" w="100" h="80" focus="60 35"/></Frame>` }]);
  const a = doc.screens[0].children![0];
  assert.deepEqual([a.src, a.image, a.focus], ["assets/a.png", url, [60, 35]]);
  assert.match(css(a, doc.screens[0], doc).background, /60% 35%\/cover/);
  const again = applyOps(doc, [{ op: "add", parent: doc.screens[0].id, markup: '<Image name="B" src="assets/a.png" w="50" h="50"/>' }]).doc;
  assert.equal(again.screens[0].children![1].image, url);
  assert.throws(() => applyOps(doc, [{ op: "add", parent: doc.screens[0].id, markup: '<Image src="assets/none.png"/>' }]), /art="portrait 3"/);
  assert.match(toMarkup(doc, a), /src="assets\/a.png"/);
});

test("a style direction fills the tokens; a copy of a screen sits beside it for a variation", () => {
  const { doc } = applyOps(emptyDoc(), [
    { op: "tokens", direction: "editorial" },
    { op: "screen", name: "Home", w: 390, h: 844, markup: '<Col fill="$bg"><Text style="title">Hi</Text></Col>' },
    { op: "copy", name: "Home" },
    { op: "copy", name: "Home", as: "Home dark" },
  ]);
  // A dark mode is made only when asked: a design without one gets the light values alone.
  assert.deepEqual(doc.tokens!.accent, { light: "#9f4724" });
  assert.equal(doc.styles!.title.fontFamily, "Lora");
  assert.deepEqual(doc.screens.map((s) => s.name), ["Home", "Home · B", "Home dark"]);
  assert.ok(doc.screens[1].x > doc.screens[0].x + 389);
  assert.notEqual(doc.screens[1].children![0].id, doc.screens[0].children![0].id);
  assert.throws(() => applyOps(doc, [{ op: "tokens", direction: "vaporwave" }]), /no direction/);
});

test("library pictures are scored by shared tags: product 0.5, platform 0.3, mood 0.2; under 0.6 is not picked", () => {
  const wanted = cleanTags({ product: "services", platform: ["phone"], mood: "friendly, calm", style: "vaporwave" });
  assert.deepEqual(wanted, { product: ["services"], platform: ["phone"], mood: ["friendly", "calm"] });
  assert.deepEqual(unknownTags({ product: "laundry", mood: "calm" }), ['product "laundry"']);
  assert.deepEqual(score({ product: ["services"], platform: ["phone"] }, wanted), { total: 0.8, parts: { product: 0.5, platform: 0.3, mood: 0 } });
  const items = [
    { id: "a", tags: { product: ["finance"], platform: ["phone"], mood: ["calm"] } },
    { id: "b", tags: { product: ["services"], platform: ["web"], mood: ["friendly"] } },
    { id: "c", tags: { product: ["services"], platform: ["phone"], mood: ["calm"] } },
  ];
  assert.deepEqual(matches(items, wanted).map((m) => [m.id, m.score.total]), [["c", 1], ["b", 0.7]]);
});

test("references the owner marked are read-only to the agent and need a brief before new screens", () => {
  const base = applyOps(emptyDoc(), [{ op: "screen", name: "Shot", w: 400, h: 300, markup: '<Frame fill="#eee"><Rect name="Pic" w="100" h="100"/></Frame>' }]).doc;
  base.screens[0].ref = true;
  base.screens[0].refNote = "palette only";
  const pic = base.screens[0].children![0].id;
  assert.deepEqual(referenceNodes(base).map((r) => r.node.name), ["Shot"]);
  assert.ok(protectedIds(base).has(pic));
  assert.throws(() => applyOps(base, [{ op: "set", id: pic, props: { fill: "#000" } }]), /reference the owner marked/);
  assert.throws(() => applyOps(base, [{ op: "copy", name: "Shot" }]), /reference the owner marked/);
  assert.throws(() => applyOps(base, [{ op: "screen", name: "Home", markup: "<Col/>" }]), /write op brief first/);
  assert.throws(() => applyOps(base, [{ op: "brief", own: "x" }]), /brief needs main .* or from/);
  const { doc } = applyOps(base, [
    { op: "brief", from: [{ ref: "Shot", take: "the palette" }], skip: "its layout", own: "a weight dial" },
    { op: "screen", name: "Home", markup: '<Col><Rect name="Mine" w="10" h="10" fill="#f00"/></Col>' },
  ]);
  assert.deepEqual(doc.brief, { from: [{ ref: "Shot", take: "the palette" }], skip: "its layout", own: "a weight dial" });
  // A marked layer inside a design screen: kept out of what is exported.
  doc.screens[1].children![0].ref = true;
  const clean = withoutReferences(doc);
  assert.deepEqual(clean.screens.map((s) => s.name), ["Home"]);
  assert.equal(clean.screens[0].children!.length, 0);
  assert.equal(doc.screens.length, 2);
  // Pictures from outside the design (library, folder) also ask for a brief.
  const fresh = { ...emptyDoc(), needsBrief: true };
  assert.throws(() => applyOps(fresh, [{ op: "screen", name: "A" }]), /write op brief first/);
  assert.equal(applyOps(fresh, [{ op: "brief", from: [{ ref: "Library 1", take: "density" }], own: "y" }, { op: "screen", name: "A" }]).doc.needsBrief, undefined);
  assert.equal(normalize({ ...doc, useJev: true }).useJev, true);
});

test("a whole screen is never replaced to make a version; a copy goes to another page", () => {
  const { doc } = applyOps(emptyDoc(), [{ op: "screen", name: "Pendaftaran", markup: '<Col><Text>Form</Text></Col>' }]);
  const id = doc.screens[0].id;
  assert.throws(() => applyOps(doc, [{ op: "replace", id, markup: '<Col name="Beranda"/>' }]), /is a whole screen/);
  assert.throws(() => applyOps(doc, [{ op: "screen", name: "Pendaftaran", page: "Versi 2", markup: "<Col/>" }]), /use \{op:"copy"/);
  const two = applyOps(doc, [{ op: "copy", name: "Pendaftaran", as: "Pendaftaran B", page: "Versi 2" }]).doc;
  assert.deepEqual(two.screens.map((s) => [s.name, s.page ?? "Page 1"]), [["Pendaftaran", "Page 1"], ["Pendaftaran B", "Versi 2"]]);
  assert.deepEqual(two.pages, ["Page 1", "Versi 2"]);
  const again = applyOps(doc, [{ op: "screen", name: "Pendaftaran", markup: "<Col/>" }]);
  assert.match(again.notes.join(" "), /replaced in place/);
});
