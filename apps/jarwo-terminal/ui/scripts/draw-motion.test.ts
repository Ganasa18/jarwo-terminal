import assert from "node:assert/strict";
import { test } from "node:test";
import { applyOps } from "../src/domains/design/model/ops.ts";
import { parseMarkup, toMarkup } from "../src/domains/design/model/markup/markup.ts";
import { css, emptyDoc } from "../src/domains/design/model/document.ts";
import { summary } from "../src/domains/design/agent/agent.ts";
import { toSinglePage } from "../src/domains/design/export/export.ts";
import { builtinMotion, carouselMotion, motionSheet, motionText, parseKeys, tracksFor, valueAt } from "../src/domains/design/model/motion/motion.ts";

test("keyframes read and write back, values interpolate, hold holds", () => {
  const keys = parseKeys("x", "0%:0 50%:-100~spring 100%:0");
  assert.deepEqual(keys[1], { at: 50, v: -100, ease: "spring" });
  const t = { prop: "x" as const, keys };
  assert.equal(valueAt(t, 25), -50);
  assert.equal(valueAt({ prop: "x", ease: "hold", keys: parseKeys("x", "0%:0 100%:-100") }, 25), 0);
  assert.throws(() => parseKeys("x", "50:3"), /at%:value/);
  assert.throws(() => parseKeys("x", "0%:1~bouncy"), /ease/);
});

test("a carousel holds each slide, moves by its step and the dots follow", () => {
  const m = carouselMotion({ hold: 2500, move: 500 }, 3, 262);
  assert.equal(m.ms, 9000);
  const x = m.tracks.find((t) => t.prop === "x")!;
  assert.equal(valueAt(x, 20), 0);
  assert.equal(valueAt(x, 50), -262);
  assert.equal(valueAt(x, 80), -524);
  const dots = m.tracks.find((t) => t.prop === "active")!;
  assert.equal(dots.on, "dots");
  assert.equal(valueAt(dots, 50), 2);
});

test("a motion from markup goes to the list, layers use it, the agent reads it", () => {
  const out = applyOps(emptyDoc(), [
    { op: "motion", markup: `<Motion name="Promo" carousel="hold 2000 move 400"/>` },
    { op: "screen", name: "Home", w: 390, h: 844, markup: `<Frame name="Car" w="300" h="150" clip="true"><Row name="Slides" gap="10" motion="Promo"><Rect w="250" h="150"/><Rect w="250" h="150"/><Rect w="250" h="150"/><Rect w="250" h="150"/></Row></Frame><Dots y="160" count="4" motion="Promo"/>` },
  ]);
  const doc = out.doc;
  const m = doc.motions![0];
  // Follows the row: 4 slides, 260 px apart.
  assert.equal(m.ms, 4 * 2400);
  assert.equal(Math.min(...m.tracks[0].keys.map((k) => Number(k.v))), -780);
  const slides = doc.screens[0].children![0].children![0];
  const dots = doc.screens[0].children![1];
  assert.deepEqual(tracksFor(m, slides).map((t) => t.prop), ["x"]);
  assert.deepEqual(tracksFor(m, dots).map((t) => t.prop), ["active"]);
  assert.match(css(slides, doc.screens[0].children![0], doc).animation, /^dwm-promo\w*-self\w*-t 9600ms linear 0ms infinite both$/);
  assert.equal(css(dots, doc.screens[0], doc).animation, undefined);
  assert.match(css(dots.children![2], dots, doc).animation, /-a2 9600ms/);
  const sheet = motionSheet(doc);
  assert.match(sheet, /@keyframes dwm-promo\w*-self\w*-t\{0%\{translate:0px 0px/);
  assert.match(sheet, /-a3\{/);
  assert.match(toMarkup(doc, slides, 1), /motion="Promo"/);
  assert.match(summary(doc, "d"), /Promo: 9\.6 s loop, x · active\(dots\); on Slides, Dots/);
  assert.match(toSinglePage(doc, "d"), /@keyframes dwm-promo/);
  assert.deepEqual(out.notes.filter((n) => /names no motion/.test(n)), []);
});

test("tracks, built-in names, delay and start", () => {
  const doc = emptyDoc();
  const [a, b, c] = parseMarkup(doc, `<Motion name="Card in" ms="600"><Track prop="y" ease="spring">0%:24 100%:0</Track><Track prop="opacity">0%:0 100%:1</Track></Motion>
    <Rect w="10" h="10" delay="120" motion="Card in" start="view"/><Rect w="10" h="10" motion="Fade up" delay="80"/><Rect w="10" h="10" motion="Nope"/>`);
  assert.deepEqual(a.motion, { name: "Card in", delay: 120, start: "view" });
  assert.deepEqual(b.animate, { kind: "fade-up", ms: 450, delay: 80 });
  assert.equal(b.motion, undefined);
  const s = css(a, null, doc);
  assert.equal(s["animation-timeline"], "view()");
  assert.match(s.animation, /-t 600ms linear 0ms 1 both, dwm-card-in\w*-self\w*-o/);
  assert.match(motionText(doc.motions![0]), /<Track prop="y" ease="spring">0%:24 100%:0<\/Track>/);
  assert.equal(c.motion?.name, "Nope");
  assert.throws(() => parseMarkup(doc, `<Motion name="Fade up"><Track prop="x">0%:0 100%:1</Track></Motion>`), /built-in/);
  assert.throws(() => parseMarkup(doc, `<Motion name="X"><Track prop="width">0%:0</Track></Motion>`), /prop/);
  assert.equal(builtinMotion("float").tracks[0].keys[1].v, -8);
  const out = applyOps(emptyDoc(), [{ op: "screen", name: "S", w: 100, h: 100, markup: `<Rect name="R" w="10" h="10"/>` }]);
  const r = out.doc.screens[0].children![0];
  const notes = applyOps(out.doc, [{ op: "set", id: r.id, props: { motion: "Ghost" } }]).notes;
  assert.ok(notes.some((n) => /names no motion: Ghost/.test(n)));
});
