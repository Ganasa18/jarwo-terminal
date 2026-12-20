import assert from "node:assert/strict";
import { test } from "node:test";
import { applyPreset, detach, dropSession, dropSlot, dropSlots, fillSlot, percents, resizeColumns, sideName } from "../src/app/state/layout.ts";
import type { PaneGroup } from "../src/shared/api/types.ts";

const one = (): PaneGroup[] => [{ tabs: ["a", "b", "c"], active: "a" }];

test("a tab dropped on the right edge becomes a column taking half of that pane", () => {
  const next = dropSession(one(), "b", { group: 0, below: false, edge: "right" })!;
  assert.deepEqual(next.map((g) => g.tabs), [["a", "c"], ["b"]]);
  assert.deepEqual(next.map((g) => g.size), [0.5, 0.5]);
  assert.equal(next[1].active, "b");
});

test("left edge puts the column before; bottom makes it the lower pane", () => {
  const left = dropSession(one(), "c", { group: 0, below: false, edge: "left" })!;
  assert.deepEqual(left.map((g) => g.tabs), [["c"], ["a", "b"]]);
  const down = dropSession(one(), "c", { group: 0, below: false, edge: "bottom" })!;
  assert.deepEqual(down, [{ tabs: ["a", "b"], active: "a", below: "c", split: 0.5 }]);
  // A second lower pane is not possible.
  assert.equal(dropSession(down, "b", { group: 0, below: false, edge: "bottom" }), null);
});

test("the only tab onto its own pane's edge does nothing", () => {
  assert.equal(dropSession([{ tabs: ["a"], active: "a" }], "a", { group: 0, below: false, edge: "right" }), null);
});

test("at most three columns, but a column emptied by the move does not count", () => {
  const three: PaneGroup[] = [{ tabs: ["a"], active: "a" }, { tabs: ["b"], active: "b" }, { tabs: ["c", "d"], active: "c" }];
  assert.equal(dropSession(three, "d", { group: 0, below: false, edge: "right" }), null);
  const moved = dropSession(three, "b", { group: 2, below: false, edge: "right" })!;
  assert.deepEqual(moved.map((g) => g.tabs), [["a"], ["c", "d"], ["b"]]);
});

test("the middle or a tab strip joins the tabs, at the marked place", () => {
  const two: PaneGroup[] = [{ tabs: ["a", "b"], active: "a" }, { tabs: ["c"], active: "c" }];
  const joined = dropSession(two, "a", { group: 1, below: false, edge: "center", index: 0 })!;
  assert.deepEqual(joined.map((g) => [g.tabs, g.active]), [[["b"], "b"], [["a", "c"], "a"]]);
  // Reordering in the same strip: after its old place.
  const reordered = dropSession(one(), "a", { group: 0, below: false, edge: "center", index: 2 })!;
  assert.deepEqual(reordered[0].tabs, ["b", "a", "c"]);
});

test("a page dragged to the end stays at the end and can move below a session", () => {
  const tabs = [{ tabs: ["view:kode", "s1", "view:diagram"], active: "s1" }];
  const end = dropSession(tabs, "view:kode", { group: 0, below: false, edge: "center", index: 3 })!;
  assert.deepEqual(end[0].tabs, ["s1", "view:diagram", "view:kode"]);
  const split = dropSession(end, "view:diagram", { group: 0, below: false, edge: "bottom" })!;
  assert.equal(split[0].below, "view:diagram");
});

test("a lower pane dragged away; the last tab gone moves the lower pane up", () => {
  const split: PaneGroup[] = [{ tabs: ["a"], active: "a", below: "b", split: 0.5 }, { tabs: ["c"], active: "c" }];
  const moved = dropSession(split, "b", { group: 1, below: false, edge: "center" })!;
  assert.deepEqual(moved[0], { tabs: ["a"], active: "a", below: undefined, split: undefined });
  assert.deepEqual(detach(structuredClone(split), "a")[0], { tabs: ["b"], active: "b", below: undefined, split: undefined });
});

test("borders resize a pair of columns within limits", () => {
  const cols: PaneGroup[] = [{ tabs: ["a"], active: "a" }, { tabs: ["b"], active: "b" }, { tabs: ["c"], active: "c" }];
  const wider = resizeColumns(cols, 0, 0.7);
  assert.deepEqual(wider.map((g) => g.size ?? 1).map((n) => Math.round(n * 100) / 100), [1.4, 0.6, 1]);
  assert.deepEqual(percents(wider), [47, 20, 33]);
  assert.equal(Math.round(resizeColumns(cols, 0, 0.99)[0].size! * 100), 170);
});

test("Snap Layouts: the session in the picked side, the rest waits; Snap Assist fills or folds them", () => {
  const grid = applyPreset("g4", 0, "a");
  assert.deepEqual(grid.map((g) => [g.tabs, g.slot, g.belowSlot]), [[["a"], false, true], [[], true, true]]);
  assert.equal(sideName(grid, 1, false), "kanan atas");
  assert.equal(sideName(grid, 0, true), "kiri bawah");
  const filled = fillSlot(grid, 1, false, "b");
  assert.deepEqual(filled[1].tabs, ["b"]);
  assert.equal(filled[1].slot, false);
  // A session already in the layout leaves its old place.
  const moved = fillSlot(filled, 1, true, "a");
  assert.deepEqual(moved.map((g) => [g.tabs, g.slot, g.belowSlot]), [[[], true, true], [["b"], false, false]]);
  assert.equal(moved[1].below, "a");
  // Esc: the waiting sides fold away.
  assert.deepEqual(dropSlots(filled).map((g) => [g.tabs, g.below, g.slot ?? false, g.belowSlot ?? false]), [[["a"], undefined, false, false], [["b"], undefined, false, false]]);
  // Lower side picked: the upper one empty folds and the session moves up.
  const lower = applyPreset("r2", 1, "z");
  assert.deepEqual(dropSlot(lower, 0, false), [{ tabs: ["z"], active: "z", size: 1, slot: false, belowSlot: false, split: undefined, below: undefined }]);
});

test("Satukan: one full pane, every session a tab, the focused one in front", async () => {
  const { isSplit, mergeAll } = await import("../src/app/state/layout.ts");
  const split: PaneGroup[] = [{ tabs: ["a", "b"], active: "a", size: 1.4 }, { tabs: ["c"], active: "c", below: "d", split: 0.5 }];
  assert.ok(isSplit(split));
  assert.deepEqual(mergeAll(split, "d"), [{ tabs: ["a", "b", "c", "d"], active: "d" }]);
  assert.deepEqual(mergeAll([{ tabs: [], active: "", slot: true }, { tabs: ["x"], active: "x" }], "gone"), [{ tabs: ["x"], active: "x" }]);
  assert.ok(!isSplit([{ tabs: ["a"], active: "a" }]));
  assert.ok(isSplit([{ tabs: ["a"], active: "a", belowSlot: true }]));
});
