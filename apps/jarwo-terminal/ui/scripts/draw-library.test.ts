import assert from "node:assert/strict";
import { test } from "node:test";
import {
  groupOf, matchesLibrary, tagsForGroup, saveLibraryImports,
  type LibraryFilters, type LibraryImport,
} from "../src/domains/design/references/library-model.ts";

const filters: LibraryFilters = { platform: "all", product: "", source: "all", query: "", sort: "recent" };

test("legacy platform tags group phone and tablet as Mobile and web as Desktop", () => {
  assert.equal(groupOf({ platform: ["phone"] }), "mobile");
  assert.equal(groupOf({ platform: ["tablet"] }), "mobile");
  assert.equal(groupOf({ platform: ["web", "desktop"] }), "desktop");
  assert.equal(groupOf({ platform: ["phone", "web"] }), "both");
  assert.equal(groupOf({}), "unassigned");
  assert.equal(groupOf({ platform: ["unknown"] }), "unassigned");
});

test("platform edits keep existing subtypes and unrelated metadata", () => {
  const current = { platform: ["tablet", "web"], product: ["finance"], mood: ["calm"] };
  assert.deepEqual(tagsForGroup("mobile", current), { ...current, platform: ["tablet"] });
  assert.deepEqual(tagsForGroup("both", { product: ["finance"] }), {
    product: ["finance"], platform: ["phone", "web", "desktop"],
  });
  assert.deepEqual(tagsForGroup("unassigned", current), { product: ["finance"], mood: ["calm"] });
  assert.deepEqual(current.platform, ["tablet", "web"]);
});

test("platform, category, source and search compose without discarding each other", () => {
  const entry = { name: "Vivienne Rôse", tags: { platform: ["phone", "web"], product: ["shopping"] }, source: "owner" as const, note: "checkout" };
  const combined: LibraryFilters = { ...filters, platform: "mobile", product: "shopping", source: "owner", query: "rose" };
  assert.equal(matchesLibrary(entry, combined), true);
  assert.equal(matchesLibrary(entry, { ...combined, platform: "desktop" }), true);
  assert.equal(matchesLibrary(entry, { ...combined, product: "finance" }), false);
  assert.equal(matchesLibrary(entry, { ...combined, source: "bank" }), false);
  assert.equal(matchesLibrary(entry, { ...combined, query: "missing" }), false);
});

test("unassigned grouping and missing-tag source keep old images discoverable", () => {
  const entry = { name: "Old image", tags: { product: ["finance"] }, source: "owner" as const };
  assert.equal(matchesLibrary(entry, { ...filters, platform: "unassigned" }), true);
  assert.equal(matchesLibrary(entry, { ...filters, source: "untagged" }), false);
  assert.equal(matchesLibrary({ ...entry, tags: {} }, { ...filters, source: "untagged" }), true);
});

test("reference bank search still finds the credited creator", () => {
  const entry = { name: "Banking design", tags: {}, source: "bank" as const, author: "Rôse Studio" };
  assert.equal(matchesLibrary(entry, { ...filters, source: "bank", query: "rose" }), true);
});

test("partial import retries failed images without saving completed images again", async () => {
  const drafts: LibraryImport[] = ["first", "second", "third"].map((name) => ({
    id: name, filename: name + ".png", name, tags: { platform: ["phone"] },
    image: "data:image/png;base64,example", state: "ready", error: "",
  }));
  const writes: string[] = [];
  let fail = true;
  const save = async (item: { name: string }) => {
    writes.push(item.name);
    if (item.name === "second" && fail) throw new Error("disk full");
    return { id: item.name, name: item.name, tags: {}, source: "owner" as const };
  };
  assert.equal((await saveLibraryImports(drafts, save)).length, 2);
  assert.deepEqual(drafts.map((d) => d.state), ["saved", "error", "saved"]);
  assert.match(drafts[1].error, /disk full/);
  fail = false;
  assert.equal((await saveLibraryImports(drafts, save)).length, 1);
  assert.deepEqual(writes, ["first", "second", "third", "second"]);
});

test("an image that could not be read never reaches library storage", async () => {
  const invalid: LibraryImport = { id: "bad", filename: "bad.png", name: "bad", tags: {}, state: "error", error: "Unreadable image" };
  const saved = await saveLibraryImports([invalid], async () => { throw new Error("must not save"); });
  assert.deepEqual(saved, []);
  assert.equal(invalid.error, "Unreadable image");
});
