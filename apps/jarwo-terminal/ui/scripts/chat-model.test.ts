import assert from "node:assert/strict";
import { test } from "node:test";
import { delta, fileDeltas, summarize, type ToolItem } from "../src/domains/session/model/chat-model.ts";

const tool = (name: string, input: unknown, result = "ok"): ToolItem => ({ k: "tool", name, text: typeof input === "string" ? input : JSON.stringify(input), result });

test("an edit counts the lines it put in and took out", () => {
  assert.deepEqual(delta(tool("Edit", { file_path: "a.rs", old_string: "x\ny", new_string: "x\ny\nz" })), { add: 3, del: 2 });
  assert.deepEqual(delta(tool("Write", { file_path: "b.rs", content: "1\n2\n3\n" })), { add: 3, del: 0 });
  assert.deepEqual(delta(tool("MultiEdit", { file_path: "c.rs", edits: [{ old_string: "a", new_string: "b" }, { old_string: "c", new_string: "d\ne" }] })), { add: 3, del: 2 });
  assert.deepEqual(delta(tool("apply_patch", { input: "*** Update File: d.rs\n@@\n-old\n+new\n+more" })), { add: 2, del: 1 });
  // A cut-off input and a read tell nothing.
  assert.equal(delta(tool("Edit", '{"file_path":"a.rs","old_str')), null);
  assert.equal(delta(tool("Read", { file_path: "a.rs" })), null);
});

test("a run of steps in one line", () => {
  const s = summarize([
    tool("Read", { file_path: "a.rs" }),
    tool("Read", { file_path: "a.rs" }),
    tool("Edit", { file_path: "a.rs", old_string: "x", new_string: "y" }),
    tool("Bash", { command: "cargo test" }),
    tool("Grep", { pattern: "card-gap" }),
  ]);
  assert.deepEqual(s, { steps: 5, read: 1, edited: 1, shell: 1, search: 1, agents: 0, looks: 0, add: 1, del: 1 });
});

test("changed files add up per file, newest last", () => {
  const rows = fileDeltas([
    tool("Edit", { file_path: "a.rs", old_string: "x", new_string: "y\nz" }),
    tool("Write", { file_path: "b.rs", content: "1" }),
    tool("Edit", { file_path: "a.rs", old_string: "q", new_string: "r" }),
  ]);
  assert.deepEqual(rows, [{ path: "b.rs", add: 1, del: 0 }, { path: "a.rs", add: 3, del: 2 }]);
});
