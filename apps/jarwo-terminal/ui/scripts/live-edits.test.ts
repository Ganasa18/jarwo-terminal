import assert from "node:assert/strict";
import { test } from "node:test";
import { changedSpan } from "../src/domains/workspace/components/ide/editor/live-edits.ts";

test("the disk replacement preserves unchanged lines and complete Unicode characters", () => {
  const before = "keep\r\nold 😀\r\nkeep";
  const after = "keep\r\nnew 😺\r\nkeep";
  const span = changedSpan(before, after)!;
  assert.equal(before.slice(0, span.start) + after.slice(span.start, span.endAfter) + before.slice(span.endBefore), after);
  assert.equal(before.slice(span.start, span.endBefore), "old 😀");
  assert.equal(after.slice(span.start, span.endAfter), "new 😺");
  assert.deepEqual(changedSpan("a😀b", "a😺b"), { start: 1, endBefore: 3, endAfter: 3 });
});

test("a deletion replaces exactly the changed text and equal text has no update", () => {
  assert.deepEqual(changedSpan("one\ntwo\nthree", "one\nthree"), { start: 5, endBefore: 9, endAfter: 5 });
  assert.equal(changedSpan("unchanged", "unchanged"), null);
});
