import assert from "node:assert/strict";
import { test } from "node:test";
import { applyOps } from "../src/domains/design/model/ops.ts";
import { parseMarkup, toMarkup } from "../src/domains/design/model/markup/markup.ts";
import { emptyDoc } from "../src/domains/design/model/document.ts";
import { summary } from "../src/domains/design/agent/agent.ts";
import { guessType, patternText, recipeText, unusedFeatures } from "../src/domains/design/agent/patterns.ts";

const start = () => ({ ...emptyDoc(), refsChecked: true });

test("a screen's intent: written, guessed from its name, shown to the agent", () => {
  const out = applyOps(start(), [
    { op: "screen", name: "Keranjang", w: 390, h: 844, markup: `<Col w="390" h="844"><Text size="14">a</Text></Col>` },
    { op: "screen", name: "Beranda", w: 390, h: 844, intent: { type: "home", goal: "lihat jadwal", primary: "Buat janji" }, markup: `<Col w="390" h="844"><Text size="14">b</Text></Col>` },
  ]);
  const [cart, home] = out.doc.screens;
  assert.deepEqual(cart.intent, { type: "checkout", guessed: true });
  assert.equal(home.intent?.primary, "Buat janji");
  const next = applyOps(out.doc, [{ op: "intent", screen: "Keranjang", user: "pembeli", goal: "bayar", primary: "Bayar sekarang", priority: ["Total bayar", "Daftar item"] }]).doc;
  assert.deepEqual(next.screens[0].intent, { type: "checkout", user: "pembeli", goal: "bayar", primary: "Bayar sekarang", priority: ["Total bayar", "Daftar item"] });
  const text = summary(next, "d");
  assert.match(text, /Keranjang .* checkout: bayar; main action "Bayar sekarang"; first: Total bayar → Daftar item/);
  assert.match(text, /Beranda .* home: lihat jadwal/);
  assert.throws(() => applyOps(next, [{ op: "intent", screen: "Keranjang", type: "shop" }]), /intent type "shop"/);
  assert.throws(() => applyOps(next, [{ op: "intent", screen: "Nope" }]), /intent needs screen/);
  assert.equal(guessType("Dashboard admin"), "dashboard");
  assert.equal(guessType("Lacak pesanan"), "status");
});

test("states are made as copies to finish, from the pattern when none are named", () => {
  const out = applyOps(start(), [
    { op: "screen", name: "Keranjang", w: 390, h: 844, markup: `<Col w="390" h="844"><Text size="14">a</Text></Col>` },
    { op: "states", screen: "Keranjang" },
  ]);
  assert.deepEqual(out.doc.screens.map((s) => s.name), ["Keranjang", "Keranjang · empty", "Keranjang · error", "Keranjang · processing", "Keranjang · success"]);
  assert.equal(out.doc.screens[1].intent?.state, "empty");
  assert.ok(out.notes.some((n) => /Change each copy so it shows that state/.test(n)));
});

test("parts that disappear in a rewrite are named; removing says what went", () => {
  const out = applyOps(start(), [{ op: "screen", name: "Home", w: 390, h: 844, markup: `<Col w="390" h="844"><Col name="Promo"><Text size="14">p</Text></Col><Col name="Kategori"><Text size="14">k</Text></Col><Col name="Favorit"><Text size="14">f</Text></Col></Col>` }]);
  const home = out.doc.screens[0];
  const again = applyOps(out.doc, [{ op: "screen", name: "Home", w: 390, h: 844, markup: `<Col w="390" h="844"><Col name="Baru"><Text size="14">n</Text></Col><Col name="Promo"><Text size="14">p</Text></Col><Col name="Kategori"><Text size="14">k</Text></Col></Col>` }]);
  assert.ok(again.notes.some((n) => /"Home" no longer has: Favorit\. If the request did not ask to remove them, put them back: a screen scrolls/.test(n)));
  const fav = home.children!.find((c) => c.name === "Favorit")!;
  const removed = applyOps(out.doc, [{ op: "remove", id: fav.id }]);
  assert.ok(removed.notes.includes('Removed "Favorit" and the 1 layers in it.'));
});

test("role is an attribute; the usability kit carries roles and labels", () => {
  const doc = emptyDoc();
  const [b, f, e, sticky, tabs] = parseMarkup(doc, `<Button kind="primary" label="Bayar sekarang" link="Lacak" color="#c2410c"/><Field label="Email" placeholder="nama@contoh.com" error="Belum diisi"/><EmptyState title="Belum ada catatan" body="Tulis yang pertama" action="Tulis catatan"/><StickyAction label="Bayar" total="Rp 80.400"/><TabBar items="Beranda:house:Home Catatan:book-open Profil:user" active="2"/>`);
  assert.equal(b.role, "primary");
  assert.equal(b.link, "Lacak");
  assert.equal(b.fill, "#c2410c");
  assert.equal(b.press, "shrink");
  assert.equal(f.children![0].text, "Email");
  assert.equal(f.children![1].role, "input");
  assert.equal(f.children![2].text, "Belum diisi");
  assert.equal(e.children!.at(-1)!.role, "primary");
  assert.equal(sticky.absolute, true);
  assert.equal(sticky.y, 844 - 96);
  assert.equal(tabs.role, "nav");
  assert.equal(tabs.children![0].link, "Home");
  assert.match(toMarkup(doc, b, 1), /role="primary"/);
  assert.throws(() => parseMarkup(doc, `<Button kind="big" label="x"/>`), /primary \| secondary/);
  assert.throws(() => parseMarkup(doc, `<Field placeholder="x"/>`), /label sits above the box/);
  assert.throws(() => parseMarkup(doc, `<TabBar items="A:house"/>`), /2 to 5/);
  assert.throws(() => parseMarkup(doc, `<Rect w="1" h="1" role="hero"/>`), /primary/);
});

test("patterns and recipes for the agent; unused features as ideas", () => {
  assert.match(patternText("checkout"), /Main action: stuck to the bottom/);
  assert.match(patternText("checkout"), /States it needs .*: empty, error, processing, success/);
  assert.match(patternText(), /checkout \(Cart \/ checkout\)/);
  assert.match(recipeText("game"), /a ring of items: <Ring/);
  const doc = { ...start(), product: "other", brief: { from: [], skip: "", own: "an RPG game site" } } as never;
  const [s] = parseMarkup(doc, `<Frame w="1440" h="900" light="#ffe4b0 60% at 30 0 size 80 vignette 40"><Text size="20">x</Text></Frame>`);
  const ideas = unusedFeatures(doc, s);
  assert.ok(ideas.some((i) => i.startsWith("a ring of items")));
  assert.ok(!ideas.some((i) => i.startsWith("ambient light")));
});

test("an intent written before its screen in the same batch waits for it", () => {
  const out = applyOps(start(), [
    { op: "intent", screen: "Ringkasan", type: "dashboard", goal: "lihat penjualan hari ini" },
    { op: "screen", name: "Ringkasan", w: 1440, h: 900, markup: `<Col w="1440" h="900"><Text size="14">a</Text></Col>` },
  ]);
  assert.equal(out.doc.screens[0].intent?.goal, "lihat penjualan hari ini");
});

test("exports: what can be pressed is a focusable button, pictures say what they are, content is marked as sample", async () => {
  const { toSinglePage } = await import("../src/domains/design/export/export.ts");
  const out = applyOps(start(), [{ op: "screen", name: "S", w: 390, h: 844, markup: `<Col w="390" h="844"><Button kind="primary" label="Bayar" link="S"/><Frame name="Bell" w="44" h="44" press="shrink"/><Image name="Foto kopi" w="100" h="100" art="drink 1"/><Field label="Email"/></Col>` }]);
  const page = toSinglePage(out.doc, "x");
  assert.match(page, /data-link="S"[^>]*role="button" tabindex="0"/);
  assert.match(page, /role="button" tabindex="0" aria-label="Bell"/);
  assert.match(page, /role="img" aria-label="Foto kopi"/);
  assert.match(page, /role="textbox" aria-label="Email"/);
  assert.match(page, /:focus-visible\{outline:2px solid/);
  assert.match(page, /sample content from the mockup/);
});

test("a Text with pad becomes a chip: its box, fill and link go to a hugging Row", () => {
  const [chip] = parseMarkup(emptyDoc(), `<Text size="13" pad="5 8" radius="8" fill="#eeeeee" link="Host">1J</Text>`);
  assert.equal(chip.type, "frame");
  assert.deepEqual(chip.layout?.pad, [5, 8, 5, 8]);
  assert.equal(chip.fill, "#eeeeee");
  assert.equal(chip.radius, 8);
  assert.equal(chip.link, "Host");
  assert.equal(chip.children![0].text, "1J");
  assert.equal(chip.children![0].layout, undefined);
});
