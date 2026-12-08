import assert from "node:assert/strict";
import { test } from "node:test";
import { changeStarts, hunks, parseDiff, pieces, splitRows, wordMarks } from "../src/domains/workspace/model/diff-rows.ts";

const FULL = [
  "diff --git a/src/a.rs b/src/a.rs",
  "index 1111111..2222222 100644",
  "--- a/src/a.rs",
  "+++ b/src/a.rs",
  "@@ -1,9 +1,10 @@",
  " pub fn save(entry: &Entry) {",
  "     let dir = root();",
  "-    let name = entry.name.clone();",
  "+    let stamp = now();",
  "+    let name = format!(\"{}-{stamp}\", entry.name);",
  "     write(&dir, &name);",
  " }",
  " ",
  " pub fn restore(name: &str) {",
  "-    if !path.exists() {",
  "+    if !path.try_exists()? {",
  "         bail!();",
  " }",
  "",
].join("\n");

test("a full-context diff becomes numbered lines without git's headers", () => {
  const d = parseDiff(FULL);
  assert.equal(d.lines.length, 13);
  assert.deepEqual([d.add, d.del], [3, 2]);
  assert.deepEqual(d.lines[0], { kind: "same", old: 1, new: 1, text: "pub fn save(entry: &Entry) {" });
  const stamp = d.lines.find((l) => l.text.includes("stamp ="))!;
  assert.deepEqual([stamp.old, stamp.new, stamp.kind], [0, 3, "add"]);
  assert.equal(d.lines[d.lines.length - 1].text, "}");
});

test("a removed line and the line that replaced it mark only the words that changed", () => {
  const d = parseDiff(FULL);
  const before = d.lines.find((l) => l.text.includes("exists()") && l.kind === "del")!;
  const after = d.lines.find((l) => l.text.includes("try_exists") && l.kind === "add")!;
  assert.deepEqual(before.words!.map(([a, b]) => before.text.slice(a, b)), ["exists"]);
  assert.deepEqual(after.words!.map(([a, b]) => after.text.slice(a, b)), ["try_exists", "?"]);
  assert.equal(after.paired, true);
});

test("lines with little in common are not marked word by word", () => {
  assert.equal(wordMarks("let a = 1;", "return fetch(url).then(parse)"), null);
});

test("an untracked file (only + lines, no @@) counts from line 1", () => {
  const d = parseDiff("+one\n+two");
  assert.deepEqual(d.lines.map((l) => [l.new, l.kind]), [[1, "add"], [2, "add"]]);
});

test("hunks keep three lines around each change and name the block they are in", () => {
  const d = parseDiff(FULL);
  assert.deepEqual(changeStarts(d.lines), [2, 9]);
  const h = hunks(d.lines, 1);
  assert.equal(h.length, 2);
  assert.equal(h[0].head, "@@ -2,3 +2,4 @@ pub fn save(entry: &Entry)");
  assert.equal(h[1].head, "@@ -7,3 +8,3 @@ pub fn restore(name: &str)");
  assert.equal(hunks(d.lines, 3).length, 1, "close changes join");
});

test("side by side, a removed line sits beside its replacement and extra added lines stand alone", () => {
  const rows = splitRows(parseDiff(FULL).lines);
  const at = rows.findIndex((r) => r.left?.kind === "del");
  assert.equal(rows[at].right?.text.trim(), "let stamp = now();");
  assert.equal(rows[at + 1].left, null);
  assert.equal(rows[at + 1].right?.kind, "add");
});

test("the file in pieces: unchanged runs around the hunks, nothing lost", () => {
  const lines = parseDiff(FULL).lines;
  const p = pieces(lines, 1);
  assert.deepEqual(p.map((x) => [x.from, x.to, !!x.hunk]), [[0, 1, false], [1, 6, true], [6, 8, false], [8, 12, true], [12, 13, false]]);
});
