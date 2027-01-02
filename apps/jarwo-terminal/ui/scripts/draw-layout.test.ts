// The layout step: a screen's boxes before its colours and content, the owner's approval,
// content that goes in a box without moving it, and what a box may do outside the grid.
import assert from "node:assert/strict";
import { test } from "node:test";
import { exampleText, nearestExample } from "../src/domains/design/agent/examples.ts";
import { LAYOUT_EXAMPLES } from "../src/domains/design/data/layout-examples.ts";
import { boxLine, isStiff, layoutFaults } from "../src/domains/design/model/boxes.ts";
import { emptyDoc, type DrawDoc, type DrawNode } from "../src/domains/design/model/document.ts";
import { toMarkup } from "../src/domains/design/model/markup/markup.ts";
import { applyOps, type Op } from "../src/domains/design/model/ops.ts";
import { boxScreen, shownAt } from "../src/domains/design/render/box-view.ts";

const BOXES = [
  { name: "Title", x: 24, y: 60, w: 342, h: 60, kind: "text", rank: 2 },
  { name: "Cup", x: 180, y: 180, w: 280, h: 300, kind: "picture", rank: 1, free: "overlap edge", rotate: -8 },
  { name: "Order", x: 24, y: 740, w: 342, h: 56, kind: "action", radius: 28 },
];
const layout: Op = { op: "layout", screen: "Coffee", w: 390, h: 844, boxes: BOXES };
const box = (doc: DrawDoc, name: string): DrawNode => doc.screens[0].children!.find((b) => b.name === name)!;

test("op layout makes named boxes that wait for the owner; a tilt written with degrees is free by itself", () => {
  const { doc, notes, fresh } = applyOps(emptyDoc(), [layout]);
  const [s] = doc.screens;
  assert.equal(s.waiting, true);
  assert.equal(s.children!.length, 3);
  assert.equal(fresh.length, 3);
  assert.deepEqual(box(doc, "Cup").box, { kind: "picture", rank: 1, free: ["tilt", "overlap", "edge"] });
  assert.equal(box(doc, "Cup").rotation, -8);
  assert.equal(s.grids?.[0].count, 4);
  assert.match(notes.join(" "), /STOP/);
  assert.match(boxLine(s), /WAITING.*Cup \[picture; seen 1; may tilt, overlap, edge\]/);
});

test("nothing goes in a waiting screen until the owner approves, in their own words", () => {
  const { doc } = applyOps(emptyDoc(), [layout]);
  const fill: Op = { op: "fill", screen: "Coffee", boxes: { Title: "<Text>Kopi</Text>" } };
  assert.throws(() => applyOps(doc, [fill]), /has not approved the layout/);
  assert.throws(() => applyOps(doc, [{ op: "add", parent: doc.screens[0].id, markup: "<Text>x</Text>" }]), /has not approved/);
  assert.throws(() => applyOps(doc, [{ op: "replace", id: box(doc, "Cup").id, markup: "<Text>x</Text>" }]), /has not approved/);
  assert.throws(() => applyOps(doc, [{ op: "approve", screen: "Coffee" }]), /owner's own words/);
  const done = applyOps(doc, [{ op: "approve", screen: "Coffee", said: "ok, lanjut" }, fill]);
  assert.equal(done.doc.screens[0].waiting, undefined);
  assert.equal(box(done.doc, "Title").children![0].text, "Kopi");
  // With nobody there to approve, the same batch goes on.
  assert.equal(applyOps(emptyDoc(), [layout, fill], true).doc.screens[0].waiting, undefined);
});

test("content never moves its box: a Row becomes the box, a picture paints it, text wraps in it", () => {
  const { doc } = applyOps(emptyDoc(), [layout, { op: "fill", screen: "Coffee", boxes: {
    Title: "<Text size=\"40\">Kopi susu gula aren</Text>",
    Cup: '<Image art="drink 1" w="900" h="900"/>',
    Order: '<Row x="5" y="5" w="10" h="10" fill="#111" align="center" justify="center"><Text color="#fff">Pesan</Text></Row>',
  } }], true);
  const [title, cup, order] = ["Title", "Cup", "Order"].map((n) => box(doc, n));
  assert.deepEqual([title.children![0].w, title.children![0].sizeW], [342, undefined]);
  assert.deepEqual([cup.x, cup.y, cup.w, cup.h, cup.rotation, cup.type], [180, 180, 280, 300, -8, "frame"]);
  assert.equal(cup.art?.kind, "drink");
  assert.deepEqual([order.x, order.y, order.w, order.h, order.radius, order.fill], [24, 740, 342, 56, 28, "#111"]);
  assert.equal(order.layout?.dir, "row");
  assert.equal(order.name, "Order");
  // A box written again keeps its place and what is in it.
  const moved = applyOps(doc, [{ op: "layout", screen: "Coffee", boxes: [{ name: "Title", y: 80 }] }]).doc;
  assert.deepEqual([box(moved, "Title").y, box(moved, "Title").w, box(moved, "Title").children!.length], [80, 342, 1]);
  assert.equal(moved.screens[0].waiting, undefined, "a change to an approved layout does not stop the work");
});

test("a laid out screen is filled, not written again; a wrong box name lists the boxes", () => {
  const { doc } = applyOps(emptyDoc(), [layout], true);
  assert.throws(() => applyOps(doc, [{ op: "screen", name: "Coffee", markup: "<Col/>" }]), /laid out in boxes/);
  assert.throws(() => applyOps(doc, [{ op: "fill", screen: "Coffee", boxes: { Judul: "<Text>x</Text>" } }]), /no box "Judul".*Title, Cup, Order/);
  assert.throws(() => applyOps(emptyDoc(), [{ ...layout, boxes: [{ name: "A", x: 0, y: 0, w: 10 }] }]), /needs h/);
  assert.throws(() => applyOps(emptyDoc(), [{ ...layout, boxes: [{ ...BOXES[0], free: "fly" }] }]), /one or more of tilt, overlap, edge/);
});

test("only a tidy box is held to the grid, and a screen of tidy boxes is called stiff", () => {
  const of = (boxes: Op["boxes"], intent?: Op["intent"]) => applyOps(emptyDoc(), [{ ...layout, boxes, intent }]).doc.screens[0];
  assert.deepEqual(layoutFaults(of(BOXES)), []);
  const out = layoutFaults(of([{ name: "A", x: -20, y: 0, w: 200, h: 100 }, { name: "B", x: 100, y: 50, w: 200, h: 100 }]));
  assert.match(out[0], /"A" runs off the screen/);
  assert.match(out[1], /"A" and "B" run into each other/);
  // Whole inside another: a label on a scene.
  assert.deepEqual(layoutFaults(of([{ name: "A", x: 0, y: 0, w: 390, h: 400 }, { name: "B", x: 24, y: 24, w: 100, h: 40 }])), []);
  const tidy = BOXES.map(({ free: _f, rotate: _r, ...b }) => ({ ...b, x: 24, w: 300 }));
  assert.equal(isStiff(of(tidy)), true);
  assert.equal(isStiff(of(tidy, { type: "settings" })), false);
  assert.equal(isStiff(of(BOXES)), false);
});

test("the boxes are shown on their own; a name belongs to its box", () => {
  const { doc } = applyOps(emptyDoc(), [layout, { op: "fill", screen: "Coffee", boxes: { Title: "<Text>Kopi</Text>" } }], true);
  const [s] = doc.screens;
  const view = boxScreen(s, "id");
  assert.equal(view.fill, "#f2f3f5");
  const cup = view.children!.find((b) => b.name === "Cup")!;
  assert.deepEqual([cup.strokeStyle, cup.stroke, cup.rotation], ["dashed", "#d9480f", -8]);
  assert.deepEqual(cup.children!.map((t) => t.text), ["Cup", "Miring, Menumpuk, Keluar tepi"]);
  assert.ok(cup.children!.every((t) => t.id === cup.id));
  assert.equal(shownAt(s, "result"), s);
  assert.equal(shownAt({ ...s, waiting: true }, "result").fill, "#f2f3f5");
});

test("a box's mark is read and written in markup", () => {
  const { doc } = applyOps(emptyDoc(), [layout], true);
  assert.match(toMarkup(doc, box(doc, "Cup")), /box="picture" rank="1" free="tilt overlap edge"/);
  const set = applyOps(doc, [{ op: "set", id: box(doc, "Cup").id, props: { free: "none", rank: 3 } }]).doc;
  assert.deepEqual(box(set, "Cup").box, { kind: "picture", rank: 3, free: undefined });
});

test("the worked screens obey the rules they teach: they apply, no tidy box is out of place, none is stiff", () => {
  const offline = (ops: Op[]) => JSON.parse(JSON.stringify(ops).replace(/src=\\"(object|photo):[^"]*\\"/g, 'art=\\"portrait 1\\"')) as Op[];
  for (const e of LAYOUT_EXAMPLES) {
    const { doc } = applyOps(emptyDoc(), offline(e.ops), true);
    const [s] = doc.screens;
    assert.equal(s.name, e.name);
    assert.deepEqual(layoutFaults(s), [], e.name);
    assert.equal(isStiff(s), false, e.name);
    for (const b of s.children!.filter((c) => c.box)) assert.ok(b.children?.length || b.gradient || b.image || b.art || b.type !== "frame", `${e.name}: ${b.name} is filled`);
    // What is written back can be read again.
    assert.ok(toMarkup(doc, s).includes(e.name));
    assert.match(exampleText(e.name), /"op":"layout"[\s\S]*"op":"fill"/);
  }
  assert.match(exampleText(""), /- Kopi \(/);
  assert.equal(nearestExample("travel").name, "Kereta");
  assert.ok(nearestExample("no such product"));
});
