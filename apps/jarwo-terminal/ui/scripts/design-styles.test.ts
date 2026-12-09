import assert from "node:assert/strict";
import { test } from "node:test";
import { STYLE_PAGE, visibleStyles, type DesignStylesState } from "../src/domains/settings/hooks/use-design-styles.ts";
import { mixMax, NAMED_STYLES, useNamedStyles } from "../src/domains/design/index.ts";
import { namedStyle, suggestLooks } from "../src/domains/design/agent/named-styles.ts";
import type { DesignStyleEntry } from "../src/shared/api/types.ts";

const entry = (name: string, patch: Partial<DesignStyleEntry> = {}): DesignStyleEntry => ({
  id: name.toLowerCase().replace(/[^a-z0-9]/g, ""), name, also: [], base: "editorial", look: `${name} look words`, fits: [], kind: "builtin", hidden: false, ...patch,
});

const state = (styles: DesignStyleEntry[], patch: Partial<DesignStylesState> = {}): DesignStylesState => ({
  catalog: { decide: true, mix: 3, styles }, open: "", filter: "semua", query: "", shown: STYLE_PAGE, saving: false, saved: false, error: "", ...patch,
});

const LIST = [
  entry("Swiss Design", { also: ["international style"] }),
  entry("Pixel Art", { hidden: true }),
  entry("Kantor Hangat", { id: "custom-1", kind: "custom", look: "warm office paper" }),
  entry("Bento Grid", { kind: "edited" }),
];

test("the filters keep the looks they name", () => {
  const names = (s: DesignStylesState) => visibleStyles(s).map((e) => e.name);
  assert.deepEqual(names(state(LIST)), ["Swiss Design", "Pixel Art", "Kantor Hangat", "Bento Grid"]);
  assert.deepEqual(names(state(LIST, { filter: "bawaan" })), ["Swiss Design", "Pixel Art", "Bento Grid"]);
  assert.deepEqual(names(state(LIST, { filter: "buatanku" })), ["Kantor Hangat"]);
  assert.deepEqual(names(state(LIST, { filter: "sembunyi" })), ["Pixel Art"]);
});

test("a search finds a look by its name, other words and look", () => {
  const names = (query: string) => visibleStyles(state(LIST, { query })).map((e) => e.name);
  assert.deepEqual(names("international"), ["Swiss Design"]);
  assert.deepEqual(names("  PAPER "), ["Kantor Hangat"]);
  assert.deepEqual(names("nothing like this"), []);
});

test("the looks in use follow the owner's list: hidden ones are not offered, the mix limit holds", () => {
  try {
    useNamedStyles([{ ...NAMED_STYLES[0], hidden: true }, ...NAMED_STYLES.slice(1), { name: "Kantor Hangat", base: "editorial", look: "warm office paper" }], 2);
    assert.equal(mixMax(), 2);
    assert.equal(namedStyle(NAMED_STYLES[0].name)?.hidden, true);
    assert.ok(!suggestLooks("productivity dashboard", 29).some((s) => s.name === NAMED_STYLES[0].name));
    assert.equal(namedStyle("kantor hangat")?.look, "warm office paper");
  } finally {
    useNamedStyles(NAMED_STYLES, 3);
  }
});
