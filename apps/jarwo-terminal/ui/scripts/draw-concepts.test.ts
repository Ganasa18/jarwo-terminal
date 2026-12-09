import assert from "node:assert/strict";
import { test } from "node:test";
import { alike, applyConcept, dealConcepts, fingerprint } from "../src/domains/design/agent/concepts.ts";
import { applyOps } from "../src/domains/design/model/ops.ts";
import { emptyDoc, hasDark, shownModes } from "../src/domains/design/model/document.ts";
import { contrast, strategyOf, tokensFromPalette, type Palette } from "../src/domains/design/references/ref-palette.ts";
import { boldnessOf, varied } from "../src/domains/design/references/refs.ts";
import { DIRECTIONS } from "../src/domains/design/agent/styles.ts";
import { patternText } from "../src/domains/design/agent/patterns.ts";

test("three cards differ from each other, and two of them are bold", () => {
  for (const kind of ["dashboard", "landing", "home"]) for (let seed = 1; seed <= 40; seed++) {
    const { cards, suggested } = dealConcepts({ kind, product: "dashboard", seed });
    assert.equal(cards.length, 3);
    assert.equal(new Set(cards.map((c) => c.direction)).size, 3, `directions, seed ${seed}`);
    assert.equal(new Set(cards.map((c) => c.archetype)).size, 3, `layouts, seed ${seed}`);
    assert.ok(new Set(cards.map((c) => c.colour)).size >= 2, `colour strategies, seed ${seed}`);
    assert.ok(cards[0].bold <= 2, `card A is calm, seed ${seed}`);
    assert.ok(cards[1].bold >= 3 && cards[2].bold >= 3, `B and C are bold, seed ${seed}`);
    assert.ok(cards.some((c) => c.card === suggested));
  }
});

test("the same request deals different cards with another seed, and stays apart from the last designs", () => {
  const prints = new Set<string>();
  for (let seed = 1; seed <= 12; seed++) prints.add(dealConcepts({ kind: "dashboard", product: "dashboard", seed }).cards.map(fingerprint).join(" "));
  assert.ok(prints.size >= 8, `only ${prints.size} different deals in 12`);
  const first = dealConcepts({ kind: "landing", product: "shopping", seed: 7 });
  const recent = first.cards.map(fingerprint);
  for (let seed = 1; seed <= 20; seed++) {
    const next = dealConcepts({ kind: "landing", product: "shopping", seed, recent });
    for (const c of next.cards) assert.ok(!recent.some((r) => alike(r, fingerprint(c))), `seed ${seed}: ${fingerprint(c)} repeats ${recent.join(", ")}`);
  }
});

test("op concept applies the card's tokens; a first screen is the concept's own look", () => {
  const doc = { ...emptyDoc(), refsChecked: true, conceptOffer: dealConcepts({ kind: "dashboard", product: "dashboard", seed: 3 }) };
  assert.throws(() => applyOps(emptyDoc(), [{ op: "concept", pick: "A" }]), /no concept cards yet/);
  assert.throws(() => applyOps(doc, [{ op: "concept", pick: "Z" }]), /concept needs pick/);
  const out = applyOps(doc, [{ op: "concept", pick: "b", why: "ops room" }]);
  const picked = out.doc.concept!;
  assert.equal(picked.card, "B");
  assert.equal(picked.why, "ops room");
  const style = DIRECTIONS.find((d) => d.name === picked.direction)!;
  assert.equal(out.doc.tokens!.bg.light, style.tokens.bg[0]);
  assert.match(out.notes.join("\n"), /Layout for the dashboard/);
  const copy = structuredClone(doc);
  assert.match(applyConcept(copy, { pick: picked.name }).join("\n"), /Tokens applied/);
});

test("every direction reads: ink and muted on the ground and the surface, text on the accents", () => {
  for (const d of DIRECTIONS) for (const mode of [0, 1] as const) {
    const t = (k: string) => d.tokens[k][mode];
    assert.ok(contrast(t("ink"), t("bg")) >= 4.5, `${d.name} ink on bg (${mode})`);
    assert.ok(contrast(t("ink"), t("surface")) >= 4.5, `${d.name} ink on surface (${mode})`);
    assert.ok(contrast(t("muted"), t("bg")) >= 4.5, `${d.name} muted on bg (${mode}): ${contrast(t("muted"), t("bg")).toFixed(2)}`);
    assert.ok(contrast(t("onAccent"), t("accent")) >= 3, `${d.name} onAccent (${mode}): ${contrast(t("onAccent"), t("accent")).toFixed(2)}`);
    assert.ok(contrast(t("onAccent2"), t("accent2")) >= 3, `${d.name} onAccent2 (${mode}): ${contrast(t("onAccent2"), t("accent2")).toFixed(2)}`);
  }
});

test("a reference's palette becomes tokens that read, in its own look first", () => {
  const dark: Palette = { bg: "#0c1512", surface: "#15211c", ink: "#eef5ee", accents: ["#c8f560"], light: false, sat: 0.2, vivid: 0.1 };
  const pink: Palette = { bg: "#f7c6d4", ink: "#3a1020", accents: ["#e0457b", "#2f6bd9"], light: true, sat: 0.5, vivid: 0.3 };
  assert.equal(strategyOf(dark), "dark-vivid");
  // A pale tint (lightness over 0.82) is a light ground; with two far-apart accents it is a duo.
  assert.equal(strategyOf(pink), "duo");
  assert.equal(strategyOf({ ...pink, bg: "#f06595" }), "full-colour");
  for (const p of [dark, pink]) {
    const t = tokensFromPalette(p);
    assert.equal(t.bg[0], p.bg);
    assert.equal(t.accent[0], p.accents[0]);
    for (const mode of [0, 1] as const) {
      assert.ok(contrast(t.ink[mode], t.bg[mode]) >= 7);
      assert.ok(contrast(t.muted[mode], t.bg[mode]) >= 4.5);
      assert.ok(contrast(t.onAccent[mode], t.accent[mode]) >= 3);
    }
  }
  const doc = { ...emptyDoc(), refThumbs: [{ name: "Diary pink", thumb: "", palette: pink }] };
  assert.equal(applyOps(doc, [{ op: "tokens", from: "diary pink" }]).doc.tokens!.bg.light, "#f7c6d4");
  assert.throws(() => applyOps(doc, [{ op: "tokens", from: "nope" }]), /no reference of that name/);
});

test("library picks vary and keep a bold picture among them", () => {
  const item = (name: string, mood: string, boldness?: string) => ({ name, tags: { mood: [mood], ...(boldness ? { boldness: [boldness] } : {}) }, score: { total: 0.8, parts: {} } });
  const passed = [item("a", "calm"), item("b", "calm"), item("c", "friendly"), item("d", "calm"), item("e", "calm", "5"), item("f", "minimal")];
  assert.equal(boldnessOf(passed[4].tags), 5);
  assert.equal(boldnessOf({ mood: ["bold"] }), 4);
  const orders = new Set<string>();
  for (let i = 0; i < 20; i++) {
    const picks = varied(passed, 3, Math.random);
    assert.ok(picks.some((p) => p.name === "e"), "the bold picture is among the picks");
    orders.add(picks.map((p) => p.name).join(""));
  }
  assert.ok(orders.size > 1, "the picks are not the same every time");
});

test("a pattern lists its layouts and gives one's skeleton", () => {
  assert.match(patternText("dashboard"), /Layouts for dashboard .*status-wall/);
  assert.match(patternText("dashboard", "status-wall"), /Layout "status-wall"[\s\S]*Skeleton:/);
  assert.match(patternText("landing", "giant-type"), /type as the picture/);
});

test("no dark ground unless asked, and a concept makes no dark mode by itself", () => {
  for (let seed = 1; seed <= 30; seed++) {
    const plain = dealConcepts({ kind: "dashboard", product: "dashboard", seed });
    assert.ok(plain.cards.every((c) => c.colour !== "dark-vivid"), `seed ${seed}: ${plain.cards.map((c) => c.direction).join(", ")}`);
  }
  const asked = Array.from({ length: 30 }, (_, i) => dealConcepts({ kind: "dashboard", product: "dashboard", seed: i + 1, dark: true }));
  assert.ok(asked.some((o) => o.cards.some((c) => c.colour === "dark-vivid")), "asked for dark: dark grounds are dealt");
  assert.ok(asked.every((o) => o.dark));
  const doc = { ...emptyDoc(), conceptOffer: dealConcepts({ kind: "landing", product: "food", seed: 5 }) };
  const out = applyOps(doc, [{ op: "concept", pick: "A" }]).doc;
  assert.ok(Object.values(out.tokens!).every((t) => t.dark === undefined), "one value per colour");
  assert.ok(!hasDark(out));
  assert.deepEqual(shownModes(out), ["light"]);
  const withDark = applyOps(out, [{ op: "tokens", tokens: { bg: ["#ffffff", "#000000"] } }]).doc;
  assert.deepEqual(shownModes(withDark), ["light", "dark"]);
});

test("every look the owner may name starts from a direction and is found by its plain words", async () => {
  const { NAMED_STYLES, namedStyle, namedStylesText } = await import("../src/domains/design/agent/named-styles.ts");
  assert.equal(NAMED_STYLES.length, 29);
  for (const s of NAMED_STYLES) assert.ok(DIRECTIONS.some((d) => d.name === s.base), `${s.name} starts from ${s.base}`);
  for (const [word, name] of [["swiss", "Swiss Design"], ["Neo brutalism", "Neo-Brutalism"], ["y2k", "Y2K Aesthetic"], ["wabi-sabi", "Wabi Sabi"], ["bento", "Bento Grid"], ["Dark Mode", "Dark Mode UI"]]) assert.equal(namedStyle(word)?.name, name, word);
  assert.equal(namedStyle("bukan gaya"), undefined);
  assert.match(namedStylesText("glassmorphism"), /"direction":"soft"/);
  assert.throws(() => namedStylesText("bukan gaya"), /no look/);
});

test("every direction uses fonts the canvas has", async () => {
  const { FONTS } = await import("../src/domains/design/render/fonts.ts");
  const names = new Set<string>(FONTS.map((f: string | { name: string }) => (typeof f === "string" ? f : f.name)));
  for (const d of DIRECTIONS) for (const f of [d.fonts.display, d.fonts.body]) assert.ok(names.has(f), `${d.name}: ${f}`);
});

test("the looks offered for a product differ from each other, the first is the advice", async () => {
  const { suggestLooks, namedStylesText } = await import("../src/domains/design/agent/named-styles.ts");
  for (const p of ["food", "finance", "productivity", "shopping", "other"]) {
    const looks = suggestLooks(p);
    assert.equal(looks.length, 4, p);
    assert.equal(new Set(looks.map((s) => s.base)).size, 4, `${p}: one per direction`);
    assert.ok(DIRECTIONS.find((d) => d.name === looks[0].base)!.products.includes(p) || p === "other", `${p}: the advice suits it`);
  }
  assert.match(namedStylesText("", "food"), /\(advice\)/);
  assert.match(namedStylesText("", "food"), /up to you/);
});
